// Jobs data job: writes public/data/jobs.json with
//   - Senate Employment Bulletin listings (every open job; party from the hiring office)
//   - USAJobs federal postings in the DC area for the roles Hill staffers look for
// Keys stay here (GitHub Actions secrets), never in the website. Senate listing pages are
// cached in .cache/senate-jobs.json so only new listings are downloaded.
//
// Run locally:  node --env-file=.env.local scripts/fetch-jobs.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './committee-reports.mjs';

const OUT = path.resolve('public/data/jobs.json');
const CACHE = path.resolve('.cache/senate-jobs.json');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; KingOfTheHill jobs job)' };

/** The roles the app filters on. A job can match several. */
export const ROLES = [
  { key: 'intern', re: /\bintern(ship)?s?\b/i },
  { key: 'staff-assistant', re: /\bstaff assistants?\b/i },
  { key: 'research-assistant', re: /\bresearch assistants?\b/i },
  { key: 'analyst', re: /\banalysts?\b/i },
  { key: 'legislative-correspondent', re: /\blegislative correspondents?\b/i },
  { key: 'legislative-assistant', re: /\blegislative (aides?|assistants?)\b/i },
  { key: 'professional-staff', re: /\bprofessional staff\b/i },
];

export const rolesOf = (title) => ROLES.filter((r) => r.re.test(title)).map((r) => r.key);

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, '-')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ')
    .trim();

const snippet = (s, n = 280) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n)) + '…' : s);
const day = (s) => (s ? String(s).slice(0, 10) : '');

// ---------- party of a hiring office ----------

/** "Gillibrand, Kirsten E." etc. -> map of "lastname" -> [{ first, party }] for current Senators. */
async function senatorParties(key) {
  const out = new Map();
  if (!key) return out;
  for (let url = `https://api.congress.gov/v3/member?currentMember=true&limit=250&format=json&api_key=${key}`; url; ) {
    const u = new URL(url);
    u.searchParams.set('api_key', key);
    u.searchParams.set('format', 'json');
    const res = await fetch(u);
    if (!res.ok) break;
    const data = await res.json();
    for (const m of data.members ?? []) {
      const items = m.terms?.item ?? [];
      if (!items.some((t) => /senate/i.test(t.chamber ?? '') && !t.endYear)) continue;
      const [last, first = ''] = (m.name ?? '').split(',').map((s) => s.trim());
      const party = /^R/i.test(m.partyName) ? 'R' : /^D/i.test(m.partyName) ? 'D' : 'I';
      const k = last.toLowerCase();
      out.set(k, [...(out.get(k) ?? []), { first: first.toLowerCase(), party }]);
    }
    url = data.pagination?.next ?? null;
  }
  return out;
}

/** Independents who caucus with Democrats count as D for the modes. */
const modeParty = (p) => (p === 'I' ? 'D' : p);

export function partyFromText(text) {
  const t = text.slice(0, 1500);
  const tag = t.match(/\((R|D|I)-[A-Z]{2}\)/);
  if (tag) return modeParty(tag[1]);
  if (/\bRepublican (Senator|office|staff|Member|leadership|Conference)/i.test(t)) return 'R';
  if (/\bDemocratic (Senator|office|staff|Member|leadership|Caucus)/i.test(t)) return 'D';
  return '';
}

export function partyOfEmployer(employer, description, senators, majority) {
  const e = employer.trim();
  const sen = e.match(/^Senator(?:-elect)?\s+(.+)$/i);
  if (sen) {
    const words = sen[1].replace(/,?\s+(Jr|Sr|II|III|IV)\.?$/i, '').split(/\s+/);
    const last = words[words.length - 1].toLowerCase();
    const first = words[0].toLowerCase();
    const matches = senators.get(last) ?? [];
    const hit = matches.length === 1 ? matches[0] : matches.find((m) => m.first.startsWith(first[0]));
    if (hit) return modeParty(hit.party);
  }
  if (/-\s*Majority\b/i.test(e)) return majority;
  if (/-\s*Minority\b/i.test(e)) return majority === 'R' ? 'D' : 'R';
  return partyFromText(description);
}

// ---------- Senate Employment Bulletin ----------

