import { describe, expect, it } from 'vitest';
import { filterJobs, type Job } from '../src/lib/jobs';
// @ts-expect-error plain JS module without types
import { partyFromText, partyOfEmployer, rolesOf } from '../scripts/fetch-jobs.mjs';

const senators = new Map([
  ['gillibrand', [{ first: 'kirsten e.', party: 'D' }]],
  ['sanders', [{ first: 'bernard', party: 'I' }]],
  ['scott', [{ first: 'rick', party: 'R' }, { first: 'tim', party: 'R' }]],
]);

describe('job roles', () => {
  it('recognises the roles Hill staffers look for', () => {
    expect(rolesOf('Spring 2027 Legislative Internship')).toEqual(['intern']);
    expect(rolesOf('Legislative Aide')).toEqual(['legislative-assistant']);
    expect(rolesOf('Senior Economic Policy Analyst')).toEqual(['analyst']);
    expect(rolesOf('Professional Staff Member - Defense')).toEqual(['professional-staff']);
    expect(rolesOf('Chief Clerk')).toEqual([]);
  });
});

describe('party of a hiring office', () => {
  it('uses the Senator, committee majority/minority, or the posting text', () => {
    expect(partyOfEmployer('Senator Kirsten E. Gillibrand', '', senators, 'R')).toBe('D');
    expect(partyOfEmployer('Senator Bernard Sanders', '', senators, 'R')).toBe('D'); // independent caucusing with Democrats
    expect(partyOfEmployer('Senator Tim Scott', '', senators, 'R')).toBe('R');
    expect(partyOfEmployer('Finance - Majority', '', senators, 'R')).toBe('R');
    expect(partyOfEmployer('Finance - Minority', '', senators, 'R')).toBe('D');
    expect(partyOfEmployer('Armed Services - Non-designated', '', senators, 'R')).toBe('');
    expect(partyOfEmployer('Confidential', 'A Republican Senator is seeking a Legislative Director', senators, 'R')).toBe('R');
    expect(partyFromText('U.S. Senator Jane Doe (D-NY) is hiring')).toBe('D');
  });
});

describe('job filters', () => {
  const job = (over: Partial<Job>): Job => ({
    id: Math.random().toString(),
    source: 'senate',
    title: 'Legislative Correspondent',
    org: 'Senator X',
    location: 'Washington, District of Columbia',
    remote: false,
    dc: true,
    posted: '2026-12-01',
    closes: '',
    url: '',
    summary: '',
    party: '',
    roles: ['legislative-correspondent'],
    salary: '',
    ...over,
  });
  const jobs = [
    job({ id: 'r', party: 'R' }),
    job({ id: 'd', party: 'D' }),
    job({ id: 'n', source: 'usajobs', roles: ['analyst'] }),
    job({ id: 'remote', source: 'usajobs', remote: true, dc: false, roles: ['analyst'] }),
    job({ id: 'clerk', roles: [] }),
  ];
  const base = { mode: '' as const, role: 'mine', source: 'all' as const, includeRemote: false, includeOutsideDc: false, q: '' };
  const ids = (f = {}) => filterJobs(jobs, { ...base, ...f }).map((j) => j.id);

  it('party modes keep nonpartisan jobs and drop the other party', () => {
    expect(ids({ mode: 'R' })).toEqual(['r', 'n']);
    expect(ids({ mode: 'D' })).toEqual(['d', 'n']);
  });
  it('roles, remote and source filters', () => {
    expect(ids()).toEqual(['r', 'd', 'n']);
    expect(ids({ role: 'all' })).toEqual(['r', 'd', 'n', 'clerk']);
    expect(ids({ includeRemote: true })).toContain('remote');
    expect(ids({ source: 'usajobs', role: 'analyst' })).toEqual(['n']);
  });
});
