// Contact import/export: CSV (spreadsheets, Outlook, Gmail, LinkedIn), vCard,
// column matching and duplicate handling. Pure functions; no network.

import { CONTACT_TYPES, JOB_LIKELIHOODS, blankContact, nowIso, sanitizeContact, type Contact } from './models';

// ---------- CSV ----------

/** RFC 4180 CSV parser: quoted fields, "" escapes, newlines inside quotes, BOM, ; or , separators. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function csvCell(v: string): string {
  // Defuse spreadsheet formulas (=, +, -, @) so opening the file can't run anything.
  // Phone numbers like "+1 202..." are left alone.
  if (/^([=@\t\r]|[+-][^\d\s(])/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export const CSV_COLUMNS = [
  'Name',
  'Title',
  'Company',
  'Email',
  'Phone',
  'Other emails',
  'Other phones',
  'Type',
  'Reached out',
  'Had coffee',
  'Likelihood of job',
  'Last coffee',
  'Notes',
] as const;

export function contactsToCsv(contacts: Contact[]): string {
  const yn = (b: boolean) => (b ? 'Yes' : 'No');
  const lines = [CSV_COLUMNS.join(',')];
  for (const c of contacts) {
    lines.push(
      [
        c.name,
        c.title,
        c.company,
        c.email,
        c.phone,
        c.otherEmails.join('; '),
        c.otherPhones.join('; '),
        c.type,
        yn(c.reachedOut),
        yn(c.hadCoffee),
        c.jobLikelihood,
        c.lastCoffee,
        c.notes,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n'; // BOM so Excel reads accents correctly
}

// ---------- vCard ----------

function vEsc(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => `\\${m}`);
}

export function contactsToVcf(contacts: Contact[]): string {
  return contacts
    .map((c) => {
      const parts = c.name.trim().split(/\s+/);
      const last = parts.length > 1 ? parts.pop()! : '';
      const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${vEsc(c.name)}`, `N:${vEsc(last)};${vEsc(parts.join(' '))};;;`];
      if (c.company) lines.push(`ORG:${vEsc(c.company)}`);
      if (c.title) lines.push(`TITLE:${vEsc(c.title)}`);
      if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${vEsc(c.email)}`);
      for (const e of c.otherEmails) lines.push(`EMAIL;TYPE=INTERNET:${vEsc(e)}`);
      if (c.phone) lines.push(`TEL:${vEsc(c.phone)}`);
      for (const t of c.otherPhones) lines.push(`TEL:${vEsc(t)}`);
      if (c.notes) lines.push(`NOTE:${vEsc(c.notes)}`);
      lines.push('END:VCARD');
      return lines.join('\r\n');
    })
    .join('\r\n');
}

// ---------- column matching ----------

export type FieldTarget =
  | 'name'
  | 'firstName'
  | 'lastName'
  | 'title'
  | 'company'
  | 'email'
  | 'phone'
  | 'otherEmails'
  | 'otherPhones'
  | 'type'
  | 'reachedOut'
  | 'hadCoffee'
  | 'jobLikelihood'
  | 'lastCoffee'
  | 'notes'
  | 'toNotes' // keep as "Column: value" in Notes
  | 'skip';

export const FIELD_LABELS: Record<FieldTarget, string> = {
  name: 'Name (full)',
  firstName: 'First name',
  lastName: 'Last name',
  title: 'Title',
  company: 'Company',
  email: 'Email',
  phone: 'Phone',
  otherEmails: 'Other emails',
  otherPhones: 'Other phones',
  type: 'Type',
  reachedOut: 'Reached out',
  hadCoffee: 'Had coffee',
  jobLikelihood: 'Likelihood of job',
  lastCoffee: 'Last coffee date',
  notes: 'Notes',
  toNotes: 'Add to notes',
  skip: "Don't import",
};

const GUESSES: [RegExp, FieldTarget][] = [
  [/^(full ?name|name|display ?name)$/i, 'name'],
  [/^(first ?name|given ?name)$/i, 'firstName'],
  [/^(last ?name|surname|family ?name)$/i, 'lastName'],
  [/^(title|job ?title|position|role)$/i, 'title'],
  [/^(company|organi[sz]ation( 1 - name)?|employer|office)$/i, 'company'],
  [/^(other ?e-?mails?|e-?mail ?[2-9].*|e-?mail [2-9] - value)$/i, 'otherEmails'],
  [/^(other ?phones?|phone ?[2-9].*|phone [2-9] - value)$/i, 'otherPhones'],
  [/^(e-?mail( ?address)?|e-?mail 1 - value|primary e-?mail)$/i, 'email'],
  [/^(phone|mobile( ?phone)?|business ?phone|phone( 1 - value)?|primary ?phone|telephone)$/i, 'phone'],
  [/^(type|category|contact ?type)$/i, 'type'],
  [/^reached ?out$/i, 'reachedOut'],
  [/^had ?coffee$/i, 'hadCoffee'],
  [/^(likelihood( of job)?|job ?likelihood)$/i, 'jobLikelihood'],
  [/^(last ?coffee|last ?met|last ?meeting)$/i, 'lastCoffee'],
  [/^(notes?|comments?)$/i, 'notes'],
];

/** Guess a target for each column. Columns we don't recognise but that have data go to Notes. */
export function guessMapping(headers: string[]): FieldTarget[] {
  const used = new Set<FieldTarget>();
  return headers.map((h) => {
    const hit = GUESSES.find(([re]) => re.test(h.trim()));
    if (hit) {
      let t = hit[1];
      // A second email/phone column (e.g. "Mobile Phone" after "Business Phone") becomes an extra one.
      if (used.has(t) && t === 'email') t = 'otherEmails';
      if (used.has(t) && t === 'phone') t = 'otherPhones';
      if (!used.has(t) || t === 'otherEmails' || t === 'otherPhones' || t === 'toNotes') {
        used.add(t);
        return t;
      }
    }
    return h.trim() ? 'toNotes' : 'skip';
  });
}

