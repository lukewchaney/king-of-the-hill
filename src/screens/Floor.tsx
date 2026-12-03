import { useEffect, useState } from 'react';
import { billLabel } from '../lib/bills';
import {
  CSPAN,
  HOUSE_LIVE,
  SENATE_FLOOR,
  formatClock,
  loadDigest,
  loadDigestIndex,
  loadFloorLive,
  voteUrl,
  type Digest,
  type DigestSection,
  type FloorLive,
} from '../lib/floor';
import { useRestoreScroll } from '../router';
import { formatDate } from '../ui';

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;

function houseStatus(h: NonNullable<FloorLive['house']>, today: string): string {
  if (h.date !== today) {
    return h.nextConvenes
      ? `Not in session today. Next meets ${formatDate(h.nextConvenes.date)} at ${formatClock(h.nextConvenes.time)}.`
      : `Last met ${formatDate(h.date)}.`;
  }
  if (h.finished) {
    return h.nextConvenes
      ? `Adjourned. Next meets ${formatDate(h.nextConvenes.date)} at ${formatClock(h.nextConvenes.time)}.`
      : 'Adjourned for the day.';
  }
  const latest = h.actions[0];
  if (latest && /recess/i.test(latest.text) && !/reconvene|called to order/i.test(latest.text)) return 'In recess.';
  return 'In session.';
}

function easternToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
}

