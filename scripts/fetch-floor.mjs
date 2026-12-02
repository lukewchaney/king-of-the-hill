// Floor data job: writes
//   public/data/floor/live.json            House floor actions for the current/latest day + Senate status
//   public/data/floor/digest/index.json    dates that have a Daily Digest
//   public/data/floor/digest/<date>.json   "this day in Congress": both chambers' Daily Digest, parsed
// Sources (all public domain): House Clerk floor XML, senate.gov, GovInfo Congressional Record.
// Runs every 30 minutes on weekdays; digests already downloaded are kept.
//
// Run locally:  node --env-file=.env.local scripts/fetch-floor.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './committee-reports.mjs';

const KEY = process.env.CONGRESS_API_KEY; // api.data.gov key (also works for GovInfo)
const OUT = path.resolve('public/data/floor');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; KingOfTheHill floor job)' };

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

/** Today's date in Washington, as YYYY-MM-DD. */
export function easternDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);
}

async function text(url, opts = {}) {
  const res = await fetch(url, { headers: UA, ...opts });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.text();
}

// ---------- House: Clerk floor proceedings XML ----------

const ATTR = (tag, attr, xml) => xml.match(new RegExp(`<${tag}[^>]*\\b${attr}="([^"]*)"`))?.[1] ?? '';

/** "H.R. 185" -> "119-hr-185" */
export function itemToBillId(item, congress) {
  const m = item
    .toLowerCase()
    .replace(/[.\s]/g, '')
    .match(/^(hr|s|hjres|sjres|hconres|sconres|hres|sres)(\d+)$/);
  return m ? `${congress}-${m[1]}-${m[2]}` : null;
}

export function parseHouseFloor(xml) {
  const congress = Number(ATTR('legislative_congress', 'congress', xml)) || null;
  const day = ATTR('legislative_day', 'date', xml); // 20261201
  const finished = /<legislative_day_finished[^>]*>\s*Yes/i.test(xml);
  const next = ATTR('legislative_day_finished', 'next-legislative-day-convenes', xml); // 20261202T10:00
  const actions = [];
  for (const m of xml.matchAll(/<floor_action\b[\s\S]*?<\/floor_action>/g)) {
    const a = m[0];
    const time = ATTR('action_time', 'for-search', a); // 20261201T20:12:19
    const item = decode(a.match(/<action_item>([\s\S]*?)<\/action_item>/)?.[1] ?? '').trim();
    const raw = a.match(/<action_description>([\s\S]*?)<\/action_description>/)?.[1] ?? '';
    const vote = raw.match(/rollnumber=(\d+)/)?.[1] ?? '';
    actions.push({
      time: time ? `${time.slice(9, 11)}:${time.slice(12, 14)}` : '',
      item,
      bill: item && congress ? itemToBillId(item, congress) : null,
      text: decode(raw).replace(/\s+/g, ' ').trim(),
      vote: vote ? Number(vote) : null,
    });
  }
  actions.sort((x, y) => y.time.localeCompare(x.time)); // newest first
  const fmtDate = (s) => (s ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '');
  return {
    congress,
    date: fmtDate(day),
    finished,
    nextConvenes: next ? { date: fmtDate(next), time: next.slice(9, 14) } : null,
    actions,
  };
}

/** Bills taken up that day, most recent first, with their latest floor action. */
export function houseTopics(house, titles) {
  const seen = new Map();
  for (const a of house.actions) {
    if (!a.item || seen.has(a.item)) continue;
    seen.set(a.item, { item: a.item, bill: a.bill, title: (a.bill && titles.get(a.bill)) || '', last: a.text, time: a.time });
  }
  return [...seen.values()];
}

async function houseFloor() {
  // Today's file exists once the House meets; otherwise use the most recent day in the last week.
  for (let back = 0; back < 8; back++) {
    const d = easternDate(new Date(Date.now() - back * 86_400_000)).replace(/-/g, '');
    try {
      const xml = await text(`https://clerk.house.gov/floor/${d}.xml`);
      if (xml.includes('<floor_action')) return parseHouseFloor(xml);
    } catch {
      /* no session that day */
    }
  }
  return null;
}

// ---------- Senate: status from senate.gov ----------

export function parseSenateStatus(html) {
  const t = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const i = t.findIndex((l) => /^Previous Meeting$/i.test(l));
  const next = i > 1 ? `${t[i - 2]}: ${t[i - 1]}` : ''; // "Wednesday, Dec 02, 2026: Convene at 10:00 a.m."
  const previous = i >= 0 && t[i + 2] ? `${t[i + 1]}: ${t[i + 2]}` : '';
  return { schedule: next, previous };
}

// ---------- Daily Digest (Congressional Record) ----------