async function senateJobs(senators, majority) {
  let cache = {};
  try {
    cache = JSON.parse(await fs.readFile(CACHE, 'utf8'));
  } catch {
    /* first run */
  }
  const sitemap = await (await fetch('https://careers.employment.senate.gov/sitemap_active_jobs.xml', { headers: UA })).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u.includes('/job/'));
  const fresh = urls.filter((u) => !cache[u]);
  let added = 0;
  await pool(fresh, 4, async (url) => {
    try {
      const html = await (await fetch(url, { headers: UA })).text();
      const ld = html.match(/application\/ld\+json">([\s\S]*?)<\/script>/);
      if (!ld) return;
      const j = JSON.parse(ld[1]);
      const addr = j.jobLocation?.address ?? {};
      cache[url] = {
        title: decode(j.title ?? ''),
        employer: decode(j.hiringOrganization?.name ?? ''),
        description: snippet(decode(j.description ?? ''), 1500),
        type: j.employmentType ?? '',
        posted: day(j.datePosted),
        closes: day(j.validThrough),
        location: [addr.addressLocality, addr.addressRegion].filter(Boolean).join(', '),
      };
      added++;
    } catch (e) {
      console.warn(`  senate job skipped (${e.message}): ${url}`);
    }
  });
  // Forget listings that are no longer active.
  const active = new Set(urls);
  for (const u of Object.keys(cache)) if (!active.has(u)) delete cache[u];
  await fs.mkdir(path.dirname(CACHE), { recursive: true });
  await fs.writeFile(CACHE, JSON.stringify(cache));

  const jobs = Object.entries(cache).map(([url, c]) => {
    const remote = /remote/i.test(c.location);
    return {
      id: `senate-${url.match(/-(\d+)$/)?.[1] ?? url}`,
      source: 'senate',
      title: c.title,
      org: c.employer === 'Confidential' ? 'Confidential Senate office' : c.employer,
      location: c.location,
      remote,
      dc: /District of Columbia|Washington/i.test(c.location),
      posted: c.posted,
      closes: c.closes,
      url,
      summary: snippet(c.description),
      party: partyOfEmployer(c.employer, c.description, senators, majority),
      roles: rolesOf(`${c.title} ${c.type === 'INTERN' ? 'intern' : ''}`),
      salary: '',
    };
  });
  return { jobs, added };
}

// ---------- USAJobs ----------

const USAJOBS_QUERIES = [
  'intern',
  'staff assistant',
  'research assistant',
  'analyst',
  'legislative',
  'professional staff',
];

function money(r) {
  if (!r?.MinimumRange) return '';
  const f = (n) => `$${Math.round(Number(n)).toLocaleString('en-US')}`;
  const per = r.RateIntervalCode === 'PA' ? '/yr' : r.RateIntervalCode === 'PH' ? '/hr' : '';
  return r.MaximumRange && r.MaximumRange !== r.MinimumRange ? `${f(r.MinimumRange)}-${f(r.MaximumRange)}${per}` : `${f(r.MinimumRange)}${per}`;
}

async function usaJobs() {
  const key = process.env.USAJOBS_API_KEY;
  const email = process.env.USAJOBS_EMAIL;
  if (!key || !email) {
    console.warn('  USAJOBS_API_KEY / USAJOBS_EMAIL not set: skipping federal jobs');
    return [];
  }
  const seen = new Map();
  for (const q of USAJOBS_QUERIES) {
    const u = new URL('https://data.usajobs.gov/api/search');
    u.searchParams.set('Keyword', q);
    u.searchParams.set('LocationName', 'Washington, District of Columbia');
    u.searchParams.set('Radius', '30');
    u.searchParams.set('DatePosted', '30');
    u.searchParams.set('ResultsPerPage', '500');
    const res = await fetch(u, { headers: { Host: 'data.usajobs.gov', 'User-Agent': email, 'Authorization-Key': key } });
    if (!res.ok) {
      console.warn(`  usajobs "${q}": HTTP ${res.status}`);
      continue;
    }
    const items = (await res.json()).SearchResult?.SearchResultItems ?? [];
    for (const it of items) {
      const m = it.MatchedObjectDescriptor;
      const roles = rolesOf(m.PositionTitle ?? '');
      if (!roles.length || seen.has(it.MatchedObjectId)) continue; // keyword hits in the description only: skip
      const where = m.PositionLocationDisplay ?? '';
      seen.set(it.MatchedObjectId, {
        id: `usajobs-${it.MatchedObjectId}`,
        source: 'usajobs',
        title: m.PositionTitle,
        org: [m.OrganizationName, m.DepartmentName].filter((x, i, a) => x && a.indexOf(x) === i).join(', '),
        location: where,
        remote: /anywhere|remote|negotiable/i.test(where),
        dc: /Washington|District of Columbia|Arlington|Alexandria|Bethesda|Silver Spring|Fairfax|Suitland/i.test(where),
        posted: day(m.PublicationStartDate),
        closes: day(m.ApplicationCloseDate),
        url: m.PositionURI,
        summary: snippet(decode(m.UserArea?.Details?.JobSummary ?? '')),
        party: '',
        roles,
        salary: money(m.PositionRemuneration?.[0]),
      });
    }
  }
  return [...seen.values()];
}

// ---------- main ----------

async function main() {
  const senators = await senatorParties(process.env.CONGRESS_API_KEY).catch(() => new Map());
  let r = 0;
  let d = 0;
  for (const list of senators.values()) for (const s of list) modeParty(s.party) === 'R' ? r++ : d++;
  const majority = r >= d ? 'R' : 'D';

  const [senate, federal] = await Promise.all([
    senateJobs(senators, majority).catch((e) => (console.warn('  senate:', e.message), { jobs: [], added: 0 })),
    usaJobs().catch((e) => (console.warn('  usajobs:', e.message), [])),
  ]);
  const jobs = [...senate.jobs, ...federal].sort((a, b) => b.posted.localeCompare(a.posted));
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), jobs }));
  console.log(`  jobs: ${senate.jobs.length} Senate (${senate.added} new), ${federal.length} federal`);
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `jobs_added=${senate.added}\n`);
}

if (process.argv[1]?.endsWith('fetch-jobs.mjs')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
