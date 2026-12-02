// Floor data published by scripts/fetch-floor.mjs.

export interface FloorAction {
  time: string; // "15:23" (Eastern)
  item: string; // "H.R. 185" or ""
  bill: string | null; // "119-hr-185"
  text: string;
  vote: number | null; // House roll call number
}

export interface FloorTopic {
  item: string;
  bill: string | null;
  title: string;
  last: string;
  time: string;
}

export interface FloorLive {
  generatedAt: string;
  house: {
    congress: number | null;
    date: string;
    finished: boolean;
    nextConvenes: { date: string; time: string } | null;
    actions: FloorAction[];
    topics: FloorTopic[];
  } | null;
  senate: { schedule: string; previous: string } | null;
}

export interface DigestSection {
  heading: string;
  minor: boolean;
  entries: { title: string; text: string }[];
}

export interface Digest {
  date: string;
  highlights: string[];
  senate: DigestSection[];
  house: DigestSection[];
  pdf: string;
}

const dataUrl = (file: string) => `${import.meta.env.BASE_URL}data/floor/${file}`;

async function getJson<T>(file: string): Promise<T | null> {
  try {
    const res = await fetch(dataUrl(file), { cache: 'no-cache' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const loadFloorLive = () => getJson<FloorLive>('live.json');
export const loadDigestIndex = () => getJson<string[]>('digest/index.json');
export const loadDigest = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) ? getJson<Digest>(`digest/${date}.json`) : Promise.resolve(null);

export const CSPAN = {
  houseLive: 'https://www.c-span.org/networks/?channel=c-span',
  senateLive: 'https://www.c-span.org/networks/?channel=c-span-2',
  day: (chamber: 'house' | 'senate', date: string) => `https://www.c-span.org/congress/?chamber=${chamber}&date=${date}`,
};

export const HOUSE_LIVE = 'https://live.house.gov/';
export const SENATE_FLOOR = 'https://www.senate.gov/floor/';

// The same link the House Clerk's own floor log uses.
export const voteUrl = (date: string, roll: number) =>
  `https://clerk.house.gov/cgi-bin/vote.asp?year=${date.slice(0, 4)}&rollnumber=${roll}`;

/** "15:23" -> "3:23 p.m." */
export function formatClock(hhmm: string): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}
