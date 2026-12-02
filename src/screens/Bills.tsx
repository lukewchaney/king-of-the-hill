import { useEffect, useMemo, useState } from 'react';
import {
  billLabel,
  congressGovUrl,
  filterBills,
  loadBills,
  loadSummary,
  parseBillId,
  type BillRow,
  type BillSort,
  type BillSummary,
  type BillsMeta,
  type ChamberFilter,
  type KindFilter,
} from '../lib/bills';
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
const saved = { q: '', chamber: 'all' as ChamberFilter, kind: 'all' as KindFilter, summaryOnly: false, sort: 'action' as BillSort, shown: PAGE };

export function BillsList() {
  const data = useBills();
  const [q, setQ] = useState(saved.q);
  const [chamber, setChamber] = useState(saved.chamber);
  const [kind, setKind] = useState(saved.kind);
  const [summaryOnly, setSummaryOnly] = useState(saved.summaryOnly);
  const [sort, setSort] = useState(saved.sort);
  const [shown, setShown] = useState(saved.shown);

  useEffect(() => {
    Object.assign(saved, { q, chamber, kind, summaryOnly, sort, shown });
  }, [q, chamber, kind, summaryOnly, sort, shown]);

  const list = useMemo(
    () => (data ? filterBills(data.rows, q, chamber, kind, summaryOnly, sort) : []),
    [data, q, chamber, kind, summaryOnly, sort],
  );

  const resetPaging = () => setShown(PAGE);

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
          <label className="check small">
            <input type="checkbox" checked={summaryOnly} onChange={(e) => (setSummaryOnly(e.target.checked), resetPaging())} />
            <span>Only bills with an official summary</span>
          </label>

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
                  {b.hasSummary && <span className="tag good">Summary</span>}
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
  const [summary, setSummary] = useState<BillSummary | null | 'loading' | undefined>(undefined);
  const { info } = parseBillId(id);

  async function summarize() {
    setSummary('loading');
    setSummary(await loadSummary(id).catch(() => null));
  }

  return (
    <section>
      <div className="page-head">
        <h1>{billLabel(id)}</h1>
        <a href="#/bills">Back</a>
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

          {summary === undefined && (
            <div className="actions">
              <button className="primary" onClick={() => void summarize()}>
                Summarize this
              </button>
            </div>
          )}
          {summary === 'loading' && <p className="muted">Loading summary…</p>}
          {summary === null && (
            <div className="notice">
              <p>
                <strong>No official summary yet.</strong> The Congressional Research Service hasn't summarized this bill
                yet. AI summaries for bills like this are coming soon.
              </p>
              <p>
                <a href={congressGovUrl(id, 'text')} target="_blank" rel="noopener noreferrer">
                  Read the full text on congress.gov
                </a>
              </p>
            </div>
          )}
          {summary && summary !== 'loading' && (
            <article className="panel summary">
              <p className="muted small">
                Official summary by the Congressional Research Service
                {summary.stage && ` · ${summary.stage}`}
                {summary.stageDate && ` (${formatDate(summary.stageDate)})`}
              </p>
              {summary.paragraphs.map((p, i) => (i === 0 && p === bill.title ? null : <p key={i}>{p}</p>))}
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
