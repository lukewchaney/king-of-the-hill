// AI summaries for the bill backlog, written on this PC by the local model (Ollama, qwen3:14b),
// double-checked, and posted through the repo. Runbook: docs/LOCAL_SUMMARIES.md.
//
//   node scripts/local-summaries.mjs                 full run: every bill without a summary, until done or stopped
//   node scripts/local-summaries.mjs --hours=8       stop after 8 hours
//   node scripts/local-summaries.mjs --limit=200     stop after 200 bills
//   node scripts/local-summaries.mjs --test=<dir>    the fixed 20-bill test (10 with CRS summaries to compare); writes to <dir>, posts nothing
//   node scripts/local-summaries.mjs --no-push       write + commit, don't push
// Stop any time: create the file .local-summaries.STOP in the repo (or Ctrl+C); the next run carries on where it stopped.
//
// Each bill: fetch the text (congress.gov) -> write the summary -> CHECK it (numbers must appear in the bill text,
// no bill-status or filler sentences, then the model re-reads the bill and lists any sentence the text doesn't support)
// -> one rewrite if a check fails -> passed: data/local-ai-bills/<id>.json (posted); failed twice: left for the Gemini
// job and listed in data/local-ai-bills-flagged.json. Every POST_EVERY bills: git commit + push; the next GitHub run
// copies them onto the site (scripts/merge-local-summaries.mjs).
// GPU rule: never runs while ComfyUI is running (checked before every bill; waits and frees the GPU).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const arg = (name, def) => {
  const a = process.argv.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a === undefined ? def : a.includes('=') ? a.slice(a.indexOf('=') + 1) : true;
};
const TEST_DIR = arg('test', null);
const LIMIT = Number(arg('limit', Infinity));
const HOURS = Number(arg('hours', Infinity));
const PUSH = !arg('no-push', false) && !TEST_DIR;

const MODEL = process.env.LOCAL_MODEL ?? 'qwen3:14b';
const MODEL_LABEL = `${MODEL}, run locally`; // the bill page shows "Written by AI (Qwen3 14B, run locally)"
const OLLAMA = 'http://127.0.0.1:11434';
const NUM_CTX = 32768; // fits ~90,000 characters of bill text + instructions on the 16 GB card
const MAX_CHARS = 90_000;
const POST_EVERY = 300;
const OUT_DIR = path.resolve('data/local-ai-bills');
const FLAGGED = path.resolve('data/local-ai-bills-flagged.json');
const STOP_FILE = path.resolve('.local-summaries.STOP');
const LOG = path.resolve('.cache/local-summaries.log');
const SITE_INDEX = 'https://lukewchaney.github.io/king-of-the-hill/data/bills-index.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; KingOfTheHill local summaries)' };

const env = Object.fromEntries(
  (await fs.readFile('.env.local', 'utf8').catch(() => ''))
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const KEY = process.env.CONGRESS_API_KEY ?? env.CONGRESS_API_KEY;
if (!KEY) throw new Error('CONGRESS_API_KEY missing (.env.local)');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = async (line) => {
  console.log(line);
  await fs.appendFile(LOG, `${new Date().toISOString()} ${line}\n`).catch(() => {});
};

// ---------- bill text ----------

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ')
    .trim();

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Backup source: GovInfo's link service redirects to the newest published text. null = not found there. */
async function govinfoText(congress, type, number) {
  const res = await fetch(`https://www.govinfo.gov/link/bills/${congress}/${type}/${number}?link-type=html`, {
    headers: UA, signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) return null;
  const full = decode(await res.text());
  if (full.length <= 200) return null;
  const version = (full.match(/\[[^\]]*? ((?:Introduced|Reported|Engrossed|Enrolled|Received|Referred|Placed|Public Print|Agreed)[^\]]*?) \([A-Z]+\)\]/) ?? [])[1] ?? '';
  const d = full.slice(0, 1500).match(new RegExp(`(${MONTHS.join('|')}) (\\d{1,2}), (\\d{4})`));
  const date = d ? `${d[3]}-${String(MONTHS.indexOf(d[1]) + 1).padStart(2, '0')}-${d[2].padStart(2, '0')}` : '';
  return { text: full.slice(0, MAX_CHARS), cut: full.length > MAX_CHARS, version, date };
}