const BORING =
  /^(routine proceedings|measures introduced|additional cosponsors|statements on introduced bills|additional statements|executive communications|petitions and memorials|messages from the house|messages from the senate|executive reports of committees|notices of hearings|authorities for committees|privileges of the floor|amendments submitted|text of amendments|quorum calls|public bills and resolutions introduced|additional cosponsors|senate referrals|house referrals|presidential message|record votes)$/i;

/**
 * Parses a Daily Digest chamber section into headings with entries.
 * Each entry: { title, text }. Page references are removed.
 */
export function parseDigestChamber(raw) {
  let body = decode(raw);
  const start = body.search(/Chamber Action/);
  if (start < 0) return [];
  body = body.slice(start + 'Chamber Action'.length);
  const stop = body.search(/\n\s*(Committee Meetings|Senate Committee Meetings|House Committee Meetings)\s*\n/);
  if (stop >= 0) body = body.slice(0, stop);

  // Layout: an entry starts with a 2-space indent (or, after a break, at the margin, which is
  // how headings like "Measures Passed: ..." appear); wrapped lines continue at the margin;
  // an entry ends with filler characters and a "Page S5896" line.
  const PAGE_REF = /^\s*(Pages? [SHDE]\d+(-[SHDE]?\d+)?(, [SHDE]?\d+(-[SHDE]?\d+)?)*\.?|\[\[Page [A-Z]?\d+\]\])\s*$/;
  const paras = [];
  let brk = true;
  for (const rawLine of body.split('\n')) {
    const ended = rawLine.includes('\0');
    const l = rawLine.replace(/\0/g, '').replace(/\s+$/, '');
    if (!l.trim() || PAGE_REF.test(l) || /^Routine Proceedings, pages/i.test(l.trim())) {
      brk = true;
      continue;
    }
    const indent = l.match(/^ */)[0].length;
    // A "Heading: text" line at the margin right after a finished sentence also starts a new entry.
    const head = l.match(/^([A-Z][^:]{2,120}):(\s|$)/)?.[1] ?? '';
    const titleCase =
      head && head.split(/[\s-]+/).filter((w) => /^[a-z]/.test(w) && !/^(of|and|the|to|for|on|in|a|an|by|with|or|at|from)$/.test(w)).length === 0;
    const headingAfterSentence = indent === 0 && paras.length && titleCase && /[.)]$/.test(paras[paras.length - 1].text);
    if (brk || headingAfterSentence) paras.push({ indent: indent === 2 ? 2 : 0, text: l.trim() });
    else if (indent === 2 || !paras.length) paras.push({ indent, text: l.trim() });
    else paras[paras.length - 1].text += ' ' + l.trim();
    brk = ended;
  }
  const clean = (s) =>
    s
      .replace(/\s+(Pages?|page|pages) [SHDE]\d+[\w\s,–-]*$/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

  const sections = [];
  for (const p of paras) {
    const m = p.text.match(/^([A-Z][^:]{2,200}):\s*(.*)$/);
    if (p.indent === 0 && m) {
      sections.push({ heading: m[1].trim(), entries: [] });
      if (m[2]) sections[sections.length - 1].entries.push({ title: '', text: clean(m[2]) });
    } else if (sections.length) {
      const e = p.text.match(/^([^:]{3,120}?):\s{1,2}(.+)$/);
      sections[sections.length - 1].entries.push(
        e && p.indent === 2 ? { title: e[1].trim(), text: clean(e[2]) } : { title: '', text: clean(p.text) },
      );
    }
  }
  return sections
    .filter((s) => s.entries.some((e) => e.text || e.title))
    .map((s) => ({ ...s, minor: BORING.test(s.heading) }));
}

