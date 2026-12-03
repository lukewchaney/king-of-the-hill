import { useEffect, useState } from 'react';

/** Hash routes like #/contacts/123. Anything else (e.g. Supabase's #access_token=...) counts as home. */
function read(): string[] {
  const h = location.hash;
  if (!h.startsWith('#/')) return [];
  return h.slice(2).split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
}

// ---------- history: "Back" returns to the screen you came from, at the same scroll spot ----------

/** Scroll position of each history entry (by its number), saved when you leave it. */
const scrollOf = new Map<number, number>();
let counter = 0;
let current = 0;
/** True when the latest move was the browser's Back/Forward (an entry seen before). */
let returned = false;

function entryNo(): number {
  const n = (history.state as { kothEntry?: number } | null)?.kothEntry;
  if (typeof n === 'number') {
    counter = Math.max(counter, n);
    return n;
  }
  const fresh = ++counter;
  history.replaceState({ ...(history.state ?? {}), kothEntry: fresh }, '');
  return fresh;
}

if (typeof window !== 'undefined') {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  current = entryNo();
  addEventListener('scroll', () => scrollOf.set(current, scrollY), { passive: true });
  addEventListener('hashchange', () => {
    const seen = typeof (history.state as { kothEntry?: number } | null)?.kothEntry === 'number';
    current = entryNo();
    returned = seen;
    if (!seen) scrollTo(0, 0);
  });
}

/** True if there is an earlier screen of this app to go back to. */
export function canGoBack(): boolean {
  return current > 1;
}

/** Back to the previous screen if there is one, otherwise to `fallback`. */
export function back(fallback: string) {
  if (canGoBack()) history.back();
  else go(fallback);
}

/**
 * Call on a screen once its content has rendered: when you came back to it, it scrolls to where you were.
 * Tries for a moment, because the page may still be growing (data loading, images).
 */
export function useRestoreScroll(ready: boolean) {
  useEffect(() => {
    if (!ready || !returned) return;
    const y = scrollOf.get(current) ?? 0;
    returned = false;
    let tries = 0;
    const step = () => {
      scrollTo(0, y);
      if (Math.abs(scrollY - y) > 2 && ++tries < 20) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [ready]);
}

export function useRoute(): string[] {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function queryParam(name: string): string | null {
  const q = location.hash.split('?')[1];
  return q ? new URLSearchParams(q).get(name) : null;
}

export function go(path: string) {
  location.hash = '#/' + path;
}