/** null = no text published yet; throws when congress.gov is busy (try again later). */
async function billText(id) {
  const [congress, type, number] = id.split('-');
  // GovInfo first: congress.gov hung on about every second request for hours (2026-12-06), 30 s each.
  const g = await govinfoText(congress, type, number).catch(() => null);
  if (g) return g;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.congress.gov/v3/bill/${congress}/${type}/${number}/text?format=json&api_key=${KEY}`, {
      signal: AbortSignal.timeout(30_000),
    }).catch((e) => ({ ok: false, status: 599, e }));
    if (res.status === 404) return null;
    if (!res.ok) {
      // GovInfo had no text either, so this is most likely a bill with no text yet: don't spend minutes retrying.
      if (attempt >= 2 || res.status === 599) throw new Error(`congress.gov HTTP ${res.status}`);
      await sleep(attempt * 20_000); // includes the 5,000 requests/hour limit
      continue;
    }
    for (const v of (await res.json()).textVersions ?? []) {
      const f = (v.formats ?? []).find((x) => x.type === 'Formatted Text');
      if (!f) continue;
      const html = await (await fetch(f.url, { headers: UA, signal: AbortSignal.timeout(60_000) })).text();
      const full = decode(html);
      if (full.length > 200) return { text: full.slice(0, MAX_CHARS), cut: full.length > MAX_CHARS, version: v.type ?? '', date: (v.date ?? '').slice(0, 10) };
    }
    return null;
  }
}

// ---------- local model ----------

async function ask(prompt, schema, maxTokens = 1200) {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
      think: false,
      format: schema,
      options: { num_ctx: NUM_CTX, temperature: 0.2, num_predict: maxTokens },
      keep_alive: '15m',
    }),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(`Ollama: ${JSON.stringify(d).slice(0, 200)}`);
  return JSON.parse(d.message.content);
}

const freeGpu = () =>
  fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: 0 }) }).catch(() => {});

async function comfyRunning() {
  try {
    await fetch('http://127.0.0.1:8188/system_stats', { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

async function waitForGpu() {
  if (!(await comfyRunning())) return;
  await log('ComfyUI is running: freeing the GPU and waiting until it stops');
  await freeGpu();
  while (await comfyRunning()) {
    if (existsSync(STOP_FILE)) return;
    await sleep(60_000);
  }
  await log('ComfyUI stopped: carrying on');
}

// The bill text comes FIRST in every prompt, so the check re-uses the model's reading of it (much faster).
const head = (id, t) => `Bill ${id} (${t.version}${t.date ? `, ${t.date}` : ''}), full text${t.cut ? ' (first part only; the bill is longer)' : ''}:
"""
${t.text}
"""
`;

const RULES = `Rules:
- Describe only what the bill itself does: what it requires, allows, changes, funds or prohibits, and who it applies to.
- Use only the information in the bill text. Do not add facts, numbers, names or context that are not in it.
- Do not describe the bill's progress in Congress (introduced, passed, reported, referred to a committee, sponsors).
- Do not say what the bill does NOT do, and do not state its purpose or intent unless the text states it.
- Explain what each change means, not the editing steps: never describe punctuation, striking words, or renumbering
  paragraphs. Skip purely technical or conforming changes, unless that is all the bill does.
- Neutral, nonpartisan, plain English, for congressional staff. No opinions, predictions or advice.
- Mention dollar amounts, dates, deadlines and percentages exactly as the text gives them.
- 2-4 short paragraphs; a very short bill may need only one.${'' /* keeps the same shape as the Gemini job's rules */}`;

const SUMMARY_SCHEMA = { type: 'object', properties: { paragraphs: { type: 'array', items: { type: 'string' } } }, required: ['paragraphs'] };
const CHECK_SCHEMA = { type: 'object', properties: { unsupported: { type: 'array', items: { type: 'string' } } }, required: ['unsupported'] };

async function writeSummary(id, t, fix = null) {
  const extra = fix ? `\nA previous summary had these problems; avoid them:\n${fix.map((p) => `- ${p}`).join('\n')}\n` : '';
  const out = await ask(
    `${head(id, t)}
Summarize this bill for congressional staff, the way a Congressional Research Service summary would: what it does and its main provisions.
${extra}
Return JSON: {"paragraphs": [string]}
${RULES}`,
    SUMMARY_SCHEMA,
  );
  return (Array.isArray(out.paragraphs) ? out.paragraphs : []).map(clean).filter(Boolean);
}

/** The bill-text quote style ``like this'' -> "like this"; tidy spaces. */
function clean(p) {
  return typeof p === 'string' ? p.replace(/``\s*/g, '"').replace(/\s*''/g, '"').replace(/\s+/g, ' ').trim() : '';
}

// ---------- the double check ----------

const STATUS = /\b(was|were|has been|is being) (introduced|referred|reported|passed|placed|received|read)\b|\b(passed|reported to|referred to) the (House|Senate)\b|\bcommittee on [A-Z][\w ,]+ for (further )?consideration\b/i;
// "The bill does not alter..." (but not "if an individual does not provide ID", which is the bill's content)
const FILLER = /\b(the|this|these|that|it|its) (bill|act|legislation|amendments?|measure|provisions?|changes?|designation)?\s*(does|do) not (alter|change|affect|modify|create|establish|provide|impose|apply)\b/i;
const INTENT = /\b(is|are) (intended|designed|meant) to\b|\b(aims?|seeks?) to\b/i;
const MECHANICS = /\b(semicolons?|punctuation|(removing|replacing|adding|inserting|striking) (a|the) period\b|redesignat\w* (the )?(second |first )?(paragraph|subparagraph|subsection|section|clause)s?|striking ["']|inserting ["'])/i;

/** Every number in the summary must appear in the bill text ("$200 million" may be written 200,000,000 there). */
function numberProblems(paragraphs, text) {
  const body = text.replace(/(\d),(?=\d{3})/g, '$1');
  const words = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
  const problems = [];
  for (const m of paragraphs.join(' ').matchAll(/\$?(\d[\d,]*(?:\.\d+)?)(\s*(thousand|million|billion|trillion))?/gi)) {
    const raw = m[1].replace(/,/g, '').replace(/\.$/, '');
    if (raw.length < 2 && !m[3]) continue; // single digits ("2 years", "section 3") are too common to check
    const forms = [raw];
    if (m[3]) forms.push(String(Math.round(parseFloat(raw) * words[m[3].toLowerCase()])));
    if (!forms.some((f) => body.includes(f))) problems.push(`the number "${m[0].trim()}" is not in the bill text`);
  }
  return problems;
}

async function check(id, t, paragraphs) {
  const problems = [];
  if (!paragraphs.length) return ['the summary was empty'];
  const all = paragraphs.join(' ');
  if (all.length < 120 && t.text.length > 3000) problems.push('the summary is too short for this bill');
  if (all.length > 3500) problems.push('the summary is too long; keep it to 2-4 short paragraphs');
  for (const p of paragraphs) for (const s of p.split(/(?<=[.!?])\s+/)) {
    if (STATUS.test(s)) problems.push(`describes the bill's progress in Congress: "${s}"`);
    if (FILLER.test(s)) problems.push(`says what the bill does not do: "${s}"`);
    if (INTENT.test(s) && !/\bpurposes? of this (Act|section)\b/i.test(t.text)) problems.push(`states an intent the bill text doesn't state: "${s}"`);
    if (MECHANICS.test(s)) problems.push(`describes editing steps (punctuation, renumbering) instead of what the change means: "${s}"`);
  }
  problems.push(...numberProblems(paragraphs, t.text));
  if (problems.length) return problems;
  // The model re-reads the bill and checks every sentence of the summary against it.
  const out = await ask(
    `${head(id, t)}
Below is a summary of the bill above. Check every sentence of the summary against the bill text.
List each summary sentence that states something the bill text does not say or that gets a detail wrong
(a wrong amount, date, agency, deadline or group of people, or a claim with no basis in the text).
Sentences that leave things out are fine. If every sentence is supported, return an empty list.

Summary:
${paragraphs.map((p, i) => `[${i + 1}] ${p}`).join('\n')}

Return JSON: {"unsupported": [the exact unsupported sentences]}`,
    CHECK_SCHEMA,
    600,
  );
  return (out.unsupported ?? []).filter((s) => typeof s === 'string' && s.trim()).map((s) => `not supported by the bill text: "${s.trim()}"`);
}

