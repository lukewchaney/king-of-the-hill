# Save protocol

Run this checklist whenever you save progress or end a work session on King of the Hill.
Claude: run every step in order and report the result of each one.

## 1. Check the code
- [ ] `npm test`: all tests pass.
- [ ] `npm run build`: builds with no errors.
- [ ] If screens changed this session: click through them in a demo build
      (`VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite build --outDir <tmp>` + `vite preview`).

## 2. Check for secrets before anything is pushed
- [ ] `.env.local` is still ignored by git (`git check-ignore .env.local`).
- [ ] No keys in tracked files or history: search for `sb_secret`, `service_role`, `AIza`, `AQ.`,
      the congress.gov / USAJobs / Gemini key values, and the personal email address.
- [ ] New keys went to GitHub **repository secrets** (Settings → Secrets and variables → Actions),
      never into code. Current secrets: `CONGRESS_DOT_GOV_API_KEY`, `USAJOBS_API_KEY`, `USAJOBS_EMAIL`,
      `GEMINI_API_KEY`. Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## 3. Record the state
- [ ] Update `docs/PROGRESS.md`: add a dated entry at the top of the log (what was built or changed,
      decisions the user made, anything left half-done), and refresh "Current state" and "Next steps".
- [ ] Update the status table in `README.md` if a feature changed status.

## 4. Commit and publish
- [ ] Commit with a clear message (commits use the GitHub no-reply email set for this repo).
- [ ] `git push`, then confirm the "Test and deploy" run succeeded (GitHub API or the Actions tab).
- [ ] Spot-check the live site: https://lukewchaney.github.io/king-of-the-hill/
      (`data/bills-meta.json`, `data/floor/live.json`, `data/jobs.json`, `data/updates.json` load).

## 5. Update Claude's memory
- [ ] Update the project memory file (`project_king_of_the_hill.md`) with the new state and date.
- [ ] Keep the one-line entry in `MEMORY.md` current.
- [ ] Keep this project's notes separate from other projects.

## 6. Clean up
- [ ] Stop any local preview servers (ports 4173-4176).
- [ ] Delete temporary demo builds and test screenshots that aren't needed.
- [ ] Remind the user to delete any unencrypted contact exports (CSV) they downloaded.

## 7. Report
- [ ] Tell the user: what was saved, the live link, anything waiting on them, and the next steps.
