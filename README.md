# King of the Hill

An installable web app for Capitol Hill staffers: daily news on chosen topics, live
floor updates, a bill browser with summaries, a jobs board, and a contacts and
coffee-meeting tracker.

Live site (after setup): https://lukewchaney.github.io/king-of-the-hill/

## Status

All six tabs are built and live. Details, decisions and next steps: `docs/PROGRESS.md`.
Saving a work session: `SAVE_PROTOCOL.md`.

| Feature | State |
|---|---|
| Accounts (sign up, sign in, stay signed in, forgot password, delete account) | Built |
| End-to-end encryption of all saved data, recovery code | Built |
| Contacts tracker (extra emails/phones, search incl. notes, sorts and filters) | Built |
| Coffee tracker (schedule, 3+ month suggestions, ignore, job search mode) | Built |
| Backup / transfer (encrypted backup, CSV, .vcf; CSV import with column matching and duplicates) | Built |
| Updates (3 editions a day, 9am / 12pm / 6pm ET, AI summaries) | Built |
| Floor (C-SPAN links, House floor log, Senate status, Daily Digest by day) | Built |
| Bills (all bills, CRS / committee-report / AI summaries; AI for every bill: Gemini + local backlog job) | Built |
| Jobs (Senate bulletin, USAJobs, party modes, resume banks) | Built |

## How data is stored

- **Website:** static files on GitHub Pages, installable to a phone or computer home screen (PWA).
- **Accounts and data:** [Supabase](https://supabase.com) (free tier): login plus a Postgres database.
- **Encryption:** every contact, coffee and setting is encrypted in the browser
  (AES-256-GCM) before upload. The server only stores encrypted blobs.
  - The password is stretched (PBKDF2-SHA256, 600,000 rounds) into two values: one
    is sent to Supabase as the login password (the real password never leaves the
    device), the other unlocks the user's data key.
  - The data key is also locked with a one-time **recovery code** shown at sign-up.
    Forgot password + recovery code = data kept. Without the code, the data can't
    be recovered by anyone.
  - Row-level security: each account can only touch its own rows.
  - Strict Content Security Policy: only the app's own scripts run; the page can
    only talk to itself and Supabase. No analytics or third-party scripts.
- Code: `src/lib/crypto.ts` (encryption), `src/lib/vault.ts` (state and actions),
  `src/lib/backend.ts` (the only code that talks to the server),
  `supabase/migrations/001_init.sql` (database tables and rules).

Without Supabase settings the app runs in **demo mode**: everything works, but
nothing is saved after the tab closes.

## One-time setup

### 1. Supabase (free)
1. Create an account at supabase.com and a **new project** (region: East US).
2. **SQL Editor → New query**: paste all of `supabase/migrations/001_init.sql` and press **Run**.
3. **Authentication → URL Configuration**:
   - Site URL: `https://lukewchaney.github.io/king-of-the-hill/`
   - Redirect URLs: add `https://lukewchaney.github.io/king-of-the-hill/**` and `http://localhost:5173/**`
4. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key**
   (both are safe to make public; never use the `service_role` / secret key in the app).

Note: Supabase's built-in email sender only allows a few emails per hour. That's
fine for a handful of users; for more, add a free SMTP provider under
Authentication → Emails → SMTP settings.

### 2. GitHub
1. Repo **Settings → Pages → Source: GitHub Actions**.
2. Repo **Settings → Secrets and variables → Actions → Variables** tab, add:
   - `VITE_SUPABASE_URL` = the Project URL
   - `VITE_SUPABASE_ANON_KEY` = the anon / publishable key
3. **Actions → Test and deploy → Run workflow** (or push to `main`).

## Development

```sh
npm install
cp .env.example .env.local   # optional: fill in Supabase values, or leave out for demo mode
npm run dev                  # http://localhost:5173/king-of-the-hill/
npm test                     # unit tests (encryption, CSV, coffee suggestions, duplicates)
npm run build
```

Data jobs (need the keys in `.env.local`, which git ignores):

```sh
node --env-file=.env.local scripts/fetch-bills.mjs     # bills, CRS + committee-report summaries (~15 min)
node --env-file=.env.local scripts/fetch-floor.mjs     # floor activity + Daily Digests
node --env-file=.env.local scripts/fetch-jobs.mjs      # Senate bulletin + USAJobs
node --env-file=.env.local scripts/fetch-updates.mjs   # an Updates edition with AI summaries
```

If the computer has a system-wide `GEMINI_API_KEY` for another project, it wins over `.env.local`;
run with `env -u GEMINI_API_KEY node --env-file=.env.local ...` so this project's key is used.
