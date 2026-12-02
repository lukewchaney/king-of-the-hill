import { useEffect, useState } from 'react';

/** Hash routes like #/contacts/123. Anything else (e.g. Supabase's #access_token=...) counts as home. */
function read(): string[] {
  const h = location.hash;
  if (!h.startsWith('#/')) return [];
  return h.slice(2).split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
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
