// Daily data job: downloads every bill and official (CRS) summary for the
// current Congress from api.congress.gov and writes static files the app reads:
//   public/data/bills-meta.json          when it ran, counts
//   public/data/bills-index.json         one compact row per bill (for browse/search)
//   public/data/summaries/<id>.json      the latest official summary of one bill
// The API key is only used here (GitHub Actions secret), never in the website.
//
// Run locally:  node --env-file=.env.local scripts/fetch-bills.mjs

import fs from 'node:fs/promises';
import path from 'node:path';

const KEY = process.env.CONGRESS_API_KEY;
const API = 'https://api.congress.gov/v3';
const OUT = path.resolve('public/data');
const PAGE = 250;

/** The Congress in session: a new one starts on Jan 3 of each odd year (119th = 2025-2026). */
export function currentCongress(d = new Date()) {
  const y = d.getUTCFullYear();
  const startedThisYear = y % 2 === 1 && (d.getUTCMonth() > 0 || d.getUTCDate() >= 3);
  const firstYear = y % 2 === 1 ? (startedThisYear ? y : y - 2) : y - 1;
  return (firstYear - 1789) / 2 + 1;
}

async function get(url, tries = 4) {
  const u = new URL(url);
  u.searchParams.set('format', 'json');
  u.searchParams.set('api_key', KEY);
  for (let i = 1; ; i++) {
    const res = await fetch(u);
    if (res.ok) return res.json();
    if (i >= tries || (res.status < 500 && res.status !== 429)) {
      throw new Error(`${res.status} ${res.statusText} for ${url}`);
    }
    await new Promise((r) => setTimeout(r, 2000 * i));
  }
}

/** Follows pagination; congress.gov returns at most 250 items per page. */
async function getAll(firstUrl, listKey) {
  const out = [];
  let url = firstUrl;
  while (url) {
    const data = await get(url);
    out.push(...(data[listKey] ?? []));
    url = data.pagination?.next ?? null;
    process.stdout.write(`\r  ${listKey}: ${out.length}${data.pagination?.count ? ' / ' + data.pagination.count : ''}   `);
  }
  process.stdout.write('\n');
  return out;
}

/** CRS summaries come as simple HTML. Turn them into plain paragraphs (the app never renders HTML). */
export function htmlToParagraphs(html) {
  return html
    .replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .split('\n')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const billId = (congress, type, number) => `${congress}-${String(type).toLowerCase()}-${number}`;

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  if (!KEY) {
    console.warn('CONGRESS_API_KEY is not set: skipping bill data (the Bills page will say it is unavailable).');
    return;
  }
  const congress = currentCongress();
  console.log(`Congress: ${congress}`);

  const started = new Date(Date.now() - 5 * 60_000).toISOString().slice(0, 19) + 'Z';
  const bills = await getAll(`${API}/bill/${congress}?sort=updateDate+desc&limit=${PAGE}`, 'bills');
  // Bills updated while we were paging jump to the front of the list and can be
  // missed, so fetch everything updated since the run started once more.
  bills.unshift(
    ...(await getAll(
      `${API}/bill/${congress}?fromDateTime=${started}&toDateTime=${new Date().toISOString().slice(0, 19)}Z&limit=${PAGE}`,
      'bills',
    )),
  );
  const summaries = await getAll(
    `${API}/summaries/${congress}?fromDateTime=${congress * 2 + 1787}-01-01T00:00:00Z&toDateTime=${new Date()
      .toISOString()
      .slice(0, 19)}Z&sort=updateDate+desc&limit=${PAGE}`,
    'summaries',
  );

  // Latest summary per bill (a bill gets a new summary at each major stage).
  const latest = new Map();
  for (const s of summaries) {
    if (!s.bill || !s.text) continue;
    const id = billId(s.bill.congress, s.bill.type, s.bill.number);
    const prev = latest.get(id);
    const key = `${s.actionDate ?? ''} ${s.lastSummaryUpdateDate ?? ''}`;
    if (!prev || key > prev.key) latest.set(id, { key, s });
  }

  await fs.rm(path.join(OUT, 'summaries'), { recursive: true, force: true });
  await fs.mkdir(path.join(OUT, 'summaries'), { recursive: true });
  for (const [id, { s }] of latest) {
    await fs.writeFile(
      path.join(OUT, 'summaries', `${id}.json`),
      JSON.stringify({
        id,
        stage: s.actionDesc ?? '',
        stageDate: s.actionDate ?? '',
        updated: (s.lastSummaryUpdateDate ?? '').slice(0, 10),
        paragraphs: htmlToParagraphs(s.text),
      }),
    );
  }

  // Compact index: [id, title, introducedDate, latestActionDate, latestActionText, hasSummary]
  const seen = new Set();
  const index = [];
  for (const b of bills) {
    const id = billId(b.congress, b.type, b.number);
    if (seen.has(id)) continue; // pages can shift while paginating by update date
    seen.add(id);
    const action = (b.latestAction?.text ?? '').replace(/\s+/g, ' ').trim();
    index.push([
      id,
      (b.title ?? '').trim(),
      b.introducedDate ?? '',
      b.latestAction?.actionDate ?? '',
      action.length > 160 ? action.slice(0, 157) + '…' : action,
      latest.has(id) ? 1 : 0,
    ]);
  }
  await fs.writeFile(path.join(OUT, 'bills-index.json'), JSON.stringify(index));
  await fs.writeFile(
    path.join(OUT, 'bills-meta.json'),
    JSON.stringify({ congress, generatedAt: new Date().toISOString(), bills: index.length, summaries: latest.size }),
  );
  console.log(`Wrote ${index.length} bills and ${latest.size} summaries.`);
}

if (process.argv[1]?.endsWith('fetch-bills.mjs')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
