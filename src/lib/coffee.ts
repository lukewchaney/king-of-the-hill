import { today, type Contact, type JobLikelihood, type Meeting } from './models';

export const COFFEE_GAP_DAYS = 90; // "3+ months"

export function daysBetween(fromYmd: string, toYmd: string): number {
  const a = Date.UTC(+fromYmd.slice(0, 4), +fromYmd.slice(5, 7) - 1, +fromYmd.slice(8, 10));
  const b = Date.UTC(+toYmd.slice(0, 4), +toYmd.slice(5, 7) - 1, +toYmd.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

export interface CoffeeSuggestion {
  contact: Contact;
  /** Days since the last coffee, or null if never had one. */
  daysSince: number | null;
}

/** Higher = more likely to lead to a job. Blank sits between Unlikely and Unsure. */
const RANK: Record<JobLikelihood, number> = { No: 0, Unlikely: 1, Unsure: 2, Likely: 3, Yes: 4 };
export function likelihoodRank(c: Contact): number {
  return c.jobLikelihood ? RANK[c.jobLikelihood] : 1.5;
}

/**
 * Contacts who are due a coffee: no coffee in 90+ days (or never), not ignored in
 * the last 90 days, and no upcoming coffee already scheduled.
 * Default order: longest wait first (never-met after overdue ones).
 * Job search mode: most likely to lead to a job first, then longest wait.
 */
export function coffeeSuggestions(
  contacts: Contact[],
  meetings: Meeting[],
  jobSearchMode: boolean,
  now = today(),
): CoffeeSuggestion[] {
  const scheduled = new Set(meetings.filter((m) => !m.done && m.date >= now).map((m) => m.contactId));
  const out: CoffeeSuggestion[] = [];
  for (const c of contacts) {
    if (scheduled.has(c.id)) continue;
    if (c.coffeeIgnoredOn && daysBetween(c.coffeeIgnoredOn, now) < COFFEE_GAP_DAYS) continue;
    const daysSince = c.lastCoffee ? daysBetween(c.lastCoffee, now) : null;
    if (daysSince !== null && daysSince < COFFEE_GAP_DAYS) continue;
    out.push({ contact: c, daysSince });
  }
  const wait = (s: CoffeeSuggestion) => (s.daysSince === null ? -1 : s.daysSince);
  out.sort((a, b) => {
    if (jobSearchMode) {
      const r = likelihoodRank(b.contact) - likelihoodRank(a.contact);
      if (r !== 0) return r;
    }
    return wait(b) - wait(a) || a.contact.name.localeCompare(b.contact.name);
  });
  return out;
}
