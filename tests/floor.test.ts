import { describe, expect, it } from 'vitest';
import { formatClock } from '../src/lib/floor';
// @ts-expect-error plain JS module without types
import { houseTopics, itemToBillId, parseDigestChamber, parseHouseFloor, parseSenateStatus } from '../scripts/fetch-floor.mjs';

const XML = `<?xml version="1.0"?><legislative_activity>
<legislative_day date="20261201">LEGISLATIVE DAY OF DECEMBER 1, 2026</legislative_day>
<legislative_congress congress="119" session="2"> 119TH CONGRESS </legislative_congress>
<floor_actions>
<legislative_day_finished next-legislative-day-convenes="20261202T10:00">Yes</legislative_day_finished>
<floor_action act-id="H61000" unique-id="2"><action_time for-search="20261201T20:12:19">8:12:19 P.M. -</action_time>
<action_description>The House adjourned.</action_description></floor_action>
<floor_action act-id="H37300" unique-id="1"><action_time for-search="20261201T17:05:00">5:05 P.M. -</action_time>
<action_item>H.R. 185</action_item>
<action_description>On passage Agreed to by the Yeas and Nays: 419 - 4 <a rel="vote" href="http://clerk.house.gov/cgi-bin/vote.asp?year=2026&amp;rollnumber=333">(Roll no. 333)</a>.</action_description></floor_action>
</floor_actions></legislative_activity>`;

describe('House floor XML', () => {
  it('parses the day, status and actions (newest first)', () => {
    const h = parseHouseFloor(XML);
    expect(h).toMatchObject({ congress: 119, date: '2026-12-01', finished: true, nextConvenes: { date: '2026-12-02', time: '10:00' } });
    expect(h.actions[0]).toMatchObject({ time: '20:12', item: '' });
    expect(h.actions[1]).toMatchObject({ time: '17:05', item: 'H.R. 185', bill: '119-hr-185', vote: 333 });
    expect(h.actions[1].text).toBe('On passage Agreed to by the Yeas and Nays: 419 - 4 (Roll no. 333).');
    expect(houseTopics(h, new Map([['119-hr-185', 'A Bill']]))[0]).toMatchObject({ bill: '119-hr-185', title: 'A Bill' });
  });

  it('maps floor item names to bill ids', () => {
    expect(itemToBillId('H. Res. 1679', 119)).toBe('119-hres-1679');
    expect(itemToBillId('S. 162', 119)).toBe('119-s-162');
    expect(itemToBillId('Motion', 119)).toBeNull();
  });
});

describe('Senate status', () => {
  it('reads the next and previous meeting', () => {
    const html = '<p>Wednesday, Dec 02, 2026</p><p>Convene at 10:00 a.m.</p><h3>Previous Meeting</h3><p>Tuesday, Dec 01, 2026</p><p>The Senate convened at 12:00 p.m. and adjourned at 9:44 p.m.</p>';
    expect(parseSenateStatus(html.replace(/></g, '>\n<'))).toEqual({
      schedule: 'Wednesday, Dec 02, 2026: Convene at 10:00 a.m.',
      previous: 'Tuesday, Dec 01, 2026: The Senate convened at 12:00 p.m. and adjourned at 9:44 p.m.',
    });
  });
});

describe('Daily Digest', () => {
  const NUL = String.fromCharCode(0);
  const text = [
    'Chamber Action',
    'Routine Proceedings, pages S5869-S5897',
    'Measures Passed:',
    '  Recovery of Stolen Checks Act:  Committee on Finance was discharged ',
    'from further consideration of H.R. 1155, and the bill was then ',
    'passed.' + NUL.repeat(8),
    '  Page S5896',
    'Nominations Confirmed: Senate confirmed the following nominations:',
    '  By 53 yeas to 46 nays (Vote No. EX. 281), Daniel Lewis Ballou, of ',
    'Kentucky, to be United States District Judge.' + NUL.repeat(4),
    '  Pages S5874-79',
    'Record Votes: Two record votes were taken today. (Total--282)',
    '',
    'Committee Meetings',
    'ignored',
  ].join('\n');

  it('splits sections, joins wrapped lines and drops page references', () => {
    const s = parseDigestChamber(text);
    expect(s.map((x: { heading: string }) => x.heading)).toEqual(['Measures Passed', 'Nominations Confirmed', 'Record Votes']);
    expect(s[0].entries[0]).toEqual({
      title: 'Recovery of Stolen Checks Act',
      text: 'Committee on Finance was discharged from further consideration of H.R. 1155, and the bill was then passed.',
    });
    expect(s[1].entries[1].text).toBe(
      'By 53 yeas to 46 nays (Vote No. EX. 281), Daniel Lewis Ballou, of Kentucky, to be United States District Judge.',
    );
    expect(s[2].minor).toBe(true);
  });
});

describe('clock', () => {
  it('formats Eastern times', () => {
    expect(formatClock('15:23')).toBe('3:23 p.m.');
    expect(formatClock('00:05')).toBe('12:05 a.m.');
    expect(formatClock('12:00')).toBe('12:00 p.m.');
  });
});
