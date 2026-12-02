import { describe, expect, it } from 'vitest';
import { timeAgo } from '../src/lib/updates';
// @ts-expect-error plain JS module without types
import { parseFeed, sameStory } from '../scripts/fetch-updates.mjs';
// @ts-expect-error plain JS module without types
import { billTopics, topicsFor } from '../scripts/topics.mjs';

const t = (title: string, summary = '', feedTopics: string[] = [], world = false) =>
  topicsFor({ title, summary }, feedTopics, world).sort();

describe('topic matching', () => {
  it('matches keywords, abbreviations exactly and place names', () => {
    expect(t('House passes AI safety bill')).toEqual(['technology']);
    expect(t('Aid package for farmers')).toEqual(['agriculture']);
    expect(t('ICE detains migrants')).toEqual(['immigration']);
    expect(t('Ice storm hits Midwest')).toEqual([]);
    expect(t('Warm weather boosts sales')).toEqual([]);
    expect(t('Indiana governor signs budget')).toEqual(['budget']);
    expect(t('Israel strikes Gaza amid ceasefire talks')).toEqual(['conflicts', 'middle-east']);
    expect(t('Auto workers go on strike')).toEqual(['labor']);
  });

  it('uses descriptions only to place world stories', () => {
    expect(t('Leaders meet', 'Talks in Nairobi, Kenya on trade', [], false)).toEqual([]);
    expect(t('Leaders meet', 'Talks in Nairobi, Kenya on regional security', [], true)).toEqual(['africa']);
    expect(t('A story', '', ['healthcare'])).toEqual(['healthcare']);
  });

  it('matches bills by title, avoiding look-alike places', () => {
    expect(billTopics('To amend the Internal Revenue Code of 1986 to allow taxpayers to elect')).toEqual(['taxes-banking']);
    expect(billTopics('Renewing the African American Civil Rights Network Act')).not.toContain('africa');
    expect(billTopics('New Mexico Land Grant Act')).not.toContain('north-america');
    expect(billTopics('Kenya TRACTOR Act')).toContain('africa');
  });
});

describe('feeds', () => {
  it('reads RSS items', () => {
    const xml = `<rss><channel><item><title><![CDATA[Senate passes &amp; sends bill]]></title>
      <link>https://example.com/a</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate>
      <description>&lt;p&gt;The Senate voted.&lt;/p&gt;</description></item>
      <item><title>No date</title><link>https://example.com/b</link></item></channel></rss>`;
    expect(parseFeed(xml)).toEqual([
      { title: 'Senate passes & sends bill', url: 'https://example.com/a', published: '2026-12-01T10:00:00.000Z', summary: 'The Senate voted.' },
    ]);
  });

  it('spots the same story worded differently', () => {
    expect(sameStory('Rubio: Russia-Ukraine war could spread across the globe', 'Rubio warns Ukraine war risks spreading into other countries')).toBe(true);
    expect(sameStory('Kyiv mayor warns of attacks on cities', 'Senate passes farm bill')).toBe(false);
  });

  it('formats times', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    expect(timeAgo('2026-12-02T09:00:00Z', now)).toBe('3 hours ago');
    expect(timeAgo('2026-12-01T10:00:00Z', now)).toBe('yesterday');
  });
});

describe('editions', () => {
  it('names the edition by the time in Washington, in standard and daylight time', async () => {
    // @ts-expect-error plain JS module without types
    const { editionFor } = await import('../scripts/fetch-updates.mjs');
    expect(editionFor(new Date('2026-12-02T14:05:00Z'))).toBe('morning'); // 9:05 a.m. EST
    expect(editionFor(new Date('2026-12-02T17:03:00Z'))).toBe('afternoon'); // 12:03 p.m. EST
    expect(editionFor(new Date('2026-12-02T23:10:00Z'))).toBe('evening'); // 6:10 p.m. EST
    expect(editionFor(new Date('2026-07-02T13:05:00Z'))).toBe('morning'); // 9:05 a.m. EDT
    expect(editionFor(new Date('2026-07-02T22:05:00Z'))).toBe('evening'); // 6:05 p.m. EDT
  });
});