/** Write, check, one rewrite if needed. -> { paragraphs, problems, rewrites } */
async function summarizeChecked(id, t) {
  let paragraphs = await writeSummary(id, t);
  let problems = await check(id, t, paragraphs);
  if (!problems.length) return { paragraphs, problems, rewrites: 0 };
  paragraphs = await writeSummary(id, t, problems);
  const second = await check(id, t, paragraphs);
  return { paragraphs, problems: second, firstProblems: problems, rewrites: 1 };
}

// ---------- posting ----------

function git(...a) {
  return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

async function post(count) {
  git('add', 'data/local-ai-bills', 'data/local-ai-bills-flagged.json');
  if (!git('diff', '--cached', '--name-only')) return;
  git('commit', '-m', `Local AI bill summaries: ${count} more (${MODEL}, double-checked)`, '--', 'data/local-ai-bills', 'data/local-ai-bills-flagged.json');
  if (!PUSH) return log(`committed ${count} (not pushed: --no-push)`);
  try {
    git('push', '-q');
  } catch {
    git('pull', '--rebase', '--autostash', '-q');
    git('push', '-q');
  }
  await log(`posted ${count} summaries (pushed; on the site after the next GitHub run)`);
}

// ---------- which bills ----------

async function backlog() {
  const rows = await (await fetch(SITE_INDEX, { cache: 'no-store' })).json(); // the live site: includes Gemini's newest
  const done = new Set((await fs.readdir(OUT_DIR).catch(() => [])).map((f) => f.replace(/\.json$/, '')));
  return rows
    .filter((r) => !(r[5] & 7) && !done.has(r[0]))
    .sort((a, b) => String(b[3]).localeCompare(String(a[3])))
    .map((r) => ({ id: r[0], title: r[1] }));
}

async function testBills() {
  const rows = JSON.parse(await fs.readFile('public/data/bills-index.json', 'utf8'));
  const isBill = (id) => /-(hr|s)-\d+$/.test(id);
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const shuffle = (a) => a.map((x) => [rand(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  const withCrs = [];
  for (const r of shuffle(rows.filter((r) => r[5] & 1 && isBill(r[0])))) {
    const s = JSON.parse(await fs.readFile(`public/data/summaries/${r[0]}.json`, 'utf8').catch(() => 'null'));
    if (s && /Introduced/i.test(s.stage ?? '')) withCrs.push({ id: r[0], title: r[1], crs: s.paragraphs });
    if (withCrs.length === 10) break;
  }
  const back = rows.filter((r) => !(r[5] & 7)).sort((a, b) => String(b[3]).localeCompare(String(a[3]))).slice(40, 400);
  return [...withCrs, ...shuffle(back).map((r) => ({ id: r[0], title: r[1] }))];
}

// ---------- main ----------

async function main() {
  await fs.mkdir(path.dirname(LOG), { recursive: true });
  const outDir = TEST_DIR ? path.resolve(TEST_DIR) : OUT_DIR;
  await fs.mkdir(outDir, { recursive: true });
  const flagged = TEST_DIR ? {} : JSON.parse(await fs.readFile(FLAGGED, 'utf8').catch(() => '{}'));
  const list = TEST_DIR ? await testBills() : (await backlog()).filter((b) => !flagged[b.id]);
  const limit = TEST_DIR ? 20 : LIMIT;
  const deadline = Date.now() + HOURS * 3_600_000;
  await log(`start: ${list.length} bills to do with ${MODEL}${Number.isFinite(limit) ? `, limit ${limit}` : ''}${Number.isFinite(HOURS) ? `, ${HOURS} h` : ''}`);
  const t0 = Date.now();
  let made = 0, failed = 0, noText = 0, unposted = 0, rewritten = 0;
  const results = [];
  for (const b of list) {
    if (made + failed >= limit || Date.now() > deadline) break;
    if (existsSync(STOP_FILE)) {
      await log('stop file found: stopping');
      break;
    }
    await waitForGpu();
    if (existsSync(STOP_FILE)) break;
    const b0 = Date.now();
    let t;
    try {
      t = await billText(b.id);
    } catch (e) {
      await log(`${b.id}: ${e.message}; skipped for now`);
      continue;
    }
    if (!t) {
      noText++;
      continue; // no text published yet: the Gemini job retries these
    }
    let r;
    try {
      r = await summarizeChecked(b.id, t);
    } catch (e) {
      await log(`${b.id}: model error ${e.message}; skipped for now`);
      await sleep(10_000);
      continue;
    }
    const sec = (Date.now() - b0) / 1000;
    if (r.rewrites) rewritten++;
    if (r.problems.length) {
      failed++;
      flagged[b.id] = { date: new Date().toISOString(), problems: r.problems, summary: r.paragraphs };
      await log(`${b.id}: FAILED the check twice (${r.problems[0].slice(0, 120)}) -> left for Gemini`);
    } else {
      made++;
      unposted++;
      const rec = { id: b.id, paragraphs: r.paragraphs, version: t.version, versionDate: t.date, model: MODEL_LABEL, generated: new Date().toISOString(), checked: true, ...(t.cut ? { partial: true } : {}) };
      await fs.writeFile(path.join(outDir, `${b.id}.json`), JSON.stringify(rec));
    }
    if (TEST_DIR) results.push({ ...b, sec: +sec.toFixed(1), chars: t.text.length, cut: t.cut, ...r });
    if ((made + failed) % 25 === 0 || TEST_DIR) {
      const per = (Date.now() - t0) / 1000 / (made + failed);
      await log(`${made + failed} done (${made} posted, ${failed} failed check, ${rewritten} rewritten once, ${noText} no text yet); ${per.toFixed(1)} s/bill; last ${b.id} ${sec.toFixed(1)} s`);
    }
    if (!TEST_DIR) await fs.writeFile(FLAGGED, JSON.stringify(flagged, null, 1));
    if (!TEST_DIR && unposted >= POST_EVERY) {
      await post(unposted);
      unposted = 0;
    }
  }
  if (TEST_DIR) await fs.writeFile(path.join(outDir, '_results.json'), JSON.stringify(results, null, 1));
  else if (unposted || failed) await post(unposted);
  await log(`end: ${made} posted, ${failed} failed the check, ${rewritten} needed a rewrite, ${noText} had no text yet, ${((Date.now() - t0) / 3_600_000).toFixed(2)} h`);
  await freeGpu();
}

main().catch(async (e) => {
  await log(`stopped by an error: ${e.stack ?? e}`);
  await freeGpu();
  process.exit(1);
});