export function FloorPage() {
  const [live, setLive] = useState<FloorLive | null | undefined>(undefined);
  const [showAll, setShowAll] = useState(false);
  useRestoreScroll(live !== undefined);
  useEffect(() => {
    let alive = true;
    const load = () => void loadFloorLive().then((d) => alive && setLive(d));
    load();
    const t = setInterval(load, 5 * 60_000); // pick up the next update without a refresh
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const today = easternToday();
  const house = live?.house;
  const actions = house?.actions ?? [];

  return (
    <section>
      <div className="page-head">
        <h1>Floor</h1>
        {live && <span className="muted small">Updated {new Date(live.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
      </div>

      <div className="floor-live">
        <div className="card">
          <h2>House</h2>
          <p className="small">{house ? houseStatus(house, today) : live === undefined ? 'Loading…' : 'Status unavailable.'}</p>
          <div className="actions">
            <a className="button primary-link" href={CSPAN.houseLive} {...ext}>
              ▶ Watch live on C-SPAN
            </a>
            <a className="button" href={HOUSE_LIVE} {...ext}>
              House Live
            </a>
          </div>
        </div>
        <div className="card">
          <h2>Senate</h2>
          <p className="small">
            {live?.senate?.schedule || (live === undefined ? 'Loading…' : 'Status unavailable.')}
          </p>
          {live?.senate?.previous && <p className="muted small">{live.senate.previous}</p>}
          <div className="actions">
            <a className="button primary-link" href={CSPAN.senateLive} {...ext}>
              ▶ Watch live on C-SPAN2
            </a>
            <a className="button" href={SENATE_FLOOR} {...ext}>
              Senate floor
            </a>
          </div>
        </div>
      </div>

      {house && house.topics.length > 0 && (
        <>
          <h2>{house.date === today ? 'Today in the House' : `In the House on ${formatDate(house.date)}`}</h2>
          <ul className="list">
            {house.topics.map((t) => (
              <li key={t.item} className="row topic-row">
                <div>
                  {t.bill ? (
                    <a href={`#/bills/${t.bill}`}>
                      <strong>{billLabel(t.bill)}</strong>
                    </a>
                  ) : (
                    <strong>{t.item}</strong>
                  )}
                  {t.title && <span className="clamp-2"> {t.title}</span>}
                  <div className="muted small">
                    {formatClock(t.time)}: {t.last}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <details className="timeline" open={showAll} onToggle={(e) => setShowAll((e.target as HTMLDetailsElement).open)}>
            <summary>Full House floor log ({actions.length} entries)</summary>
            <ol className="plain-list">
              {actions.map((a, i) => (
                <li key={i}>
                  <span className="time">{formatClock(a.time)}</span>{' '}
                  {a.item && <strong>{a.item}: </strong>}
                  {a.text}
                  {a.vote && (
                    <>
                      {' '}
                      <a href={voteUrl(house.date, a.vote)} {...ext}>
                        (Roll no. {a.vote})
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </details>
        </>
      )}

      <DayInCongress />
    </section>
  );
}

function SectionList({ sections }: { sections: DigestSection[] }) {
  const main = sections.filter((s) => !s.minor);
  const minor = sections.filter((s) => s.minor);
  if (!sections.length) return <p className="muted small">Not in session.</p>;
  return (
    <div className="digest">
      {main.map((s, i) => (
        <div key={i} className="digest-section">
          <h4>{s.heading}</h4>
          <ul>
            {s.entries.map((e, j) => (
              <li key={j}>
                {e.title && <strong>{e.title}: </strong>}
                {e.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {minor.length > 0 && (
        <details>
          <summary className="small">Routine business ({minor.map((s) => s.heading).join(', ')})</summary>
          {minor.map((s, i) => (
            <div key={i} className="digest-section">
              <h4>{s.heading}</h4>
              <ul>
                {s.entries.map((e, j) => (
                  <li key={j}>
                    {e.title && <strong>{e.title}: </strong>}
                    {e.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function DayInCongress() {
  const [dates, setDates] = useState<string[] | null | undefined>(undefined);
  const [date, setDate] = useState('');
  const [digest, setDigest] = useState<Digest | null | undefined>(undefined);

  useEffect(() => {
    void loadDigestIndex().then((d) => {
      setDates(d);
      if (d?.length) setDate(d[0]);
    });
  }, []);

  useEffect(() => {
    if (!date) return;
    setDigest(undefined);
    void loadDigest(date).then(setDigest);
  }, [date]);

  const pick = (value: string) => {
    if (!dates?.length) return setDate(value);
    // Snap to the nearest day Congress met, on or before the chosen date.
    setDate(dates.find((d) => d <= value) ?? dates[dates.length - 1]);
  };

  return (
    <div className="top-gap">
      <div className="page-head">
        <h2>This day in Congress, summarized</h2>
        {dates && dates.length > 0 && (
          <input
            type="date"
            value={date}
            min={dates[dates.length - 1]}
            max={dates[0]}
            onChange={(e) => e.target.value && pick(e.target.value)}
            aria-label="Choose a day"
          />
        )}
      </div>
      {dates === undefined && <p className="muted">Loading…</p>}
      {dates === null && <p className="muted">Daily summaries aren't available right now.</p>}
      {date && (
        <>
          <p className="muted small">
            {formatDate(date)} · From the Congressional Record's Daily Digest ·{' '}
            <a href={digest?.pdf ?? '#'} {...ext}>
              Full Daily Digest
            </a>
          </p>
          <div className="actions">
            <a className="button" href={CSPAN.day('house', date)} {...ext}>
              ▶ House video (C-SPAN)
            </a>
            <a className="button" href={CSPAN.day('senate', date)} {...ext}>
              ▶ Senate video (C-SPAN)
            </a>
          </div>
          {digest === undefined && <p className="muted">Loading…</p>}
          {digest === null && <p className="muted">No summary for this day.</p>}
          {digest && (
            <>
              {digest.highlights.length > 0 && (
                <div className="panel">
                  <h3>Highlights</h3>
                  {digest.highlights.map((h, i) => (
                    <p key={i}>{h}</p>
                  ))}
                </div>
              )}
              <div className="digest-columns">
                <div>
                  <h3>Senate</h3>
                  <SectionList sections={digest.senate} />
                </div>
                <div>
                  <h3>House</h3>
                  <SectionList sections={digest.house} />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
