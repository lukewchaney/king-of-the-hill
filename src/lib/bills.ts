// Bill data published daily by scripts/fetch-bills.mjs as static files on the site.

export interface BillRow {
  id: string; // e.g. "119-hr-1234"
  title: string;
  introduced: string; // YYYY-MM-DD
  actionDate: string;
  action: string;
  /** Which kinds of summary exist for this bill. */
  summaries: { crs: boolean; official: boolean; ai: boolean };
}

/** Bit flags in the published index: 1 = CRS, 2 = official (other congress.gov source), 4 = AI. */
export const SUMMARY_FLAGS = { crs: 1, official: 2, ai: 4 } as const;

export interface BillsMeta {
  congress: number;
  generatedAt: string;
  bills: number;
  summaries: number;
}

export interface BillSummary {
  id: string;
  stage: string; // e.g. "Introduced in House", "Public Law"
  stageDate: string;
  updated: string;
  paragraphs: string[];
}

export const BILL_TYPES: Record<string, { label: string; short: string; slug: string; chamber: 'House' | 'Senate'; kind: 'bill' | 'resolution' }> = {
  hr: { label: 'House bill', short: 'H.R.', slug: 'house-bill', chamber: 'House', kind: 'bill' },
  s: { label: 'Senate bill', short: 'S.', slug: 'senate-bill', chamber: 'Senate', kind: 'bill' },
  hjres: { label: 'House joint resolution', short: 'H.J.Res.', slug: 'house-joint-resolution', chamber: 'House', kind: 'resolution' },
  sjres: { label: 'Senate joint resolution', short: 'S.J.Res.', slug: 'senate-joint-resolution', chamber: 'Senate', kind: 'resolution' },
  hconres: { label: 'House concurrent resolution', short: 'H.Con.Res.', slug: 'house-concurrent-resolution', chamber: 'House', kind: 'resolution' },
  sconres: { label: 'Senate concurrent resolution', short: 'S.Con.Res.', slug: 'senate-concurrent-resolution', chamber: 'Senate', kind: 'resolution' },
  hres: { label: 'House resolution', short: 'H.Res.', slug: 'house-resolution', chamber: 'House', kind: 'resolution' },
  sres: { label: 'Senate resolution', short: 'S.Res.', slug: 'senate-resolution', chamber: 'Senate', kind: 'resolution' },
};

export function parseBillId(id: string) {
  const [congress, type, number] = id.split('-');
  return { congress: Number(congress), type, number, info: BILL_TYPES[type] };
}

