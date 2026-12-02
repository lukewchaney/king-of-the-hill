import { useEffect, useMemo, useState } from 'react';
import {
  JOB_BOARDS,
  RESUME_BANKS,
  ROLE_LABELS,
  filterJobs,
  loadJobs,
  type Job,
  type JobFilter,
  type JobLink,
  type JobsMode,
} from '../lib/jobs';
import * as vault from '../lib/vault';
import { useVault } from '../lib/vault';
import { formatDate } from '../ui';

const PAGE = 40;
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;
const PARTY_LABEL = { R: 'Republican office', D: 'Democratic office' } as const;

// Remember filters while moving around the app.
const saved = { role: 'mine', source: 'all' as JobFilter['source'], includeRemote: false, includeOutsideDc: false, q: '' };

function LinkList({ links, mode }: { links: JobLink[]; mode: JobsMode }) {
  return (
    <ul className="link-list">
      {links
        .filter((l) => !mode || !l.party || l.party === mode)
        .map((l) => (
          <li key={l.url}>
            <a href={l.url} {...ext}>
              {l.label}
            </a>
            {l.party && <span className={`tag party-${l.party}`}>{l.party === 'R' ? 'Republican' : 'Democratic'}</span>}
            <div className="muted small">{l.note}</div>
          </li>
        ))}
    </ul>
  );
}

function JobCard({ j }: { j: Job }) {
  return (
    <li>
      <a className="card job-card" href={j.url} {...ext}>
        <strong>{j.title}</strong>
        <span>{j.org}</span>
        <span className="muted small">
          {j.location}
          {j.salary && ` · ${j.salary}`}
        </span>
        {j.summary && <span className="small job-summary">{j.summary}</span>}
        <span className="tags">
          <span className="tag">{j.source === 'senate' ? 'Senate' : 'Federal'}</span>
          {j.party && <span className={`tag party-${j.party}`}>{PARTY_LABEL[j.party]}</span>}
          {j.remote && <span className="tag">Remote</span>}
          {j.roles.map((r) => (
            <span key={r} className="tag good">
              {ROLE_LABELS[r]}
            </span>
          ))}
        </span>
        <span className="muted small">
          {j.posted && `Posted ${formatDate(j.posted)}`}
          {j.closes && ` · Closes ${formatDate(j.closes)}`}
        </span>
      </a>
    </li>
  );
}

export function JobsPage() {
  const { settings } = useVault();
  const mode = settings.jobsMode;
  const [data, setData] = useState<Awaited<ReturnType<typeof loadJobs>> | undefined>(undefined);
  const [role, setRole] = useState(saved.role);
  const [source, setSource] = useState(saved.source);
  const [includeRemote, setIncludeRemote] = useState(saved.includeRemote);
  const [includeOutsideDc, setIncludeOutsideDc] = useState(saved.includeOutsideDc);
  const [q, setQ] = useState(saved.q);
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    void loadJobs().then(setData);
  }, []);
  useEffect(() => {
    Object.assign(saved, { role, source, includeRemote, includeOutsideDc, q });
    setShown(PAGE);
  }, [role, source, includeRemote, includeOutsideDc, q]);

  const list = useMemo(
    () => (data ? filterJobs(data.jobs, { mode, role, source, includeRemote, includeOutsideDc, q }) : []),
    [data, mode, role, source, includeRemote, includeOutsideDc, q],
  );

  return (
    <section>
      <div className="page-head">
        <h1>Jobs</h1>
        <div className="segmented" role="group" aria-label="Party preference">
          {(
            [
              ['', 'No preference'],
              ['R', 'Republican'],
              ['D', 'Democrat'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              className={mode === v ? 'active' : ''}
              aria-pressed={mode === v}
              onClick={() => void vault.saveSettings({ jobsMode: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {mode && (
        <p className="muted small">
          Showing {mode === 'R' ? 'Republican' : 'Democratic'} offices plus nonpartisan jobs (federal agencies, committee
          non-designated staff, and offices whose party isn't stated).
        </p>
      )}

      <div className="toolbar jobs-toolbar">
        <input type="search" placeholder="Search jobs" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search jobs" />
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
          <option value="mine">My roles (all of them)</option>
          {Object.entries(ROLE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
          <option value="all">Any job</option>
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value as JobFilter['source'])} aria-label="Source">
          <option value="all">Senate and federal</option>
          <option value="senate">Senate offices</option>
          <option value="usajobs">Federal agencies (USAJobs)</option>
        </select>
      </div>
      <div className="checks">
        <label className="check small">
          <input type="checkbox" checked={includeRemote} onChange={(e) => setIncludeRemote(e.target.checked)} />
          <span>Include remote</span>
        </label>
        <label className="check small">
          <input type="checkbox" checked={includeOutsideDc} onChange={(e) => setIncludeOutsideDc(e.target.checked)} />
          <span>Include jobs outside the DC area</span>
        </label>
      </div>

      {data === undefined && <p className="muted">Loading jobs…</p>}
      {data === null && <p className="muted">Job listings aren't available right now.</p>}
      {data && (
        <>
          <p className="muted small">
            {list.length} {list.length === 1 ? 'job' : 'jobs'} · updated{' '}
            {new Date(data.generatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </p>
          {list.length === 0 ? (
            <p className="muted">No jobs match. Try "Any job" or include remote and non-DC jobs.</p>
          ) : (
            <ul className="grid">
              {list.slice(0, shown).map((j) => (
                <JobCard key={j.id} j={j} />
              ))}
            </ul>
          )}
          {shown < list.length && (
            <p>
              <button onClick={() => setShown(shown + PAGE)}>Show more</button>
            </p>
          )}
        </>
      )}

      <div className="jobs-links top-gap">
        <div className="panel">
          <h2>Resume banks</h2>
          <p className="muted small">Hiring offices search these. Submit your resume once and keep it up to date.</p>
          <LinkList links={RESUME_BANKS} mode={mode} />
        </div>
        <div className="panel">
          <h2>More job boards</h2>
          <LinkList links={JOB_BOARDS} mode={mode} />
        </div>
      </div>
    </section>
  );
}