function parseBool(v: string): boolean {
  return /^(y|yes|true|1|x|✓)$/i.test(v.trim());
}

function matchEnum<T extends string>(v: string, options: readonly T[]): T | '' {
  const s = v.trim().toLowerCase();
  return options.find((o) => o.toLowerCase() === s) ?? '';
}

/** Accepts YYYY-MM-DD, M/D/YYYY, M/D/YY and anything Date can parse; returns YYYY-MM-DD or ''. */
export function parseDate(v: string): string {
  const s = v.trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (us) {
    const y = us[3].length === 2 ? 2000 + +us[3] : +us[3];
    return `${y}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Turn CSV rows (first row = headers) into contacts using the chosen mapping. */
export function rowsToContacts(rows: string[][], mapping: FieldTarget[]): Contact[] {
  const [headers, ...data] = rows;
  const out: Contact[] = [];
  for (const row of data) {
    const c = blankContact();
    let first = '';
    let last = '';
    const extra: string[] = [];
    mapping.forEach((target, i) => {
      const v = (row[i] ?? '').trim();
      if (!v) return;
      switch (target) {
        case 'firstName':
          first = v;
          break;
        case 'lastName':
          last = v;
          break;
        case 'reachedOut':
        case 'hadCoffee':
          c[target] = parseBool(v);
          break;
        case 'type':
          c.type = matchEnum(v, CONTACT_TYPES);
          break;
        case 'jobLikelihood':
          c.jobLikelihood = matchEnum(v, JOB_LIKELIHOODS);
          break;
        case 'lastCoffee':
          c.lastCoffee = parseDate(v);
          break;
        case 'otherEmails':
        case 'otherPhones':
          c[target].push(...v.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean));
          break;
        case 'toNotes':
          extra.push(`${headers[i]}: ${v}`);
          break;
        case 'skip':
          break;
        default:
          c[target] = v;
      }
    });
    if (!c.name) c.name = [first, last].filter(Boolean).join(' ');
    // An extra email/phone with no main one becomes the main one.
    if (!c.email && c.otherEmails.length) c.email = c.otherEmails.shift()!;
    if (!c.phone && c.otherPhones.length) c.phone = c.otherPhones.shift()!;
    if (extra.length) c.notes = [c.notes, ...extra].filter(Boolean).join('\n');
    if (c.lastCoffee) c.hadCoffee = true;
    if (c.name || c.email || c.company) out.push(sanitizeContact(c));
  }
  return out;
}

// ---------- duplicates ----------

export type DuplicateMode = 'skip' | 'merge' | 'replace';

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const emailsOf = (c: Contact) => [c.email, ...c.otherEmails].map(norm).filter(Boolean);

/** Any email in common, or (when either has no email) same name and company. */
export function isSameContact(a: Contact, b: Contact): boolean {
  const ea = emailsOf(a);
  const eb = emailsOf(b);
  if (ea.length && eb.length) return ea.some((e) => eb.includes(e));
  return !!norm(a.name) && norm(a.name) === norm(b.name) && norm(a.company) === norm(b.company);
}

export function mergeContacts(existing: Contact, incoming: Contact): Contact {
  const m: Contact = { ...existing };
  for (const k of ['name', 'title', 'company', 'email', 'phone', 'type', 'jobLikelihood'] as const) {
    if (!m[k] && incoming[k]) (m as unknown as Record<string, unknown>)[k] = incoming[k];
  }
  // Keep every distinct email and phone number.
  const add = (list: string[], main: string, values: string[]) => {
    const seen = new Set([main, ...list].map(norm));
    for (const v of values) if (v && !seen.has(norm(v))) (list.push(v), seen.add(norm(v)));
  };
  m.otherEmails = [...existing.otherEmails];
  add(m.otherEmails, m.email, [incoming.email, ...incoming.otherEmails]);
  m.otherPhones = [...existing.otherPhones];
  add(m.otherPhones, m.phone, [incoming.phone, ...incoming.otherPhones]);
  m.reachedOut = existing.reachedOut || incoming.reachedOut;
  m.hadCoffee = existing.hadCoffee || incoming.hadCoffee;
  if (incoming.lastCoffee > m.lastCoffee) m.lastCoffee = incoming.lastCoffee;
  const inNotes = incoming.notes.trim();
  if (inNotes && !existing.notes.includes(inNotes)) {
    m.notes = existing.notes ? `${existing.notes}\n\n${inNotes}` : inNotes;
  }
  m.updatedAt = nowIso();
  return m;
}

export interface ImportPlan {
  /** Contacts to save (new ones, and existing ones changed by merge/replace). */
  toSave: Contact[];
  added: number;
  merged: number;
  replaced: number;
  skipped: number;
  /** Map from imported contact id to the id it ended up with (for importing meetings). */
  idMap: Map<string, string>;
}

export function planImport(existing: Contact[], incoming: Contact[], mode: DuplicateMode): ImportPlan {
  const plan: ImportPlan = { toSave: [], added: 0, merged: 0, replaced: 0, skipped: 0, idMap: new Map() };
  const pool = [...existing];
  for (const inc of incoming) {
    const match = pool.find((e) => isSameContact(e, inc));
    if (!match) {
      // A backup restored into the same account keeps its ids; a clash with a
      // different person (should never happen) gets a fresh id.
      const c = pool.some((e) => e.id === inc.id) ? { ...inc, id: crypto.randomUUID() } : inc;
      plan.toSave.push(c);
      pool.push(c);
      plan.idMap.set(inc.id, c.id);
      plan.added++;
    } else if (mode === 'skip') {
      plan.idMap.set(inc.id, match.id);
      plan.skipped++;
    } else {
      const updated =
        mode === 'merge'
          ? mergeContacts(match, inc)
          : { ...inc, id: match.id, createdAt: match.createdAt, updatedAt: nowIso() };
      const prev = plan.toSave.findIndex((c) => c.id === match.id);
      if (prev >= 0) plan.toSave[prev] = updated;
      else plan.toSave.push(updated);
      pool[pool.indexOf(match)] = updated;
      plan.idMap.set(inc.id, match.id);
      if (mode === 'merge') plan.merged++;
      else plan.replaced++;
    }
  }
  return plan;
}
