// Gemini checks the local AI summaries that the local double check held back (data/local-ai-bills-flagged.json).
// For each held-back bill it reads the bill text, the local draft and the problems the local check found, and
// returns a corrected summary that only states what the bill text says (or rejects the bill). Accepted
// summaries go to data/gemini-checked-bills/<id>.json; merge-local-summaries.mjs publishes them on the next run.
// Stops when Gemini's free daily limit is reached (user 2026-12-19: "until the limit is reached").
//
//   env -u GEMINI_API_KEY node --env-file=.env.local scripts/gemini-check-held.mjs [--limit=N]
import fs from 'node:fs/promises';
import path from 'node:path';
import { askJson, pickModel, geminiAvailable, STYLE_RULES } from './gemini.mjs';

const FLAGGED = path.resolve('data/local-ai-bills-flagged.json');
const LOCAL_DIR = path.resolve('data/local-ai-bills');
const OUT_DIR = path.resolve('data/gemini-checked-bills');
const LIVE_INDEX = 'https://lukewchaney.github.io/king-of-the-hill/data/bills-index.json';
const MAX_CHARS = 90_000;
const UA = { 'User-Agent': 'king-of-the-hill-data-job' };
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) : Infinity;
const STOP = path.resolve('.gemini-check.STOP');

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

/** Newest published bill text from GovInfo; null if there is none. */
async function billText(id) {
  const [congress, type, number] = id.split('-');
  const res = await fetch(`https://www.govinfo.gov/link/bills/${congress}/${type}/${number}?link-type=html`, {
    headers: UA,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) return null;
  const full = decode(await res.text());
  if (full.length <= 200) return null;
  const version = (full.match(/\[[^\]]*? ((?:Introduced|Reported|Engrossed|Enrolled|Received|Referred|Placed|Public Print|Agreed)[^\]]*?) \([A-Z]+\)\]/) ?? [])[1] ?? '';
  return { text: full.slice(0, MAX_CHARS), cut: full.length > MAX_CHARS, version };
}

/** Every number in the summary must appear in the bill text (same rule as the local check). */
function missingNumbers(paragraphs, text) {
  const digits = text.replace(/,/g, '');
  const out = [];
  for (const m of paragraphs.join(' ').matchAll(/\d[\d,]*(\.\d+)?/g)) {
    const n = m[0].replace(/,/g, '').replace(/\.$/, '');
    if (n.length < 2) continue; // single digits ("2 years", section numbers) are too noisy to check
    if (!digits.includes(n)) out.push(m[0]);
  }
  return out;
}

async function main() {
  if (!geminiAvailable()) throw new Error('GEMINI_API_KEY not set (use .env.local)');
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.rm(STOP, { force: true });
  const flagged = JSON.parse(await fs.readFile(FLAGGED, 'utf8'));
  const local = new Set((await fs.readdir(LOCAL_DIR)).map((f) => f.replace(/\.json$/, '')));
  const done = new Set((await fs.readdir(OUT_DIR)).map((f) => f.replace(/\.json$/, '')));
  const rejectedFile = path.join(OUT_DIR, '_rejected.json');
  const rejected = JSON.parse(await fs.readFile(rejectedFile, 'utf8').catch(() => '{}'));
  // Only bills the live site still shows without any summary, newest action first.
  const rows = await (await fetch(LIVE_INDEX)).json();
  const noSummary = new Map(rows.filter((r) => !(r[5] & 7)).map((r) => [r[0], r[3]]));
  const list = Object.keys(flagged)
    .filter((id) => noSummary.has(id) && !local.has(id) && !done.has(id) && !rejected[id])
    .sort((a, b) => String(noSummary.get(b)).localeCompare(String(noSummary.get(a))));
  console.log(`held-back bills to check: ${list.length}`);

  let accepted = 0, rejectedNow = 0, noText = 0, n = 0;
  const t0 = Date.now();
  for (const id of list) {
    if (n >= LIMIT) break;
    if (await fs.stat(STOP).catch(() => null)) { console.log('stop file found'); break; }
    n++;
    try {
      const t = await billText(id);
      if (!t) { noText++; continue; }
      const f = flagged[id];
      const out = await askJson(
        `You are checking a draft summary of a bill for congressional staff. A first check found problems in it.

Bill ${id} (${t.version || 'text'}${t.cut ? ', first part only' : ''}):
${t.text}

Draft summary:
${(f.summary ?? []).map((p, i) => `[${i + 1}] ${p}`).join('\n')}

Problems the first check found:
${(f.problems ?? []).map((p) => `- ${p}`).join('\n') || '- (none listed)'}

Check every sentence of the draft against the bill text. Write the corrected summary, the way a Congressional
Research Service summary would: what the bill does and its main provisions, 2-4 short paragraphs. Keep what is
correct; fix or remove anything the bill text does not say. No statements of intent or purpose the text does not
state, no "the bill does not ..." sentences, no descriptions of editing steps (punctuation, renumbering, striking
words) — say what the change does instead. Copy every amount, date and number exactly as the bill text has it.
If the bill text is too thin or unclear to summarize reliably, set "ok" to false.

Return JSON: {"ok": boolean, "paragraphs": [string]}
${STYLE_RULES}`,
        { maxTokens: 1400 },
      );
      const paragraphs = (Array.isArray(out.paragraphs) ? out.paragraphs : []).filter((p) => typeof p === 'string' && p.trim());
      const bad = missingNumbers(paragraphs, t.text);
      if (!out.ok || !paragraphs.length || bad.length) {
        rejected[id] = { date: new Date().toISOString(), reason: !out.ok ? 'Gemini: not reliable' : bad.length ? `numbers not in text: ${bad.join(', ')}` : 'empty' };
        rejectedNow++;
        continue;
      }
      await fs.writeFile(
        path.join(OUT_DIR, `${id}.json`),
        JSON.stringify({
          id,
          paragraphs,
          version: t.version,
          model: `${await pickModel()} (checked and corrected a qwen3:14b draft)`,
          generated: new Date().toISOString(),
          checked: true,
          ...(t.cut ? { partial: true } : {}),
        }),
      );
      accepted++;
    } catch (e) {
      if (e.daily) { console.log(`Gemini daily free limit reached: ${e.message}`); break; }
      console.warn(`  ${id}: ${e.message}`);
    }
    if (n % 25 === 0) {
      await fs.writeFile(rejectedFile, JSON.stringify(rejected, null, 1));
      console.log(`  ${n} checked: ${accepted} accepted, ${rejectedNow} rejected, ${noText} no text (${Math.round((Date.now() - t0) / 60000)} min)`);
    }
  }
  await fs.writeFile(rejectedFile, JSON.stringify(rejected, null, 1));
  console.log(`end: checked ${n}, accepted ${accepted}, rejected ${rejectedNow}, no text ${noText}, left ${list.length - n}, ${Math.round((Date.now() - t0) / 60000)} min`);
}

main().catch((e) => { console.error(e); process.exit(1); });
