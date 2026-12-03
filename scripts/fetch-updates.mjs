// Updates data job: reads outlets' headline feeds, sorts stories into topics, and
// pairs each topic with recently active bills. Writes public/data/updates.json.
// No keys needed. Bills come from the bills job's index (public/data/bills-index.json).
//
// Run locally:  node scripts/fetch-updates.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './committee-reports.mjs';
import { STYLE_RULES, askJson, geminiAvailable, pickModel } from './gemini.mjs';
import { FEEDS, TOPICS, billTopics, topicsFor } from './topics.mjs';

const OUT = path.resolve('public/data/updates.json');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; KingOfTheHill updates job)', Accept: 'application/rss+xml, application/xml, text/xml' };
const STORIES_PER_TOPIC = 8; // the app shows 5, the rest are spares
const MAX_PER_SOURCE = 2; // keep each topic's list varied
const MAX_AGE_DAYS = 7; // newest first, so busy topics only show the last day or two
const BILL_WINDOW_DAYS = 14;
const BILLS_PER_TOPIC = 5;

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#8217;|&rsquo;|&#8216;|&lsquo;/g, "'")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, '-')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/<[^>]+>/g, ' ') // descriptions often carry escaped HTML: strip it once unescaped
    .replace(/\s+/g, ' ')
    .trim();

const snippet = (s, n = 220) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n)) + '…' : s);

function isoDate(s) {
  const d = new Date(s);
  return s && !isNaN(d.getTime()) ? d.toISOString() : '';
}

/** Minimal RSS/Atom reader: title, link, date, description. */
export function parseFeed(xml) {
  const items = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)].map((m) => m[0]);
  return items
    .map((it) => {
      const get = (tag) => it.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1] ?? '';
      const link = get('link') || it.match(/<link\b[^>]*href="([^"]+)"/)?.[1] || get('guid');
      const date = get('pubDate') || get('published') || get('updated') || get('dc:date');
      return {
        title: decode(get('title')),
        url: decode(link).trim(),
        published: isoDate(decode(date)),
        summary: snippet(decode(get('description') || get('summary') || get('content'))),
      };
    })
    .filter((s) => s.title && /^https?:\/\//.test(s.url) && s.published);
}

const normTitle = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'as', 'at', 'is', 'with', 'by', 'from', 'over', 'after', 'says', 'its']);
// Word stems (first 5 letters), with hyphenated names split: "Russia-Ukraine" -> russi, ukrai.
const keyWords = (t) =>
  new Set(
    normTitle(t.replace(/-/g, ' '))
      .split(' ')
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => w.slice(0, 5)),
  );

/** Two headlines about the same event (most of the shorter one's key words appear in the other). */
export function sameStory(a, b) {
  const x = keyWords(a);
  const y = keyWords(b);
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  if (small.size < 3) return false;
  let shared = 0;
  for (const w of small) if (big.has(w)) shared++;
  return shared / small.size >= 0.5;
}