async function govinfo(url) {
  const u = new URL(url);
  u.searchParams.set('api_key', KEY);
  const res = await fetch(u, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return url.includes('/htm') ? res.text() : res.json();
}

const RAW_DIR = path.resolve('.cache/digest-raw');

/** Downloads one day's Daily Digest sections (raw text), or null if that issue has none. */
async function fetchDigestRaw(date) {
  const pkg = `CREC-${date}`;
  const { granules = [] } = await govinfo(`https://api.govinfo.gov/packages/${pkg}/granules?offsetMark=*&pageSize=300`);
  const dd = granules.filter((g) => /^Daily Digest\//.test(g.title));
  if (!dd.length) return null;
  const senateG = dd.find((g) => /Daily Digest\/(Highlights \+ )?Senate$/i.test(g.title) || /\+ Senate$/i.test(g.title));
  const houseG = dd.find((g) => /Daily Digest\/House of Representatives$/i.test(g.title));
  const highlightsG = dd.find((g) => /Highlights/i.test(g.title));
  const read = async (g) => (g ? govinfo(`https://api.govinfo.gov/packages/${pkg}/granules/${g.granuleId}/htm`) : '');
  const [senate, house] = await Promise.all([read(senateG), read(houseG)]);
  const highlights = highlightsG === senateG ? senate : await read(highlightsG);
  return { senate, house, highlights };
}

/** Builds the app's view of a day from its raw Digest text. */
export function buildDigest(date, raw) {
  let highlights = [];
  const hl = decode(raw.highlights || '').match(/HIGHLIGHTS\s*([\s\S]*?)\n\s*(Senate|House of Representatives)\s*\n/);
  if (hl)
    highlights = hl[1]
      .replace(/\0/g, '')
      .split(/\n\s*\n/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s && !/^See Resume of Congressional Activity\.?$/i.test(s));
  return {
    date,
    highlights,
    senate: parseDigestChamber(raw.senate || ''),
    house: parseDigestChamber(raw.house || ''),
    pdf: `https://www.congress.gov/congressional-record/${date.replace(/-/g, '/')}/daily-digest`,
  };
}

async function updateDigests() {
  const dir = path.join(OUT, 'digest');
  await fs.mkdir(dir, { recursive: true });
  await fs.mkdir(RAW_DIR, { recursive: true });
  const cached = new Set((await fs.readdir(RAW_DIR)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, 10)));

  // Download days we don't have yet (the Digest for a day appears the next day).
  // Every issue of the current Congress (newest first, 250 per page).
  const issues = [];
  let congress = null;
  for (let url = 'https://api.congress.gov/v3/daily-congressional-record?limit=250&format=json'; url; ) {
    const u = new URL(url);
    u.searchParams.set('api_key', KEY);
    u.searchParams.set('format', 'json');
    const res = await fetch(u);
    if (!res.ok) throw new Error(`congress.gov ${res.status}`);
    const page = await res.json();
    const list = page.dailyCongressionalRecord ?? [];
    // The newest Congress in the feed (pages mix in a few older issues, so use the maximum).
    congress ??= Math.max(...list.map((i) => i.congress));
    const mine = list.filter((i) => i.congress === congress);
    issues.push(...mine);
    url = mine.length ? page.pagination?.next ?? null : null; // stop once a page has nothing from this Congress
  }
  const missing = [...new Set(issues.map((i) => i.issueDate.slice(0, 10)))].filter((d) => !cached.has(d));
  let added = 0;
  await pool(missing, 4, async (date) => {
    try {
      const raw = await fetchDigestRaw(date);
      if (raw) {
        await fs.writeFile(path.join(RAW_DIR, `${date}.json`), JSON.stringify(raw));
        cached.add(date);
        added++;
      }
    } catch (e) {
      console.warn(`  digest ${date}: ${e.message}`); // retried next run
    }
  });

  // Rebuild every day from the raw text (cheap, and picks up parser improvements).
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  const index = [];
  for (const date of [...cached].sort().reverse()) {
    const d = buildDigest(date, JSON.parse(await fs.readFile(path.join(RAW_DIR, `${date}.json`), 'utf8')));
    if (!d.senate.length && !d.house.length) continue;
    await fs.writeFile(path.join(dir, `${date}.json`), JSON.stringify(d));
    index.push(date);
  }
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  console.log(`  digests: ${added} downloaded, ${index.length} days available`);
  // Tell the workflow whether there is anything new worth saving for later runs.
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `digests_added=${added}
`);
}

// ---------- main ----------

async function main() {
  await fs.mkdir(OUT, { recursive: true });

  // Bill titles for the House topic list (from the bills job, if it has run).
  const titles = new Map();
  try {
    const rows = JSON.parse(await fs.readFile(path.resolve('public/data/bills-index.json'), 'utf8'));
    for (const r of rows) titles.set(r[0], r[1]);
  } catch {
    /* titles are optional */
  }

  const [house, senateHtml] = await Promise.all([
    houseFloor().catch((e) => (console.warn('  house:', e.message), null)),
    text('https://www.senate.gov/legislative/floor_activity_pail.htm').catch((e) => (console.warn('  senate:', e.message), '')),
  ]);
  const live = {
    generatedAt: new Date().toISOString(),
    house: house ? { ...house, topics: houseTopics(house, titles) } : null,
    senate: senateHtml ? parseSenateStatus(senateHtml) : null,
  };
  await fs.writeFile(path.join(OUT, 'live.json'), JSON.stringify(live));
  console.log(`  house: ${house ? `${house.date}, ${house.actions.length} actions` : 'unavailable'}; senate: ${live.senate?.schedule || 'unavailable'}`);

  if (KEY) await updateDigests().catch((e) => console.warn('  digests:', e.message));
  else console.warn('  CONGRESS_API_KEY not set: skipping Daily Digests');
}

if (process.argv[1]?.endsWith('fetch-floor.mjs')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
