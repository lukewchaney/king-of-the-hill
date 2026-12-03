// Data shapes. Everything here is stored encrypted (see crypto.ts / vault.ts).

export const CONTACT_TYPES = [
  'Government',
  'Foreign government',
  'Private',
  'Military',
  'Media',
  'Think tank',
  'Other',
] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

export const JOB_LIKELIHOODS = ['No', 'Unlikely', 'Unsure', 'Likely', 'Yes'] as const;
export type JobLikelihood = (typeof JOB_LIKELIHOODS)[number];

export interface Contact {
  id: string;
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  /** Additional email addresses beyond the main one. */
  otherEmails: string[];
  /** Additional phone numbers beyond the main one. */
  otherPhones: string[];
  type: ContactType | '';
  reachedOut: boolean;
  hadCoffee: boolean;
  notes: string;
  jobLikelihood: JobLikelihood | '';
  /** Most recent coffee meeting, YYYY-MM-DD, or '' */
  lastCoffee: string;
  /** Date "ignore" was pressed on a coffee suggestion, YYYY-MM-DD, or '' */
  coffeeIgnoredOn: string;
  createdAt: string;
  updatedAt: string;
}

export interface Meeting {
  id: string;
  contactId: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM or '' */
  time: string;
  place: string;
  notes: string;
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Settings {
  jobSearchMode: boolean;
  backupReminder: boolean;
  /** ISO timestamp of the last backup download, or '' */
  lastBackupAt: string;
  /** ISO timestamp of the last time the backup reminder was dismissed, or '' */
  backupDismissedAt: string;
  /** 0 = never */
  autoLockMinutes: number;
  /** Jobs page party preference: '' = no preference */
  jobsMode: '' | 'R' | 'D';
  /** Updates tab: topic keys the user follows */
  topics: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  jobSearchMode: false,
  backupReminder: true,
  lastBackupAt: '',
  backupDismissedAt: '',
  autoLockMinutes: 0,
  jobsMode: '',
  topics: [],
};

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Local date as YYYY-MM-DD. */
export function today(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function blankContact(): Contact {
  const t = nowIso();
  return {
    id: newId(),
    name: '',
    title: '',
    company: '',
    email: '',
    phone: '',
    otherEmails: [],
    otherPhones: [],
    type: '',
    reachedOut: false,
    hadCoffee: false,
    notes: '',
    jobLikelihood: '',
    lastCoffee: '',
    coffeeIgnoredOn: '',
    createdAt: t,
    updatedAt: t,
  };
}

/** Coerce anything (e.g. from an imported file) into a valid Contact. */
export function sanitizeContact(x: Partial<Contact>): Contact {
  const c = blankContact();
  const str = (v: unknown, max = 5000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const list = (v: unknown, max: number) =>
    Array.isArray(v)
      ? v
          .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
          .map((s) => s.trim().slice(0, max))
          .slice(0, 20)
      : [];
  return {
    id: typeof x.id === 'string' && x.id ? x.id : c.id,
    name: str(x.name, 200),
    title: str(x.title, 200),
    company: str(x.company, 200),
    email: str(x.email, 320),
    phone: str(x.phone, 50),
    otherEmails: list(x.otherEmails, 320),
    otherPhones: list(x.otherPhones, 50),
    type: (CONTACT_TYPES as readonly string[]).includes(x.type as string) ? (x.type as ContactType) : '',
    reachedOut: x.reachedOut === true,
    hadCoffee: x.hadCoffee === true,
    notes: str(x.notes, 20000),
    jobLikelihood: (JOB_LIKELIHOODS as readonly string[]).includes(x.jobLikelihood as string)
      ? (x.jobLikelihood as JobLikelihood)
      : '',
    lastCoffee: date(x.lastCoffee),
    coffeeIgnoredOn: date(x.coffeeIgnoredOn),
    createdAt: str(x.createdAt, 40) || c.createdAt,
    updatedAt: str(x.updatedAt, 40) || c.updatedAt,
  };
}

export function sanitizeMeeting(x: Partial<Meeting>): Meeting | null {
  if (typeof x.contactId !== 'string' || typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) {
    return null;
  }
  const t = nowIso();
  const str = (v: unknown, max = 5000) => (typeof v === 'string' ? v.slice(0, max) : '');
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId(),
    contactId: x.contactId,
    date: x.date,
    time: typeof x.time === 'string' && /^\d{2}:\d{2}$/.test(x.time) ? x.time : '',
    place: str(x.place, 300),
    notes: str(x.notes),
    done: x.done === true,
    createdAt: str(x.createdAt, 40) || t,
    updatedAt: str(x.updatedAt, 40) || t,
  };
}
