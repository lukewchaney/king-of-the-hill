// Daily data job: downloads every bill and official (CRS) summary for the
// current Congress from api.congress.gov and writes static files the app reads:
//   public/data/bills-meta.json          when it ran, counts
//   public/data/bills-index.json         one compact row per bill (for browse/search)
//   public/data/summaries/<id>.json      the latest CRS summary of one bill
//   public/data/official/<id>.json       the committee report's "Purpose and Summary" for one bill
// The API key is only used here (GitHub Actions secret), never in the website.
//
// Run locally:  node --env-file=.env.local scripts/fetch-bills.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { extractPurposeAndSummary, loadCache, pool, reportPageUrl, saveCache } from './committee-reports.mjs';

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
  if (u.hostname === 'api.congress.gov') u.searchParams.set('format', 'json');
  u.searchParams.set('api_key', KEY);
  for (let i = 1; ; i++) {
    const res = await fetch(u);
    if (res.ok) return u.hostname === 'api.congress.gov' ? res.json() : res.text();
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

  const official = await committeeReportSummaries(congress);
  // Bills that already have an AI summary (made by the updates job) keep their flag.
  const aiDone = new Set(
    (await fs.readdir(path.resolve('.cache/ai-bills')).catch(() => [])).map((f) => f.replace(/[.]json$/, '')),
  );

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
      (latest.has(id) ? 1 : 0) | (official.has(id) ? 2 : 0) | (aiDone.has(id) ? 4 : 0),
    ]);
  }
  await fs.writeFile(path.join(OUT, 'bills-index.json'), JSON.stringify(index));
  await fs.writeFile(
    path.join(OUT, 'bills-meta.json'),
    JSON.stringify({
      congress,
      generatedAt: new Date().toISOString(),
      bills: index.length,
      summaries: latest.size,
      official: official.size,
    }),
  );
  console.log(`Wrote ${index.length} bills, ${latest.size} CRS summaries and ${official.size} committee-report summaries.`);
}

/**
 * Committee reports -> "Purpose and Summary" per bill. Reports are cached by their
 * update date, so after the first run only new or changed reports are downloaded.
 */
async function committeeReportSummaries(congress) {
  const reports = await getAll(`${API}/committee-report/${congress}?limit=${PAGE}`, 'reports');
  const cache = await loadCache();
  const key = (r) => `${congress}-${r.type.toLowerCase()}-${r.number}-${r.part || 1}`;
  const todo = reports.filter((r) => cache[key(r)]?.updateDate !== r.updateDate);
  console.log(`  committee reports: ${reports.length} (${todo.length} new or changed)`);
  let done = 0;
  await pool(todo, 4, async (r) => {
    const type = r.type.toLowerCase();
    try {
      const detail = (await get(`${API}/committee-report/${congress}/${type}/${r.number}`)).committeeReports?.[0] ?? {};
      const bills = (detail.associatedBill ?? []).map((b) => billId(b.congress, b.type, b.number));
      let html = null;
      if (bills.length) {
        // GovInfo has the plain text for single-part reports; otherwise use the link congress.gov gives.
        if (!(r.part > 1)) html = await get(`https://api.govinfo.gov/packages/CRPT-${congress}${type}${r.number}/htm`).catch(() => null);
        if (!html) {
          const t = await get(`${API}/committee-report/${congress}/${type}/${r.number}/text`);
          const versions = (t.text ?? []).flatMap((v) => v.formats ?? []).filter((f) => f.type === 'Formatted Text');
          const url = versions.find((f) => f.url.includes(`-pt${r.part}`) || !(r.part > 1))?.url ?? versions[0]?.url;
          if (url) html = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KingOfTheHill daily job)' } })).text();
        }
      }
      cache[key(r)] = {
        updateDate: r.updateDate,
        citation: r.citation,
        url: reportPageUrl(congress, type, r.number, r.part),
        bills,
        summary: html ? extractPurposeAndSummary(html) : null,
      };
    } catch (e) {
      console.warn(`\n  skipped ${r.citation}: ${e.message}`); // tried again tomorrow
    }
    process.stdout.write(`\r  reports processed: ${++done} / ${todo.length}   `);
  });
  if (todo.length) process.stdout.write('\n');
  await saveCache(cache);

  // One summary per bill: the most recent report that has one.
  const best = new Map();
  for (const [k, v] of Object.entries(cache)) {
    if (!k.startsWith(`${congress}-`) || !v.summary) continue;
    for (const id of v.bills) {
      const prev = best.get(id);
      if (!prev || v.updateDate > prev.updateDate) best.set(id, v);
    }
  }
  await fs.rm(path.join(OUT, 'official'), { recursive: true, force: true });
  await fs.mkdir(path.join(OUT, 'official'), { recursive: true });
  for (const [id, v] of best) {
    await fs.writeFile(
      path.join(OUT, 'official', `${id}.json`),
      JSON.stringify({ id, citation: v.citation, url: v.url, heading: v.summary.heading, paragraphs: v.summary.paragraphs }),
    );
  }
  return best;
}

if (process.argv[1]?.endsWith('fetch-bills.mjs')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
