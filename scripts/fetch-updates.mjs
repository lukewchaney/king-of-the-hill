// Updates data job: reads outlets' headline feeds, sorts stories into topics, and
// pairs each topic with recently active bills. Writes public/data/updates.json.
// No keys needed. Bills come from the bills job's index (public/data/bills-index.json).
//
// Run locally:  node scripts/fetch-updates.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './committee-reports.mjs';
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

  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), topics }));
  const thin = topics.filter((t) => t.stories.length < 5).map((t) => `${t.key}(${t.stories.length})`);
  console.log(`  updates: ${unique.length} stories from ${FEEDS.length} feeds; topics with fewer than 5: ${thin.join(', ') || 'none'}`);
}

if (process.argv[1]?.endsWith('fetch-updates.mjs')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
