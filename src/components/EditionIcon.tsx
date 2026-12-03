// Edition icons for the Updates badge: sunrise (morning), sun (afternoon), crescent moon with stars (evening).

export type Edition = 'morning' | 'afternoon' | 'evening';

/** morning (9 a.m.), afternoon (12 p.m.) or evening (6 p.m.) by the time in Washington; used when the data has no edition. */
export function editionFor(d: Date): Edition {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(d));
  return hour < 11 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

export const EDITION_LABELS: Record<Edition, string> = {
  morning: 'Morning update',
  afternoon: 'Afternoon update',
  evening: 'Evening update',
};

const GOLD = '#f2b33d';
const MOON = '#9db3dc';

export function EditionIcon({ edition, size = 18 }: { edition: Edition; size?: number }) {
  const common = { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true } as const;
  if (edition === 'morning') {
    return (
      <svg {...common}>
        <path d="M5 17a7 7 0 0 1 14 0z" fill={GOLD} />
        <g stroke={GOLD} strokeWidth="1.8" strokeLinecap="round">
          <line x1="12" y1="4" x2="12" y2="7" />
          <line x1="4.5" y1="8.5" x2="6.6" y2="10.6" />
          <line x1="19.5" y1="8.5" x2="17.4" y2="10.6" />
          <line x1="1.8" y1="14.2" x2="3.8" y2="14.2" />
          <line x1="20.2" y1="14.2" x2="22.2" y2="14.2" />
        </g>
        <line x1="2" y1="17.5" x2="22" y2="17.5" className="edition-horizon" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="6" y1="20.5" x2="18" y2="20.5" className="edition-horizon" strokeWidth="1.8" strokeLinecap="round" opacity=".6" />
      </svg>
    );
  }
  if (edition === 'afternoon') {
    const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
      const r = (Math.PI * a) / 180;
      return (
        <line key={a} x1={12 + 8 * Math.cos(r)} y1={12 + 8 * Math.sin(r)} x2={12 + 10.5 * Math.cos(r)} y2={12 + 10.5 * Math.sin(r)} />
      );
    });
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="5" fill={GOLD} />
        <g stroke={GOLD} strokeWidth="1.8" strokeLinecap="round">
          {rays}
        </g>
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M13 4a8 8 0 1 0 7 12.2A6.6 6.6 0 0 1 13 4z" fill={MOON} />
      <path d="M18.5 1.8l.9 2 2 .9-2 .9-.9 2-.9-2-2-.9 2-.9z" fill={MOON} />
      <path d="M21.6 9.4l.6 1.3 1.3.6-1.3.6-.6 1.3-.6-1.3-1.3-.6 1.3-.6z" fill={MOON} />
      <circle cx="15.6" cy="9" r="1.1" fill={MOON} />
    </svg>
  );
}

export function EditionBadge({ edition }: { edition: Edition }) {
  return (
    <span className="edition-badge" title={EDITION_LABELS[edition]}>
      <EditionIcon edition={edition} />
      {EDITION_LABELS[edition]}
    </span>
  );
}