async function main() {
  // 1. Stories from every feed.
  const now = Date.now();
  const stories = [];
  await pool(FEEDS, 8, async (feed) => {
    try {
      const res = await fetch(feed.url, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      for (const s of parseFeed(await res.text())) {
        if (now - Date.parse(s.published) > MAX_AGE_DAYS * 86_400_000) continue;
        stories.push({ ...s, source: feed.source, topics: topicsFor(s, feed.topics, feed.world) });
      }
    } catch (e) {
      console.warn(`  feed skipped (${e.message}): ${feed.url}`);
    }
  });

  // Same story from several feeds: keep the first, merge its topics.
  const byTitle = new Map();
  for (const s of stories.sort((a, b) => b.published.localeCompare(a.published))) {
    const k = normTitle(s.title);
    const prev = byTitle.get(k);
    if (prev) prev.topics = [...new Set([...prev.topics, ...s.topics])];
    else byTitle.set(k, s);
  }
  const unique = [...byTitle.values()];

  // 2. Recently active bills (from the bills job), matched to topics by title.
  let bills = [];
  try {
    const rows = JSON.parse(await fs.readFile(path.resolve('public/data/bills-index.json'), 'utf8'));
    const since = new Date(now - BILL_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
    bills = rows
      .filter((r) => r[3] >= since)
      .map(([id, title, , actionDate, action, flags]) => ({ id, title, actionDate, action, flags, topics: billTopics(title) }))
      .filter((b) => b.topics.length)
      .sort((a, b) => b.actionDate.localeCompare(a.actionDate) || b.flags - a.flags);
  } catch {
    console.warn('  no bill index yet: topics will have no bills');
  }

  // 3. Per topic: newest stories (varied sources) and bills.
  const topics = TOPICS.map((t) => {
    const perSource = new Map();
    const picked = [];
    for (const s of unique) {
      if (!s.topics.includes(t.key)) continue;
      if (picked.some((p) => sameStory(p.title, s.title))) continue;
      const n = perSource.get(s.source) ?? 0;
      if (n >= MAX_PER_SOURCE) continue;
      perSource.set(s.source, n + 1);
      picked.push({ title: s.title, url: s.url, source: s.source, published: s.published, summary: s.summary });
      if (picked.length >= STORIES_PER_TOPIC) break;
    }
    const relatedBills = bills
      .filter((b) => b.topics.includes(t.key))
      .slice(0, BILLS_PER_TOPIC)
      .map(({ id, title, actionDate, action, flags }) => ({ id, title, actionDate, action, flags }));
    return { key: t.key, label: t.label, group: t.group, stories: picked, bills: relatedBills };
  });

  // 4. AI summaries: an overview per topic, a sentence per story, and bills that have none.
  // The edition is saved first without AI text and again after each AI stage, so a slow or
  // stuck AI service can never leave the site on the previous edition (2026-12-03).
  const edition = editionArg() ?? editionFor(new Date());
  let model = '';
  const save = () => fs.writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), edition, model, topics }));
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await save();
  if (geminiAvailable()) {
    model = await pickModel().catch(() => '');
    await summarizeTopics(topics);
    await save();
    await summarizeBills(topics);
    await save();
  } else {
    console.warn('  GEMINI_API_KEY not set: no AI summaries this time');
  }
  const thin = topics.filter((t) => t.stories.length < 5).map((t) => `${t.key}(${t.stories.length})`);
  console.log(`  updates: ${unique.length} stories from ${FEEDS.length} feeds; topics with fewer than 5: ${thin.join(', ') || 'none'}`);
}

// ---------- editions ----------

/** morning (9 a.m.), afternoon (12 p.m.) or evening (6 p.m.) by the time in Washington. */
export function editionFor(d) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(d));
  return hour < 11 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

function editionArg() {
  const a = process.argv.find((x) => x.startsWith('--edition='));
  return a ? a.split('=')[1] : null;
}

// ---------- AI: topics ----------

async function summarizeTopics(topics) {
  let done = 0;
  for (const t of topics) {
    if (!t.stories.length) continue;
    if (outOfTime()) {
      console.warn('  AI time budget used up: remaining topics keep their headlines only');
      break;
    }
    const list = t.stories
      .map((s, i) => `${i + 1}. [${s.source}] ${s.title}${s.summary ? ` | ${s.summary}` : ''}`)
      .join('\n');
    const prompt = `You write the "${t.label}" section of a daily news briefing for congressional staff.
Below are today's stories for this topic: outlet, headline and the outlet's short description.

${list}

Return JSON: {"overview": string, "stories": [{"n": number, "summary": string}]}
- overview: 2-3 sentences on the main developments across these stories.
- stories: one entry per story (n = its number), each summary ONE sentence (max 30 words) saying what happened.
${STYLE_RULES}`;
    try {
      const out = await askJson(prompt, { maxTokens: 1500 });
      if (typeof out.overview === 'string') t.overview = out.overview.trim();
      for (const x of Array.isArray(out.stories) ? out.stories : []) {
        const s = t.stories[Number(x.n) - 1];
        if (s && typeof x.summary === 'string' && x.summary.trim()) s.ai = x.summary.trim();
      }
      done++;
    } catch (e) {
      console.warn(`  AI skipped for ${t.key}: ${e.message}`);
    }
  }
  console.log(`  AI topic summaries: ${done}`);
}

