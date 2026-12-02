import { useMemo, useState, type FormEvent } from 'react';
import { coffeeSuggestions } from '../lib/coffee';
import { newId, nowIso, today, type Meeting } from '../lib/models';
import * as vault from '../lib/vault';
import { useVault } from '../lib/vault';
import { go, queryParam } from '../router';
import { Check, ErrorText, Field, formatDate, formatTime, useAction } from '../ui';

export function CoffeeHome() {
  const { contacts, meetings, settings } = useVault();
  const { error, run } = useAction();
  const now = today();
  const byId = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);
  const upcoming = meetings.filter((m) => !m.done).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const suggestions = coffeeSuggestions(contacts, meetings, settings.jobSearchMode, now);

  return (
    <section>
      <div className="page-head">
        <h1>Coffee</h1>
        <div className="actions">
          <button className="primary" onClick={() => go('coffee/new')}>
            Schedule coffee
          </button>
        </div>
      </div>
      <ErrorText error={error} />

      <h2>Upcoming</h2>
      {upcoming.length === 0 ? (
        <p className="muted">Nothing scheduled.</p>
      ) : (
        <ul className="list">
          {upcoming.map((m) => {
            const c = byId.get(m.contactId);
            const overdue = m.date < now;
            return (
              <li key={m.id} className="row">
                <div>
                  <strong>{c?.name ?? 'Unknown contact'}</strong>
                  <div className={overdue ? 'warn-text small' : 'muted small'}>
                    {formatDate(m.date)}
                    {m.time && `, ${formatTime(m.time)}`}
                    {m.place && ` · ${m.place}`}
                    {overdue && ' · did it happen?'}
                  </div>
                </div>
                <div className="actions">
                  <button onClick={() => void run(() => vault.completeMeeting(m))}>Done</button>
                  <button onClick={() => go(`coffee/${m.id}`)}>Edit</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="page-head top-gap">
        <h2>Suggested coffees</h2>
        <Check
          label="Job search mode"
          checked={settings.jobSearchMode}
          onChange={(v) => void run(() => vault.saveSettings({ jobSearchMode: v }))}
        />
      </div>
      <p className="muted small">
        People you haven't had coffee with in 3+ months
        {settings.jobSearchMode ? ', most likely to lead to a job first.' : ', longest wait first.'} "Ignore" hides
        someone for 3 months.
      </p>
      {suggestions.length === 0 ? (
        <p className="muted">{contacts.length ? "You're all caught up." : 'Add contacts to get suggestions.'}</p>
      ) : (
        <ul className="list">
          {suggestions.map(({ contact: c, daysSince }) => (
            <li key={c.id} className="row">
              <div>
                <a href={`#/contacts/${c.id}`}>
                  <strong>{c.name}</strong>
                </a>
                <div className="muted small">
                  {[c.title, c.company].filter(Boolean).join(', ')}
                  {(c.title || c.company) && ' · '}
                  {daysSince === null
                    ? c.hadCoffee
                      ? 'Had coffee, date unknown'
                      : 'No coffee yet'
                    : `Last coffee ${Math.floor(daysSince / 30)} months ago`}
                  {settings.jobSearchMode && c.jobLikelihood && ` · Job: ${c.jobLikelihood}`}
                </div>
              </div>
              <div className="actions">
                <button className="primary" onClick={() => go(`coffee/new?contact=${c.id}`)}>
                  Schedule
                </button>
                <button onClick={() => void run(() => vault.ignoreSuggestion(c.id))}>Ignore</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MeetingEdit({ id }: { id: string | null }) {
  const { contacts, meetings } = useVault();
  const existing = id ? meetings.find((m) => m.id === id) : undefined;
  const [m, setM] = useState<Meeting>(
    () =>
      existing ?? {
        id: newId(),
        contactId: queryParam('contact') ?? '',
        date: today(),
        time: '',
        place: '',
        notes: '',
        done: false,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
  );
  const [filter, setFilter] = useState('');
  const { busy, error, setError, run } = useAction();
  const upd = <K extends keyof Meeting>(k: K, v: Meeting[K]) => setM((prev) => ({ ...prev, [k]: v }));

  if (id && !existing) {
    return (
      <section>
        <p>That coffee no longer exists.</p>
        <a href="#/coffee">Back to coffee</a>
      </section>
    );
  }

  const options = contacts.filter(
    (c) => c.id === m.contactId || !filter || `${c.name} ${c.company}`.toLowerCase().includes(filter.toLowerCase()),
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!m.contactId) return setError('Choose who the coffee is with.');
    const ok = await run(async () => {
      if (m.done) await vault.completeMeeting(m);
      else await vault.saveMeeting(m);
      return true;
    });
    if (ok) go('coffee');
  }

  return (
    <section>
      <div className="page-head">
        <h1>{existing ? 'Edit coffee' : 'Schedule coffee'}</h1>
        <a href="#/coffee">Back</a>
      </div>
      {contacts.length === 0 ? (
        <p>
          Add a contact first. <a href="#/contacts/new">New contact</a>
        </p>
      ) : (
        <form className="form-grid" onSubmit={save}>
          <Field label="With">
            <input
              type="search"
              placeholder="Type to filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter contacts"
            />
            <select value={m.contactId} onChange={(e) => upd('contactId', e.target.value)} required>
              <option value="">Choose a contact…</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.company ? ` (${c.company})` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input type="date" value={m.date} onChange={(e) => upd('date', e.target.value)} required />
          </Field>
          <Field label="Time (optional)">
            <input type="time" value={m.time} onChange={(e) => upd('time', e.target.value)} />
          </Field>
          <Field label="Place (optional)">
            <input value={m.place} onChange={(e) => upd('place', e.target.value)} placeholder="e.g. Longworth cafeteria" />
          </Field>
          <Field label="Notes">
            <textarea rows={4} value={m.notes} onChange={(e) => upd('notes', e.target.value)} />
          </Field>
          {existing && (
            <div className="wide">
              <Check label="This coffee happened" checked={m.done} onChange={(v) => upd('done', v)} />
            </div>
          )}
          <div className="wide">
            <ErrorText error={error} />
            <div className="actions">
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
              {existing && (
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await run(async () => {
                      await vault.deleteMeeting(m.id);
                      return true;
                    });
                    if (ok) go('coffee');
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
