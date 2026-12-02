import { describe, expect, it } from 'vitest';
import { coffeeSuggestions } from '../src/lib/coffee';
import { blankContact, type Contact, type Meeting } from '../src/lib/models';
import {
  contactsToCsv,
  guessMapping,
  parseCsv,
  parseDate,
  planImport,
  rowsToContacts,
} from '../src/lib/transfer';

const c = (over: Partial<Contact>): Contact => ({ ...blankContact(), ...over });

describe('coffee suggestions', () => {
  const now = '2026-12-02';
  const recent = c({ name: 'Recent', lastCoffee: '2026-11-01' });
  const old = c({ name: 'Old', lastCoffee: '2026-01-01', jobLikelihood: 'Unlikely' });
  const older = c({ name: 'Older', lastCoffee: '2025-06-01', jobLikelihood: 'No' });
  const never = c({ name: 'Never', jobLikelihood: 'Yes' });
  const ignored = c({ name: 'Ignored', lastCoffee: '2025-01-01', coffeeIgnoredOn: '2026-11-20' });
  const ignoredLongAgo = c({ name: 'IgnoredLongAgo', lastCoffee: '2025-01-01', coffeeIgnoredOn: '2026-06-01' });
  const booked = c({ name: 'Booked', lastCoffee: '2025-01-01' });
  const meeting: Meeting = {
    id: 'm',
    contactId: booked.id,
    date: '2026-12-10',
    time: '',
    place: '',
    notes: '',
    done: false,
    createdAt: '',
    updatedAt: '',
  };
  const all = [recent, old, older, never, ignored, ignoredLongAgo, booked];

  it('suggests 90+ days and never-met; skips recent, recently ignored and already booked', () => {
    const names = coffeeSuggestions(all, [meeting], false, now).map((s) => s.contact.name);
    expect(names).toEqual(['IgnoredLongAgo', 'Older', 'Old', 'Never']);
  });

  it('job search mode puts likely jobs first', () => {
    const names = coffeeSuggestions(all, [meeting], true, now).map((s) => s.contact.name);
    expect(names).toEqual(['Never', 'IgnoredLongAgo', 'Old', 'Older']);
  });
});

describe('CSV', () => {
  it('parses quotes, commas and newlines inside fields', () => {
    expect(parseCsv('a,b\r\n"x, y","line1\nline2"\n"say ""hi""",z')).toEqual([
      ['a', 'b'],
      ['x, y', 'line1\nline2'],
      ['say "hi"', 'z'],
    ]);
  });

  it('round-trips our own export', () => {
    const src = [
      c({
        name: 'Jane Doe',
        company: 'Office of Sen. X',
        email: 'jane@x.gov',
        phone: '+1 202 555 0100',
        type: 'Government',
        reachedOut: true,
        jobLikelihood: 'Likely',
        lastCoffee: '2026-10-01',
        notes: 'Met at "hearing", likes, commas',
      }),
    ];
    const rows = parseCsv(contactsToCsv(src));
    const back = rowsToContacts(rows, guessMapping(rows[0]))[0];
    expect(back).toMatchObject({
      name: 'Jane Doe',
      company: 'Office of Sen. X',
      email: 'jane@x.gov',
      phone: '+1 202 555 0100',
      type: 'Government',
      reachedOut: true,
      hadCoffee: true,
      jobLikelihood: 'Likely',
      lastCoffee: '2026-10-01',
      notes: 'Met at "hearing", likes, commas',
    });
  });

  it('defuses spreadsheet formulas on export', () => {
    expect(contactsToCsv([c({ name: '=HYPERLINK("x")' })])).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('reads a LinkedIn-style export, joining names and keeping extras in notes', () => {
    const rows = parseCsv(
      'First Name,Last Name,URL,Email Address,Company,Position,Connected On\n' +
        'John,Smith,https://linkedin.com/in/js,,Heritage,Analyst,12 Mar 2024\n',
    );
    const map = guessMapping(rows[0]);
    expect(map).toEqual(['firstName', 'lastName', 'toNotes', 'email', 'company', 'title', 'toNotes']);
    const [john] = rowsToContacts(rows, map);
    expect(john).toMatchObject({ name: 'John Smith', company: 'Heritage', title: 'Analyst' });
    expect(john.notes).toBe('URL: https://linkedin.com/in/js\nConnected On: 12 Mar 2024');
  });

  it('parses common date formats', () => {
    expect(parseDate('3/7/2025')).toBe('2025-03-07');
    expect(parseDate('2025-03-07T10:00')).toBe('2025-03-07');
    expect(parseDate('nonsense')).toBe('');
  });
});

describe('import duplicates', () => {
  const existing = [c({ name: 'Ann Lee', email: 'ann@x.org', notes: 'old note', phone: '' })];
  const incoming = [
    c({ name: 'Ann Lee', email: 'ANN@x.org', phone: '555', notes: 'new note' }),
    c({ name: 'Bob', company: 'CSIS' }),
    c({ name: 'bob ', company: 'csis' }),
  ];

  it('skip keeps existing and does not add duplicates within the file', () => {
    const p = planImport(existing, incoming, 'skip');
    expect([p.added, p.skipped]).toEqual([1, 2]);
    expect(p.toSave.map((x) => x.name)).toEqual(['Bob']);
  });

  it('merge fills blanks and appends notes', () => {
    const p = planImport(existing, incoming, 'merge');
    const ann = p.toSave.find((x) => x.id === existing[0].id)!;
    expect(ann.phone).toBe('555');
    expect(ann.notes).toBe('old note\n\nnew note');
    expect([p.added, p.merged]).toEqual([1, 2]);
  });

  it('replace overwrites but keeps the id', () => {
    const p = planImport(existing, incoming, 'replace');
    const ann = p.toSave.find((x) => x.id === existing[0].id)!;
    expect(ann.notes).toBe('new note');
  });
});
