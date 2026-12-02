// Download (backup / spreadsheet / phone contacts) and upload (backup / spreadsheet).
// Everything happens in the browser; files are never sent anywhere unencrypted.

import { useState } from 'react';
import { decryptBackup, encryptBackup, isEncryptedBackup, type EncryptedBackupFile } from '../lib/crypto';
import { sanitizeContact, today, type Contact, type Meeting } from '../lib/models';
import {
  FIELD_LABELS,
  contactsToCsv,
  contactsToVcf,
  guessMapping,
  parseCsv,
  rowsToContacts,
  type DuplicateMode,
  type FieldTarget,
} from '../lib/transfer';
import * as vault from '../lib/vault';
import { useVault, type BackupPayload } from '../lib/vault';
import { ErrorText, Field, PasswordInput, download, useAction } from '../ui';

const MIN_PASSPHRASE = 8;

export function ExportPanel() {
  const { contacts } = useVault();
  const [mode, setMode] = useState<'none' | 'backup' | 'csv'>('none');
  const [phrase, setPhrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState('');
  const { busy, error, setError, run } = useAction();

  async function backup() {
    if (phrase.length < MIN_PASSPHRASE) return setError(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
    if (phrase !== confirm) return setError("The passphrases don't match.");
    await run(async () => {
      const file = await encryptBackup(vault.backupPayload(), phrase);
      download(`king-of-the-hill-backup-${today()}.kothbackup`, JSON.stringify(file), 'application/json');
      await vault.markBackedUp();
      setPhrase('');
      setConfirm('');
      setMode('none');
      setDone('Backup downloaded. Keep the file and its passphrase somewhere safe.');
    });
  }

  return (
    <div className="stack">
      <div className="actions">
        <button className="primary" onClick={() => setMode('backup')}>
          Download encrypted backup
        </button>
        <button onClick={() => setMode('csv')}>Download spreadsheet (CSV)</button>
        <button
          onClick={() => download(`king-of-the-hill-contacts-${today()}.vcf`, contactsToVcf(contacts), 'text/vcard')}
          disabled={!contacts.length}
        >
          Download phone contacts (.vcf)
        </button>
      </div>
      {done && <p className="success">{done}</p>}

      {mode === 'backup' && (
        <div className="panel stack">
          <p className="small">
            Includes all contacts, notes and coffees. Choose a passphrase for this file. You'll need it to upload the
            file later, even into a new account. <strong>It can't be recovered if you forget it.</strong>
          </p>
          <Field label="Backup passphrase">
            <PasswordInput value={phrase} onChange={setPhrase} autoComplete="new-password" autoFocus />
          </Field>
          <Field label="Confirm passphrase">
            <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
          </Field>
          <ErrorText error={error} />
          <div className="actions">
            <button className="primary" disabled={busy} onClick={backup}>
              {busy ? 'Encrypting…' : 'Download'}
            </button>
            <button onClick={() => setMode('none')}>Cancel</button>
          </div>
        </div>
      )}

      {mode === 'csv' && (
        <div className="panel stack">
          <p className="notice warn small">
            A spreadsheet file is <strong>not encrypted</strong>. Anyone who gets the file can read your contacts and
            notes. Coffee history isn't included (only each contact's last coffee date).
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                download(`king-of-the-hill-contacts-${today()}.csv`, contactsToCsv(contacts), 'text/csv');
                setMode('none');
              }}
            >
              I understand, download
            </button>
            <button onClick={() => setMode('none')}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

type Stage =
  | { step: 'pick' }
  | { step: 'passphrase'; file: EncryptedBackupFile }
  | { step: 'map'; rows: string[][]; mapping: FieldTarget[] }
  | { step: 'review'; incoming: Contact[]; meetings: Meeting[]; source: string };

const MAPPABLE: FieldTarget[] = [
  'name',
  'firstName',
  'lastName',
  'title',
  'company',
  'email',
  'phone',
  'otherEmails',
  'otherPhones',
  'type',
  'reachedOut',
  'hadCoffee',
  'jobLikelihood',
  'lastCoffee',
  'notes',
  'toNotes',
  'skip',
];

export function ImportPanel() {
  const [stage, setStage] = useState<Stage>({ step: 'pick' });
  const [phrase, setPhrase] = useState('');
  const [dupMode, setDupMode] = useState<DuplicateMode>('merge');
  const [result, setResult] = useState('');
  const { busy, error, setError, run } = useAction();

  function reset() {
    setStage({ step: 'pick' });
    setPhrase('');
    setError('');
  }

  async function onFile(f: File | undefined) {
    setResult('');
    setError('');
    if (!f) return;
    if (f.size > 20_000_000) return setError('That file is too large.');
    const text = await f.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON: treat as CSV */
    }
    if (json !== null) {
      if (isEncryptedBackup(json)) return setStage({ step: 'passphrase', file: json });
      return setError("This doesn't look like a King of the Hill backup file.");
    }
    const rows = parseCsv(text);
    if (rows.length < 2) return setError('No contacts found. Is this a CSV file with a header row?');
    setStage({ step: 'map', rows, mapping: guessMapping(rows[0]) });
  }

  async function unlockBackup(file: EncryptedBackupFile) {
    await run(async () => {
      const payload = await decryptBackup<BackupPayload>(file, phrase);
      const incoming = (Array.isArray(payload.contacts) ? payload.contacts : []).map(sanitizeContact);
      const meetings = Array.isArray(payload.meetings) ? payload.meetings : [];
      setStage({ step: 'review', incoming, meetings, source: 'backup' });
    });
  }

  async function confirmImport(incoming: Contact[], meetings: Meeting[]) {
    await run(async () => {
      const plan = vault.previewImport(incoming, dupMode);
      const { meetingsAdded } = await vault.applyImport(plan, meetings);
      const parts = [`${plan.added} added`];
      if (plan.merged) parts.push(`${plan.merged} merged`);
      if (plan.replaced) parts.push(`${plan.replaced} replaced`);
      if (plan.skipped) parts.push(`${plan.skipped} skipped as duplicates`);
      if (meetingsAdded) parts.push(`${meetingsAdded} coffees restored`);
      setResult(`Done: ${parts.join(', ')}.`);
      reset();
    });
  }

  return (
    <div className="stack">
      {stage.step === 'pick' && (
        <>
          <p className="small muted">
            Upload a King of the Hill backup file, or a spreadsheet (CSV) such as a contacts export from Outlook, Gmail
            or LinkedIn. Files are read on this device.
          </p>
          <label className="file-button">
            <input
              type="file"
              accept=".kothbackup,.json,.csv,text/csv,application/json"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <span>Choose file…</span>
          </label>
        </>
      )}

      {stage.step === 'passphrase' && (
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void unlockBackup(stage.file);
          }}
        >
          <Field label="Backup passphrase">
            <PasswordInput value={phrase} onChange={setPhrase} autoComplete="off" autoFocus />
          </Field>
          <ErrorText error={error} />
          <div className="actions">
            <button className="primary" disabled={busy}>
              {busy ? 'Unlocking…' : 'Open backup'}
            </button>
            <button type="button" onClick={reset}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {stage.step === 'map' && (
        <div className="panel stack">
          <p className="small">
            Match each column to a field. Columns set to "Add to notes" are kept in the contact's notes.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Column</th>
                  <th>Example</th>
                  <th>Import as</th>
                </tr>
              </thead>
              <tbody>
                {stage.rows[0].map((h, i) => (
                  <tr key={i}>
                    <td>{h || <em>(blank)</em>}</td>
                    <td className="muted">{stage.rows.slice(1).find((r) => r[i]?.trim())?.[i]?.slice(0, 40) ?? ''}</td>
                    <td>
                      <select
                        value={stage.mapping[i]}
                        onChange={(e) => {
                          const mapping = [...stage.mapping];
                          mapping[i] = e.target.value as FieldTarget;
                          setStage({ ...stage, mapping });
                        }}
                      >
                        {MAPPABLE.map((t) => (
                          <option key={t} value={t}>
                            {FIELD_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ErrorText error={error} />
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                const m = stage.mapping;
                if (!m.includes('name') && !m.includes('firstName') && !m.includes('lastName')) {
                  return setError('Choose which column holds the name.');
                }
                const incoming = rowsToContacts(stage.rows, m);
                if (!incoming.length) return setError('No contacts found with these settings.');
                setStage({ step: 'review', incoming, meetings: [], source: 'spreadsheet' });
              }}
            >
              Next
            </button>
            <button onClick={reset}>Cancel</button>
          </div>
        </div>
      )}

      {stage.step === 'review' && (
        <ReviewImport
          incoming={stage.incoming}
          meetings={stage.meetings}
          source={stage.source}
          dupMode={dupMode}
          setDupMode={setDupMode}
          busy={busy}
          error={error}
          onConfirm={() => void confirmImport(stage.incoming, stage.meetings)}
          onCancel={reset}
        />
      )}

      {result && <p className="success">{result}</p>}
    </div>
  );
}

function ReviewImport(props: {
  incoming: Contact[];
  meetings: Meeting[];
  source: string;
  dupMode: DuplicateMode;
  setDupMode: (m: DuplicateMode) => void;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const plan = vault.previewImport(props.incoming, props.dupMode);
  const dups = plan.merged + plan.replaced + plan.skipped;
  return (
    <div className="panel stack">
      <p>
        Found <strong>{props.incoming.length}</strong> contacts in the {props.source}
        {props.meetings.length > 0 && <> and {props.meetings.length} coffees</>}.{' '}
        {dups > 0 ? (
          <>
            <strong>{dups}</strong> match contacts you already have (same email, or same name and company).
          </>
        ) : (
          'None of them are already in your contacts.'
        )}
      </p>
      {dups > 0 && (
        <fieldset className="stack">
          <legend>For matching contacts:</legend>
          {(
            [
              ['merge', 'Merge: fill in blank fields and add new notes (recommended)'],
              ['skip', 'Skip: keep what I have'],
              ['replace', 'Replace: use the uploaded version'],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="check">
              <input type="radio" name="dup" checked={props.dupMode === v} onChange={() => props.setDupMode(v)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="small muted">
        Result: {plan.added} new
        {plan.merged > 0 && `, ${plan.merged} merged`}
        {plan.replaced > 0 && `, ${plan.replaced} replaced`}
        {plan.skipped > 0 && `, ${plan.skipped} skipped`}.
      </p>
      <ErrorText error={props.error} />
      <div className="actions">
        <button className="primary" disabled={props.busy} onClick={props.onConfirm}>
          {props.busy ? 'Importing…' : 'Import'}
        </button>
        <button onClick={props.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
