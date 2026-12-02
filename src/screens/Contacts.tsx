import { useMemo, useState, type FormEvent } from 'react';
import { likelihoodRank } from '../lib/coffee';
import { CONTACT_TYPES, JOB_LIKELIHOODS, blankContact, type Contact } from '../lib/models';
import * as vault from '../lib/vault';
import { useVault } from '../lib/vault';
import { go } from '../router';
import { Check, ErrorText, Field, formatDate, useAction } from '../ui';

type SortBy = 'name' | 'type' | 'title' | 'company' | 'lastCoffee' | 'jobLikelihood';
type Show = 'all' | 'reached' | 'notReached' | 'coffee' | 'noCoffee';

const SHOW_LABELS: Record<Show, string> = {
  all: 'All contacts',
  reached: 'Reached out',
  notReached: 'Not reached out',
  coffee: 'Had coffee',
  noCoffee: 'Not had coffee',
};

function matches(c: Contact, q: string): boolean {
  if (!q) return true;
  const hay = [c.name, c.title, c.company, c.email, c.phone, ...c.otherEmails, ...c.otherPhones, c.type, c.notes, c.jobLikelihood]
    .join('\n')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export function ContactsList() {
  const { contacts } = useVault();
  const [q, setQ] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [show, setShow] = useState<Show>('all');

  const list = useMemo(() => {
    const filtered = contacts.filter((c) => {
      if (!matches(c, q)) return false;
      if (show === 'reached') return c.reachedOut;
      if (show === 'notReached') return !c.reachedOut;
      if (show === 'coffee') return c.hadCoffee;
      if (show === 'noCoffee') return !c.hadCoffee;
      return true;
    });
    if (sortBy === 'jobLikelihood') {
      // Yes first ... No last; contacts with no likelihood set go to the end.
      const r = (c: Contact) => (c.jobLikelihood ? likelihoodRank(c) : -1);
      return filtered.sort((a, b) => r(b) - r(a) || a.name.localeCompare(b.name));
    }
    const key = (c: Contact) => (sortBy === 'name' ? c.name : c[sortBy]);
    return filtered.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (sortBy === 'lastCoffee') return (kb || '').localeCompare(ka || '') || a.name.localeCompare(b.name);
      if (!ka !== !kb) return ka ? -1 : 1; // blanks last
      return ka.localeCompare(kb, undefined, { sensitivity: 'base' }) || a.name.localeCompare(b.name);
    });
  }, [contacts, q, sortBy, show]);

  return (
    <section>
      <div className="page-head">
        <h1>Contacts</h1>
        <div className="actions">
          <button className="primary" onClick={() => go('contacts/new')}>
            + New contact
          </button>
          <button onClick={() => go('coffee/new')}>Schedule coffee</button>
        </div>
      </div>

      <div className="toolbar">
        <input
          type="search"
          placeholder="Search everything, including notes"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search contacts"
        />
        <select value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Show">
          {Object.entries(SHOW_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} aria-label="Sort by">
          <option value="name">Sort: Name</option>
          <option value="type">Sort: Type</option>
          <option value="title">Sort: Title</option>
          <option value="company">Sort: Company</option>
          <option value="lastCoffee">Sort: Last coffee</option>
          <option value="jobLikelihood">Sort: Likelihood of job</option>
        </select>
      </div>

      {contacts.length === 0 ? (
        <div className="empty">
          <p>No contacts yet.</p>
          <p className="muted small">
            Add one, or upload a spreadsheet or backup in <a href="#/settings">Settings</a>.
          </p>
        </div>
      ) : list.length === 0 ? (
        <p className="muted">No contacts match.</p>
      ) : (
        <>
          <p className="muted small">
            {list.length} of {contacts.length}
          </p>
          <ul className="grid">
            {list.map((c) => (
              <li key={c.id}>
                <a className="card contact-card" href={`#/contacts/${c.id}`}>
                  <strong>{c.name || '(no name)'}</strong>
                  {(c.title || c.company) && <span>{[c.title, c.company].filter(Boolean).join(', ')}</span>}
                  <span className="tags">
                    {c.type && <span className="tag">{c.type}</span>}
                    {c.reachedOut && <span className="tag good">Reached out</span>}
                    {c.hadCoffee && <span className="tag good">Had coffee</span>}
                    {c.jobLikelihood && <span className="tag">Job: {c.jobLikelihood}</span>}
                  </span>
                  {c.lastCoffee && <span className="muted small">Last coffee {formatDate(c.lastCoffee)}</span>}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Additional emails or phone numbers under the main one. */
function ExtraValues({
  label,
  type,
  values,
  onChange,
}: {
  label: string;
  type: 'email' | 'tel';
  values: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="extra-values">
      {values.map((v, i) => (
        <span className="extra-row" key={i}>
          <input
            type={type}
            value={v}
            aria-label={`Other ${label} ${i + 1}`}
            autoFocus={v === '' && i === values.length - 1}
            onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <button type="button" className="small" onClick={() => onChange(values.filter((_, j) => j !== i))}>
            Remove
          </button>
        </span>
      ))}
      {values.length < 20 && (
        <button type="button" className="link small" onClick={() => onChange([...values, ''])}>
          + Add another {label}
        </button>
      )}
    </div>
  );
}

export function ContactEdit({ id }: { id: string | null }) {
  const { contacts, meetings } = useVault();
  const existing = id ? contacts.find((c) => c.id === id) : undefined;
  const [c, setC] = useState<Contact>(() => existing ?? blankContact());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, setError, run } = useAction();

  if (id && !existing) {
    return (
      <section>
        <p>That contact no longer exists.</p>
        <a href="#/contacts">Back to contacts</a>
      </section>
    );
  }

  const upd = <K extends keyof Contact>(k: K, v: Contact[K]) => setC((prev) => ({ ...prev, [k]: v }));
  const upcoming = meetings.filter((m) => m.contactId === c.id && !m.done).sort((a, b) => a.date.localeCompare(b.date));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!c.name.trim()) return setError('Please enter a name.');
    const saved = await run(() => vault.saveContact({ ...c, hadCoffee: c.hadCoffee || !!c.lastCoffee }));
    if (saved) go('contacts');
  }

  return (
    <section>
      <div className="page-head">
        <h1>{existing ? 'Edit contact' : 'New contact'}</h1>
        <a href="#/contacts">Back</a>
      </div>
      <form className="form-grid" onSubmit={save}>
        <Field label="Name">
          <input value={c.name} onChange={(e) => upd('name', e.target.value)} required autoFocus={!existing} />
        </Field>
        <Field label="Title">
          <input value={c.title} onChange={(e) => upd('title', e.target.value)} />
        </Field>
        <Field label="Company / office">
          <input value={c.company} onChange={(e) => upd('company', e.target.value)} />
        </Field>
        <div className="field-group">
          <Field label="Email">
            <input type="email" value={c.email} onChange={(e) => upd('email', e.target.value)} />
          </Field>
          <ExtraValues label="email" type="email" values={c.otherEmails} onChange={(v) => upd('otherEmails', v)} />
        </div>
        <div className="field-group">
          <Field label="Phone">
            <input type="tel" value={c.phone} onChange={(e) => upd('phone', e.target.value)} />
          </Field>
          <ExtraValues label="phone" type="tel" values={c.otherPhones} onChange={(v) => upd('otherPhones', v)} />
        </div>
        <Field label="Type">
          <select value={c.type} onChange={(e) => upd('type', e.target.value as Contact['type'])}>
            <option value="">-</option>
            {CONTACT_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Likelihood of job">
          <select value={c.jobLikelihood} onChange={(e) => upd('jobLikelihood', e.target.value as Contact['jobLikelihood'])}>
            <option value="">-</option>
            {JOB_LIKELIHOODS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Most recent coffee">
          <input type="date" value={c.lastCoffee} onChange={(e) => upd('lastCoffee', e.target.value)} />
        </Field>
        <div className="checks wide">
          <Check label="Reached out" checked={c.reachedOut} onChange={(v) => upd('reachedOut', v)} />
          <Check label="Had coffee" checked={c.hadCoffee} onChange={(v) => upd('hadCoffee', v)} />
        </div>
        <Field label="Notes">
          <textarea rows={6} value={c.notes} onChange={(e) => upd('notes', e.target.value)} />
        </Field>

        <div className="wide">
          <ErrorText error={error} />
          <div className="actions">
            <button className="primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            {existing && (
              <button type="button" onClick={() => go(`coffee/new?contact=${c.id}`)}>
                Schedule coffee
              </button>
            )}
            {existing && !confirmDelete && (
              <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            )}
          </div>
          {confirmDelete && (
            <div className="notice warn">
              <p>Delete {existing?.name} and their scheduled coffees? This can't be undone.</p>
              <div className="actions">
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await run(async () => {
                      await vault.deleteContact(c.id);
                      return true;
                    });
                    if (ok) go('contacts');
                  }}
                >
                  Yes, delete
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </form>

      {upcoming.length > 0 && (
        <div className="stack top-gap">
          <h2>Upcoming coffees</h2>
          <ul className="plain">
            {upcoming.map((m) => (
              <li key={m.id}>
                <a href={`#/coffee/${m.id}`}>
                  {formatDate(m.date)} {m.place && `at ${m.place}`}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
