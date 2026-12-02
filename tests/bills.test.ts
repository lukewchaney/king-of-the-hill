import { describe, expect, it } from 'vitest';
import { billLabel, billNumberQuery, congressGovUrl, filterBills, type BillRow } from '../src/lib/bills';
// @ts-expect-error plain JS module without types
import { currentCongress, htmlToParagraphs } from '../scripts/fetch-bills.mjs';

const row = (id: string, title: string, actionDate: string, action = 'Referred.', hasSummary = false): BillRow => ({
  id,
  title,
  introduced: actionDate,
  actionDate,
  action,
  summaries: { crs: hasSummary, official: false, ai: false },
});

describe('bills', () => {
  const rows = [
    row('119-hr-5', 'Defense Act', '2026-01-01'),
    row('119-s-12', 'Farm Bill', '2026-03-01', 'Became Public Law No: 119-1.', true),
    row('119-hres-5', 'Honoring teachers', '2026-02-01'),
  ];

  it('labels and links', () => {
    expect(billLabel('119-hjres-7')).toBe('H.J.Res. 7');
    expect(congressGovUrl('119-hr-10167')).toBe('https://www.congress.gov/bill/119th-congress/house-bill/10167');
    expect(congressGovUrl('121-s-3', 'text')).toBe('https://www.congress.gov/bill/121st-congress/senate-bill/3/text');
  });

  it('finds bills by number, however it is typed', () => {
    expect(billNumberQuery('H.R. 5')).toBe('hr-5');
    expect(billNumberQuery('s 12')).toBe('s-12');
    expect(billNumberQuery('defense')).toBeNull();
    expect(filterBills(rows, 'hr 5', 'all', 'all', 'any', 'action').map((r) => r.id)).toEqual(['119-hr-5']);
  });

  it('finds a bare number in any bill type, exact matches first', () => {
    const more = [...rows, row('119-s-5', 'Senate five', '2026-04-01'), row('119-hr-77', 'Act of 5', '2026-05-01'), row('119-hr-78', 'Act of 2025', '2026-05-01')];
    expect(filterBills(more, '5', 'all', 'all', 'any', 'action').map((r) => r.id)).toEqual([
      '119-hr-5',
      '119-s-5',
      '119-hres-5',
      '119-hr-77',
    ]);
  });

  it('filters by kind of summary', () => {
    expect(filterBills(rows, '', 'all', 'all', 'crs', 'action').map((r) => r.id)).toEqual(['119-s-12']);
    expect(filterBills(rows, '', 'all', 'all', 'none', 'action').map((r) => r.id)).toEqual(['119-hres-5', '119-hr-5']);
    expect(filterBills(rows, '', 'all', 'all', 'ai', 'action')).toEqual([]);
  });

  it('filters and sorts', () => {
    expect(filterBills(rows, '', 'all', 'all', 'any', 'action').map((r) => r.id)).toEqual(['119-s-12', '119-hres-5', '119-hr-5']);
    expect(filterBills(rows, '', 'House', 'bill', 'any', 'action').map((r) => r.id)).toEqual(['119-hr-5']);
    expect(filterBills(rows, '', 'all', 'law', 'any', 'action').map((r) => r.id)).toEqual(['119-s-12']);
    expect(filterBills(rows, 'farm', 'all', 'all', 'crs', 'action').map((r) => r.id)).toEqual(['119-s-12']);
  });
});

describe('daily bill job', () => {
  it('knows which Congress is in session', () => {
    expect(currentCongress(new Date('2026-12-02T00:00:00Z'))).toBe(119);
    expect(currentCongress(new Date('2027-01-02T00:00:00Z'))).toBe(119);
    expect(currentCongress(new Date('2027-01-03T12:00:00Z'))).toBe(120);
  });

  it('turns summary HTML into plain paragraphs', () => {
    expect(htmlToParagraphs('<p><strong>Act</strong></p><p>Does A &amp; B.</p><ul><li>One</li></ul>')).toEqual([
      'Act',
      'Does A & B.',
      '• One',
    ]);
  });
});
