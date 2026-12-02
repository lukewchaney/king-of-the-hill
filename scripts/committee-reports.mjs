// Committee reports: pulls the "Purpose and Summary" section (the committee's own
// topline on what a bill does) out of House and Senate committee reports.
// Reports rarely change, so results are cached between daily runs (.cache/).

import fs from 'node:fs/promises';
import path from 'node:path';

const CACHE_FILE = path.resolve('.cache/committee-reports.json');

// Headings that hold a committee's summary of the bill, best first.
const SUMMARY_HEADINGS = [
  /^purpose and summary$/i,
  /^summary and purpose$/i,
  /^purpose and (general )?summary of (the )?(bill|legislation|measure)$/i,
  /^summary of (the )?(bill|legislation|measure)$/i,
  /^purpose of (the )?(bill|legislation|measure)$/i,
  /^bill summary$/i,
  /^summary$/i,
  /^purpose$/i,
];

const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

/** Heading text of a line if it looks like a centred section heading, else null. */
function headingOf(line, prev, next) {
  if (prev.trim() !== '' || (next !== undefined && next.trim() !== '')) return null; // headings stand alone
  const m = line.match(/^ {6,}(.{3,90}?)\s*$/);
  if (!m) return null;
  let t = m[1].trim();
  if (/[.,;:]$/.test(t) && !/^[IVX]+\.$/.test(t)) return null;
  if (!/^[A-Z(]/.test(t)) return null;
  t = t.replace(/^(?:[IVX]+|\d+|[A-Z])\.\s+/, ''); // "I. Purpose" -> "Purpose"
  return t;
}

/**
 * Finds the committee's summary section in a report's plain text and returns it
 * as paragraphs (footnotes removed), or null if there isn't one.
 */
export function extractPurposeAndSummary(rawHtml) {
  const pre = rawHtml.match(/<pre>([\s\S]*?)<\/pre>/i);
  const text = decode((pre ? pre[1] : rawHtml).replace(/<[^>]+>/g, ''));
  const lines = text.split(/\r?\n/);

  const headings = [];
  for (let i = 1; i < lines.length; i++) {
    const h = headingOf(lines[i], lines[i - 1], lines[i + 1]);
    if (h) headings.push({ i, h });
  }
  let start = null;
  for (const re of SUMMARY_HEADINGS) {
    start = headings.find((x) => re.test(x.h.replace(/\s+/g, ' ')));
    if (start) break;
  }
  if (!start) return null;
  const end = headings.find((x) => x.i > start.i)?.i ?? Math.min(lines.length, start.i + 120);

  // Drop footnote blocks (between ---- rules) and footnote markers like \1\.
  const body = [];
  let inFootnote = false;
  for (const line of lines.slice(start.i + 1, end)) {
    if (/^-{20,}\s*$/.test(line)) {
      inFootnote = !inFootnote;
      continue;
    }
    if (!inFootnote) body.push(line.replace(/\\\d+\\/g, ''));
  }

  // Paragraphs start with an indented line; wrapped lines continue them.
  const paragraphs = [];
  for (const line of body) {
    if (!line.trim()) continue;
    if (/^ {2,}\S/.test(line) || !paragraphs.length) paragraphs.push(line.trim());
    else paragraphs[paragraphs.length - 1] += ' ' + line.trim();
  }
  const clean = paragraphs.map((p) => p.replace(/\s+/g, ' ').replace(/``|''/g, '"')).filter((p) => p.length > 1);
  if (!clean.length || clean.join(' ').length < 40) return null;

  // Keep it a topline: at most ~2,500 characters, cut at a paragraph boundary.
  const out = [];
  let total = 0;
  for (const p of clean) {
    if (total && total + p.length > 2500) break;
    out.push(p);
    total += p.length;
  }
  return { heading: start.h, paragraphs: out };
}

export async function loadCache() {
  try {
    return JSON.parse(await fs.readFile(CACHE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

export async function saveCache(cache) {
  await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
  await fs.writeFile(CACHE_FILE, JSON.stringify(cache));
}

/** congress.gov page for a report, e.g. https://www.congress.gov/congressional-report/119th-congress/house-report/300/1 */
export function reportPageUrl(congress, type, number, part) {
  const kind = type.toLowerCase() === 'srpt' ? 'senate-report' : 'house-report';
  const ord = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  return `https://www.congress.gov/congressional-report/${ord(congress)}-congress/${kind}/${number}/${part || 1}`;
}

/** Runs async jobs with limited parallelism. */
export async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}
