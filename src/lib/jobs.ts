// Jobs published by scripts/fetch-jobs.mjs, plus the static links for the Jobs page.

export type Party = 'R' | 'D' | '';
export type JobsMode = '' | 'R' | 'D'; // '' = no preference

export interface Job {
  id: string;
  source: 'senate' | 'usajobs';
  title: string;
  org: string;
  location: string;
  remote: boolean;
  dc: boolean;
  posted: string;
  closes: string;
  url: string;
  summary: string;
  party: Party;
  roles: string[];
  salary: string;
}

export const ROLE_LABELS: Record<string, string> = {
  intern: 'Intern',
  'staff-assistant': 'Staff assistant',
  'research-assistant': 'Research assistant',
  analyst: 'Analyst',
  'legislative-correspondent': 'Legislative correspondent',
  'legislative-assistant': 'Legislative aide / assistant',
  'professional-staff': 'Professional staff member',
};

export async function loadJobs(): Promise<{ generatedAt: string; jobs: Job[] } | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/jobs.json`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** In a party mode, show that party's offices plus everything nonpartisan. */
export const matchesMode = (j: Job, mode: JobsMode) => !mode || !j.party || j.party === mode;

export interface JobFilter {
  mode: JobsMode;
  role: string; // 'mine' | 'all' | a role key
  source: 'all' | 'senate' | 'usajobs';
  includeRemote: boolean;
  includeOutsideDc: boolean;
  q: string;
}

export function filterJobs(jobs: Job[], f: JobFilter): Job[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return jobs.filter((j) => {
    if (!matchesMode(j, f.mode)) return false;
    if (f.source !== 'all' && j.source !== f.source) return false;
    if (f.role === 'mine' && !j.roles.length) return false;
    if (f.role !== 'mine' && f.role !== 'all' && !j.roles.includes(f.role)) return false;
    if (j.remote && !f.includeRemote) return false;
    if (!j.remote && !j.dc && !f.includeOutsideDc) return false;
    if (words.length) {
      const hay = `${j.title} ${j.org} ${j.location} ${j.summary}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export interface JobLink {
  label: string;
  url: string;
  note: string;
  party: Party; // '' = bipartisan / nonpartisan
}

export const RESUME_BANKS: JobLink[] = [
  {
    label: 'House Resume Bank',
    url: 'https://www.house.gov/employment/positions-with-members-and-committees/house-resume-bank',
    note: 'Nonpartisan, run by the House. Offices search it when hiring.',
    party: '',
  },
  {
    label: 'New Member Resume Bank',
    url: 'https://www.house.gov/employment/positions-with-members-and-committees/new-member-resume-bank',
    note: 'For offices of newly elected Members.',
    party: '',
  },
  {
    label: 'Senate Resume Bank',
    url: 'https://employment.senate.gov/resume-bank',
    note: 'Nonpartisan, run by the Senate Employment Office.',
    party: '',
  },
  {
    label: 'House GOP Jobs',
    url: 'https://cha.house.gov/house-gop-job-bank',
    note: 'House Republican leadership resume bank.',
    party: 'R',
  },
  {
    label: 'Republican Study Committee Resume Bank',
    url: 'https://rsc-pfluger.house.gov/about/rsc-resume-bank',
    note: 'For RSC member offices (not interns or district staff).',
    party: 'R',
  },
  {
    label: 'House Democratic Resume Bank',
    url: 'https://democraticwhip.house.gov/jobs',
    note: 'Official resume bank for House (and Senate) Democratic offices.',
    party: 'D',
  },
  {
    label: 'New Democrat Coalition Resume Bank',
    url: 'https://newdemocratcoalition.house.gov/resume-bank',
    note: 'For New Dem member offices.',
    party: 'D',
  },
];

export const JOB_BOARDS: JobLink[] = [
  {
    label: 'Senate Employment Bulletin',
    url: 'https://careers.employment.senate.gov/',
    note: 'Every listing is shown above; sign up there for email alerts.',
    party: '',
  },
  {
    label: 'House Employment Bulletin (email sign-up)',
    url: 'https://public.govdelivery.com/accounts/USCAOHOUSE/signup/47171',
    note: 'Weekly list of openings in Member and committee offices, sent by email.',
    party: '',
  },
  {
    label: 'House institutional jobs',
    url: 'https://www.house.gov/employment/positions-with-other-house-organizations',
    note: 'Clerk, CAO, Sergeant at Arms and other House offices.',
    party: '',
  },
  {
    label: 'USAJobs',
    url: 'https://www.usajobs.gov/search/results/?l=Washington%2C%20District%20of%20Columbia',
    note: 'All federal jobs in the DC area.',
    party: '',
  },
  {
    label: 'LinkedIn: DC policy jobs',
    url: 'https://www.linkedin.com/jobs/search/?keywords=legislative%20OR%20policy&location=Washington%2C%20District%20of%20Columbia',
    note: 'Opens a LinkedIn search (sign-in may be needed).',
    party: '',
  },
];