/** "H.R. 1234" */
export function billLabel(id: string): string {
  const { type, number, info } = parseBillId(id);
  return `${info?.short ?? type.toUpperCase()} ${number}`;
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function congressGovUrl(id: string, page: '' | 'text' | 'all-actions' = ''): string {
  const { congress, number, info } = parseBillId(id);
  return `https://www.congress.gov/bill/${ordinal(congress)}-congress/${info?.slug ?? 'house-bill'}/${number}${page ? '/' + page : ''}`;
}

const dataUrl = (file: string) => `${import.meta.env.BASE_URL}data/${file}`;

let indexPromise: Promise<{ meta: BillsMeta; rows: BillRow[] } | null> | null = null;

/** Loads (once) the index of all bills. Resolves to null when the data isn't published yet. */
export function loadBills() {
  indexPromise ??= (async () => {
    const [metaRes, indexRes] = await Promise.all([fetch(dataUrl('bills-meta.json')), fetch(dataUrl('bills-index.json'))]);
    if (!metaRes.ok || !indexRes.ok) return null;
    const meta = (await metaRes.json()) as BillsMeta;
    const raw = (await indexRes.json()) as [string, string, string, string, string, number][];
    const rows = raw.map(([id, title, introduced, actionDate, action, s]) => ({
      id,
      title,
      introduced,
      actionDate,
      action,
      summaries: {
        crs: (s & SUMMARY_FLAGS.crs) !== 0,
        official: (s & SUMMARY_FLAGS.official) !== 0,
        ai: (s & SUMMARY_FLAGS.ai) !== 0,
      },
    }));
    return { meta, rows };
  })().catch(() => {
    indexPromise = null; // allow a retry (e.g. after coming back online)
    return null;
  });
  return indexPromise;
}

export async function loadSummary(id: string): Promise<BillSummary | null> {
  if (!/^\d+-[a-z]+-\d+$/.test(id)) return null;
  const res = await fetch(dataUrl(`summaries/${id}.json`));
  return res.ok ? ((await res.json()) as BillSummary) : null;
}

export interface OfficialSummary {
  id: string;
  citation: string; // e.g. "H. Rept. 119-300"
  url: string; // the report on congress.gov
  heading: string; // e.g. "Purpose and Summary"
  paragraphs: string[];
}

export async function loadOfficialSummary(id: string): Promise<OfficialSummary | null> {
  if (!/^\d+-[a-z]+-\d+$/.test(id)) return null;
  const res = await fetch(dataUrl(`official/${id}.json`));
  return res.ok ? ((await res.json()) as OfficialSummary) : null;
}

export interface AiSummary {
  id: string;
  paragraphs: string[];
  version: string; // bill text version it was written from, e.g. "Introduced in House"
  versionDate: string;
  model: string;
  generated: string;
}

export async function loadAiSummary(id: string): Promise<AiSummary | null> {
  if (!/^[0-9]+-[a-z]+-[0-9]+$/.test(id)) return null;
  const res = await fetch(dataUrl(`ai/${id}.json`));
  return res.ok ? ((await res.json()) as AiSummary) : null;
}

/** Turns "hr 1234", "H.R.1234", "s. 5" into a bill id suffix like "hr-1234". */
export function billNumberQuery(q: string): string | null {
  const m = q
    .toLowerCase()
    .replace(/[.\s]/g, '')
    .match(/^(hr|s|hjres|sjres|hconres|sconres|hres|sres)(\d+)$/);
  return m ? `${m[1]}-${m[2]}` : null;
}

export type BillSort = 'action' | 'introduced' | 'number';
export type ChamberFilter = 'all' | 'House' | 'Senate';
export type KindFilter = 'all' | 'bill' | 'resolution' | 'law';
export type SummaryFilter = 'any' | 'crs' | 'official' | 'ai' | 'none';

export function filterBills(
  rows: BillRow[],
  q: string,
  chamber: ChamberFilter,
  kind: KindFilter,
  summary: SummaryFilter,
  sort: BillSort,
): BillRow[] {
  const num = billNumberQuery(q.trim());
  // Just a number ("10167"): that number in any bill type, plus titles containing it.
  const bare = /^\d+$/.test(q.trim()) ? q.trim() : null;
  const bareInTitle = new RegExp(`(^|[^\\d])${bare}($|[^\\d])`); // whole number only: "5" not in "2025"
  const words = num || bare ? [] : q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = rows.filter((r) => {
    const { type, info } = parseBillId(r.id);
    if (num) return r.id.endsWith(`-${num}`) && r.id.split('-')[1] === num.split('-')[0];
    if (bare) return r.id.split('-')[2] === bare || bareInTitle.test(r.title);
    if (chamber !== 'all' && info?.chamber !== chamber) return false;
    if (kind === 'law' && !/public law|became private law|signed by president/i.test(r.action)) return false;
    if ((kind === 'bill' || kind === 'resolution') && info?.kind !== kind) return false;
    if (summary === 'none' && (r.summaries.crs || r.summaries.official || r.summaries.ai)) return false;
    if (summary !== 'any' && summary !== 'none' && !r.summaries[summary]) return false;
    if (words.length) {
      const hay = `${r.title} ${type} ${r.action}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }
    return true;
  });
  const n = (id: string) => Number(id.split('-')[2]);
  if (sort === 'action') out.sort((a, b) => b.actionDate.localeCompare(a.actionDate) || n(b.id) - n(a.id));
  else if (sort === 'introduced') out.sort((a, b) => b.introduced.localeCompare(a.introduced) || n(b.id) - n(a.id));
  else out.sort((a, b) => a.id.split('-')[1].localeCompare(b.id.split('-')[1]) || n(a.id) - n(b.id));
  if (bare) {
    // Bills with exactly that number first (H.R. before S. before resolutions), then title matches.
    const order = Object.keys(BILL_TYPES);
    const exact = (r: BillRow) => r.id.split('-')[2] === bare;
    out.sort((a, b) => {
      const ea = exact(a);
      const eb = exact(b);
      if (ea !== eb) return ea ? -1 : 1;
      return ea ? order.indexOf(a.id.split('-')[1]) - order.indexOf(b.id.split('-')[1]) : 0;
    });
  }
  return out;
}
