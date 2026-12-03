import { useEffect, useMemo, useState } from 'react';
import {
  billLabel,
  congressGovUrl,
  filterBills,
  loadBills,
  loadAiSummary,
  loadOfficialSummary,
  loadSummary,
  parseBillId,
  type BillRow,
  type BillSort,
  type BillSummary,
  type AiSummary,
  type BillsMeta,
  type OfficialSummary,
  type ChamberFilter,
  type KindFilter,
  type SummaryFilter,
} from '../lib/bills';
import { back, useRestoreScroll } from '../router';
import { formatDate } from '../ui';

const PAGE = 50;

function useBills() {
  const [data, setData] = useState<{ meta: BillsMeta; rows: BillRow[] } | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadBills().then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, []);
  return data;
}

// Remember the search while moving between the list and a bill.
const saved = { q: '', chamber: 'all' as ChamberFilter, kind: 'all' as KindFilter, summary: 'any' as SummaryFilter, sort: 'action' as BillSort, shown: PAGE };

export function BillsList() {
  const data = useBills();
  const [q, setQ] = useState(saved.q);
  const [chamber, setChamber] = useState(saved.chamber);
  const [kind, setKind] = useState(saved.kind);
  const [summary, setSummary] = useState(saved.summary);
  const [sort, setSort] = useState(saved.sort);
  const [shown, setShown] = useState(saved.shown);

  useEffect(() => {
    Object.assign(saved, { q, chamber, kind, summary, sort, shown });
  }, [q, chamber, kind, summary, sort, shown]);

  const list = useMemo(
    () => (data ? filterBills(data.rows, q, chamber, kind, summary, sort) : []),
    [data, q, chamber, kind, summary, sort],
  );

  const resetPaging = () => setShown(PAGE);
  useRestoreScroll(data !== undefined);

  return (
    <section>
      <div className="page-head">
        <h1>Bills</h1>
        {data && (
          <span className="muted small">
            {data.meta.congress}th Congress · updated {formatDate(data.meta.generatedAt.slice(0, 10))}
          </span>
        )}
      </div>

      {data === undefined && <p className="muted">Loading bills…</p>}
      {data === null && (
        <div className="empty">
          <p>Bill data isn't available right now.</p>
          <p className="muted small">It's refreshed every morning. Check your connection, or try again later.</p>
        </div>
      )}

      {data && (
        <>
          <div className="toolbar bills-toolbar">
            <input
              type="search"
              placeholder='Search titles, or a number like "HR 1234"'
              value={q}
              onChange={(e) => (setQ(e.target.value), resetPaging())}
              aria-label="Search bills"
            />
            <select value={chamber} onChange={(e) => (setChamber(e.target.value as ChamberFilter), resetPaging())} aria-label="Chamber">
              <option value="all">House and Senate</option>
              <option value="House">House</option>
              <option value="Senate">Senate</option>
            </select>
            <select value={kind} onChange={(e) => (setKind(e.target.value as KindFilter), resetPaging())} aria-label="Type">
              <option value="all">Bills and resolutions</option>
              <option value="bill">Bills only</option>
              <option value="resolution">Resolutions only</option>
              <option value="law">Became law</option>
            </select>
            <select value={sort} onChange={(e) => (setSort(e.target.value as BillSort), resetPaging())} aria-label="Sort">
              <option value="action">Sort: Latest action</option>
              <option value="introduced">Sort: Newest introduced</option>
              <option value="number">Sort: Bill number</option>
            </select>
          </div>
          <select
            className="summary-filter"
            value={summary}
            onChange={(e) => (setSummary(e.target.value as SummaryFilter), resetPaging())}
            aria-label="Summary"
          >
            <option value="any">Summary: any</option>
            <option value="crs">CRS summary</option>
            <option value="official">Official summary</option>
            <option value="ai">AI summary</option>
            <option value="none">No summary yet</option>
          </select>

          <p className="muted small">
            {list.length.toLocaleString()} {list.length === 1 ? 'result' : 'results'}
          </p>
          <ul className="list">
            {list.slice(0, shown).map((b) => (
              <li key={b.id}>
                <a className="row bill-row" href={`#/bills/${b.id}`}>
                  <span className="bill-num">{billLabel(b.id)}</span>
                  <span className="bill-main">
                    <strong>{b.title}</strong>
                    <span className="muted small">
                      {formatDate(b.actionDate)}: {b.action}
                    </span>
                  </span>
                  <span className="tags">
                    {b.summaries.crs && <span className="tag good">CRS summary</span>}
                    {b.summaries.official && <span className="tag good">Official summary</span>}
                    {b.summaries.ai && <span className="tag">AI summary</span>}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {shown < list.length && (
            <p>
              <button onClick={() => setShown(shown + PAGE)}>Show more</button>
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function BillDetail({ id }: { id: string }) {
  const data = useBills();
  const bill = data?.rows.find((b) => b.id === id);
  const [summaries, setSummaries] = useState<
    { crs: BillSummary | null; official: OfficialSummary | null; ai: AiSummary | null } | 'loading' | undefined
  >(undefined);
  const { info } = parseBillId(id);

  async function summarize() {
    setSummaries('loading');
    const [crs, official, ai] = await Promise.all([
      bill?.summaries.crs ? loadSummary(id).catch(() => null) : null,
      bill?.summaries.official ? loadOfficialSummary(id).catch(() => null) : null,
      bill?.summaries.ai ? loadAiSummary(id).catch(() => null) : null,
    ]);
    setSummaries({ crs, official, ai });
  }

  return (
    <section>
      <div className="page-head">
        <h1>{billLabel(id)}</h1>
        <a href="#/bills" onClick={(e) => (e.preventDefault(), back('bills'))}>
          Back
        </a>
      </div>
      {data === undefined && <p className="muted">Loading…</p>}
      {data && !bill && <p>This bill isn't in the current list.</p>}
      {bill && (
        <div className="stack">
          <h2 className="bill-title">{bill.title}</h2>
          <dl className="facts">
            <dt>Type</dt>
            <dd>{info?.label ?? 'Bill'}</dd>
            <dt>Introduced</dt>
            <dd>{formatDate(bill.introduced)}</dd>
            <dt>Latest action</dt>
            <dd>
              {formatDate(bill.actionDate)}: {bill.action}
            </dd>
          </dl>

          {summaries === undefined && (
            <div className="actions">
              <button className="primary" onClick={() => void summarize()}>
                Summarize this
              </button>
            </div>
          )}
          {summaries === 'loading' && <p className="muted">Loading summary…</p>}
          {summaries && summaries !== 'loading' && !summaries.crs && !summaries.official && !summaries.ai && (
            <div className="notice">
              <p>
                <strong>No summary yet.</strong> Neither the Congressional Research Service nor a committee report has
                summarized this bill yet. AI summaries are being written for every bill, newest first, several times a
                day; this one is still in the queue (or its text hasn't been published yet). Check back soon.
              </p>
              <p>
                <a href={congressGovUrl(id, 'text')} target="_blank" rel="noopener noreferrer">
                  Read the full text on congress.gov
                </a>
              </p>
            </div>
          )}
          {summaries && summaries !== 'loading' && summaries.official && (
            <article className="panel summary">
              <p className="muted small">
                <span className="tag good">Official summary</span> "{summaries.official.heading}" from the committee
                report,{' '}
                <a href={summaries.official.url} target="_blank" rel="noopener noreferrer">
                  {summaries.official.citation}
                </a>
              </p>
              {summaries.official.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </article>
          )}
          {summaries && summaries !== 'loading' && summaries.ai && !summaries.crs && !summaries.official && (
            <article className="panel summary">
              <p className="muted small">
                <span className="tag ai">AI summary</span> Written by AI
                {summaries.ai.model && ` (${summaries.ai.model.replace(/^gemini/i, 'Gemini').replace(/^qwen3:14b/i, 'Qwen3 14B')})`} from the bill text
                {summaries.ai.version && ` (${summaries.ai.version}${summaries.ai.versionDate ? `, ${formatDate(summaries.ai.versionDate)}` : ''})`}. It
                can contain mistakes; check the full text before relying on it.
              </p>
              {summaries.ai.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </article>
          )}
          {summaries && summaries !== 'loading' && summaries.crs && (
            <article className="panel summary">
              <p className="muted small">
                <span className="tag good">CRS summary</span> Written by the Congressional Research Service
                {summaries.crs.stage && ` · ${summaries.crs.stage}`}
                {summaries.crs.stageDate && ` (${formatDate(summaries.crs.stageDate)})`}
              </p>
              {summaries.crs.paragraphs.map((p, i) => (i === 0 && p === bill.title ? null : <p key={i}>{p}</p>))}
            </article>
          )}

          <div className="actions">
            <a className="button" href={congressGovUrl(id)} target="_blank" rel="noopener noreferrer">
              View on congress.gov
            </a>
            <a className="button" href={congressGovUrl(id, 'text')} target="_blank" rel="noopener noreferrer">
              Full text
            </a>
            <a className="button" href={congressGovUrl(id, 'all-actions')} target="_blank" rel="noopener noreferrer">
              All actions
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
