// Daily topic updates published by scripts/fetch-updates.mjs.

export interface Story {
  title: string;
  url: string;
  source: string;
  published: string; // ISO
  summary: string; // the outlet's own description
  ai?: string; // one-sentence AI summary
}

export interface TopicBill {
  id: string;
  title: string;
  actionDate: string;
  action: string;
  flags: number; // 1 = CRS summary, 2 = official summary, 4 = AI summary
}

export interface TopicUpdate {
  key: string;
  label: string;
  group: string; // "Policy" | "World" | "Foreign affairs"
  stories: Story[];
  bills: TopicBill[];
  overview?: string; // AI overview of the topic for this edition
}

export interface Updates {
  generatedAt: string;
  edition?: 'morning' | 'afternoon' | 'evening';
  model?: string; // the AI model that wrote this edition's summaries
  topics: TopicUpdate[];
}

export async function loadUpdates(): Promise<Updates | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/updates.json`, { cache: 'no-cache' });
    return res.ok ? ((await res.json()) as Updates) : null;
  } catch {
    return null;
  }
}

/** "3 hours ago", "yesterday", "Dec 1" */
export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.round((now - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