// ---------- AI: bills without a CRS or official summary ----------

// AI work stops after this many minutes (the workflow step is killed at 25), so the edition is always published.
const AI_BUDGET_MS = Number(process.env.AI_BUDGET_MIN ?? 15) * 60_000;
const STARTED = Date.now();
const outOfTime = () => Date.now() - STARTED > AI_BUDGET_MS;

const AI_DIR = path.resolve('public/data/ai');
const AI_CACHE = path.resolve('.cache/ai-bills');
const MAX_NEW_BILL_SUMMARIES = Number(process.env.MAX_NEW_BILL_SUMMARIES ?? 30);

async function billText(id) {
  const key = process.env.CONGRESS_API_KEY;
  if (!key) return null;
  const [congress, type, number] = id.split('-');
  const res = await fetch(`https://api.congress.gov/v3/bill/${congress}/${type}/${number}/text?format=json&api_key=${key}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) return null;
  const versions = (await res.json()).textVersions ?? [];
  for (const v of versions) {
    const f = (v.formats ?? []).find((x) => x.type === 'Formatted Text');
    if (!f) continue;
    const html = await (await fetch(f.url, { headers: UA, signal: AbortSignal.timeout(30_000) })).text();
    const text = decode(html).slice(0, 30000);
    if (text.length > 200) return { text, version: v.type ?? '', date: (v.date ?? '').slice(0, 10) };
  }
  return null;
}

async function summarizeBills(topics) {
  await fs.mkdir(AI_CACHE, { recursive: true });
  const have = new Set((await fs.readdir(AI_CACHE)).map((f) => f.replace(/\.json$/, '')));
  const wanted = [];
  for (const t of topics) for (const b of t.bills) if (!(b.flags & 3) && !have.has(b.id) && !wanted.includes(b.id)) wanted.push(b.id);
  let made = 0;
  for (const id of wanted.slice(0, MAX_NEW_BILL_SUMMARIES)) {
    if (outOfTime()) {
      console.warn('  AI time budget used up: the remaining bills wait for the next edition');
      break;
    }
    try {
      const text = await billText(id);
      if (!text) continue; // no text published yet: try again next edition
      const out = await askJson(
        `Summarize this bill for congressional staff, the way a Congressional Research Service summary would:
what it does and its main provisions, in 2-4 short paragraphs.

Bill ${id} (${text.version}${text.date ? `, ${text.date}` : ''}):
${text.text}

Return JSON: {"paragraphs": [string]}
${STYLE_RULES}`,
        { maxTokens: 1200 },
      );
      const paragraphs = (Array.isArray(out.paragraphs) ? out.paragraphs : []).filter((p) => typeof p === 'string' && p.trim());
      if (!paragraphs.length) continue;
      await fs.writeFile(
        path.join(AI_CACHE, `${id}.json`),
        JSON.stringify({ id, paragraphs, version: text.version, versionDate: text.date, model: await pickModel(), generated: new Date().toISOString() }),
      );
      have.add(id);
      made++;
    } catch (e) {
      console.warn(`  AI bill summary skipped for ${id}: ${e.message}`);
    }
  }
  console.log(`  AI bill summaries: ${made} new, ${have.size} total`);
  await publishBillSummaries(topics, have);
}

/** Copies cached AI bill summaries into the site and marks those bills (flag 4). */
export async function publishBillSummaries(topics, have) {
  await fs.rm(AI_DIR, { recursive: true, force: true });
  await fs.mkdir(AI_DIR, { recursive: true });
  for (const id of have) await fs.copyFile(path.join(AI_CACHE, `${id}.json`), path.join(AI_DIR, `${id}.json`));
  for (const t of topics) for (const b of t.bills) if (have.has(b.id)) b.flags |= 4;
  const indexFile = path.resolve('public/data/bills-index.json');
  try {
    const rows = JSON.parse(await fs.readFile(indexFile, 'utf8'));
    for (const r of rows) if (have.has(r[0])) r[5] |= 4;
    await fs.writeFile(indexFile, JSON.stringify(rows));
  } catch {
    /* no bill index yet */
  }
}

if (process.argv[1]?.endsWith('fetch-updates.mjs')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
