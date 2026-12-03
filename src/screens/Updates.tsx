import { useEffect, useState } from 'react';
import { EditionBadge, editionFor } from '../components/EditionIcon';
import { billLabel } from '../lib/bills';
import { loadUpdates, timeAgo, type TopicUpdate, type Updates } from '../lib/updates';
import * as vault from '../lib/vault';
import { useVault } from '../lib/vault';
import { useRestoreScroll } from '../router';
import { formatDate, useAction } from '../ui';

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;
const STORIES_SHOWN = 5;
/** Topics opened with "more": kept while you visit a bill and come back. */
const expanded = new Set<string>();

function TopicPicker({ topics, chosen, onDone }: { topics: TopicUpdate[]; chosen: string[]; onDone: () => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set(chosen));
  const { busy, error, run } = useAction();
  const groups = [...new Set(topics.map((t) => t.group))];
  const toggle = (k: string) => {
    const next = new Set(sel);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setSel(next);
  };
  return (
    <div className="panel stack">
      <h2>Choose your topics</h2>
      {groups.map((g) => (
        <fieldset key={g}>
          <legend>{g}</legend>
          <div className="topic-grid">
            {topics
              .filter((t) => t.group === g)
              .map((t) => (
                <label key={t.key} className="check">
                  <input type="checkbox" checked={sel.has(t.key)} onChange={() => toggle(t.key)} />
                  <span>{t.label}</span>
                </label>
              ))}
          </div>
        </fieldset>
      ))}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button
          className="primary"
          disabled={busy || sel.size === 0}
          onClick={async () => {
            // Keep the order of the list, not the order clicked.
            const ok = await run(async () => {
              await vault.saveSettings({ topics: topics.map((t) => t.key).filter((k) => sel.has(k)) });
              return true;
            });
            if (ok) onDone();
          }}
        >
          {busy ? 'Saving…' : `Save (${sel.size} topic${sel.size === 1 ? '' : 's'})`}
        </button>
        {chosen.length > 0 && <button onClick={onDone}>Cancel</button>}
      </div>
    </div>
  );
}

function TopicSection({ t }: { t: TopicUpdate }) {
  const [more, setMoreState] = useState(expanded.has(t.key));
  const setMore = (v: boolean) => (v ? expanded.add(t.key) : expanded.delete(t.key), setMoreState(v));
  const stories = more ? t.stories : t.stories.slice(0, STORIES_SHOWN);
  return (
    <section className="topic">
      <h2>{t.label}</h2>
      {t.overview && (
        <div className="topic-overview">
          <span className="tag ai">AI summary</span> {t.overview}
        </div>
      )}
      {t.stories.length === 0 ? (
        <p className="muted small">No stories in the last few days.</p>
      ) : (
        <ul className="story-list">
          {stories.map((s) => (
            <li key={s.url}>
              <a href={s.url} {...ext}>
                <strong>{s.title}</strong>
              </a>
              <div className="muted small">
                {s.source} · {timeAgo(s.published)}
              </div>
              {(s.ai || s.summary) && <div className="small story-summary">{s.ai || s.summary}</div>}
            </li>
          ))}
        </ul>
      )}
      {t.stories.length > STORIES_SHOWN && (
        <button className="link small" onClick={() => setMore(!more)}>
          {more ? 'Show fewer' : `${t.stories.length - STORIES_SHOWN} more`}
        </button>
      )}
      {t.bills.length > 0 && (
        <div className="topic-bills">
          <h3>Related bills with recent action</h3>
          <ul className="plain-list">
            {t.bills.map((b) => (
              <li key={b.id}>
                <a href={`#/bills/${b.id}`}>
                  <strong>{billLabel(b.id)}</strong>
                </a>{' '}
                <span className="clamp-2">{b.title}</span>
                <div className="muted small">
                  {formatDate(b.actionDate)}: {b.action}
                </div>
                <span className="tags">
                  {(b.flags & 1) !== 0 && <span className="tag good">CRS summary</span>}
                  {(b.flags & 2) !== 0 && <span className="tag good">Official summary</span>}
                  {(b.flags & 4) !== 0 && <span className="tag">AI summary</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function UpdatesPage() {
  const { settings } = useVault();
  const [data, setData] = useState<Updates | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    void loadUpdates().then(setData);
  }, []);

  const known = new Set(data?.topics.map((t) => t.key) ?? []);
  const chosen = settings.topics.filter((k) => known.has(k));
  const showPicker = data && (picking || chosen.length === 0);
  useRestoreScroll(data !== undefined);

  return (
    <section>
      <h1 className="updates-title">Updates</h1>
      {data && (
        <div className="updates-edition">
          <EditionBadge edition={data.edition ?? editionFor(new Date(data.generatedAt))} />
        </div>
      )}
      <div className="updates-sub">
        <p className="notice small">Updates are generated at 9am, 12pm and 6pm EST every day.</p>
        <div className="actions">
          {data && (
            <span className="muted small">
              Updated {new Date(data.generatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
          {data && chosen.length > 0 && !picking && <button onClick={() => setPicking(true)}>Choose topics</button>}
        </div>
      </div>
      {data === undefined && <p className="muted">Loading…</p>}
      {data === null && <p className="muted">Updates aren't available right now.</p>}
      {showPicker && <TopicPicker topics={data.topics} chosen={chosen} onDone={() => setPicking(false)} />}
      {data && !showPicker && (
        <>
          <nav className="topic-jump" aria-label="Your topics">
            {chosen.map((k) => (
              <a key={k} href={`#/updates`} onClick={(e) => (e.preventDefault(), document.getElementById(`topic-${k}`)?.scrollIntoView({ behavior: 'smooth' }))}>
                {data.topics.find((t) => t.key === k)?.label}
              </a>
            ))}
          </nav>
          {chosen.map((k) => {
            const t = data.topics.find((x) => x.key === k)!;
            return (
              <div key={k} id={`topic-${k}`}>
                <TopicSection t={t} />
              </div>
            );
          })}
          <p className="muted small top-gap">
            Headlines come from each outlet's public news feed and link to the original story. AI summaries are written
            from those headlines and descriptions only (not the full articles) and can contain mistakes. Bills are matched
            to topics by their titles.
          </p>
        </>
      )}
    </section>
  );
}
