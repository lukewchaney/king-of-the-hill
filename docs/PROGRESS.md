# King of the Hill: progress

Live site: https://lukewchaney.github.io/king-of-the-hill/
Repo: https://github.com/lukewchaney/king-of-the-hill (public)
How to save a session: see `SAVE_PROTOCOL.md`.

## Current state (2026-12-04)

All six tabs from the original plan are built and live.

| Tab | What it does | Data source / schedule |
|---|---|---|
| Updates (home) | Pick topics (28: policy areas, conflicts, 8 world regions). Morning / afternoon / evening editions with an AI overview per topic, a one-line AI summary per story, related bills. Edition badge right under the "Updates" heading (sunrise / sun / moon icons); if the data has no edition, the app works it out from the update time. | ~50 outlet RSS feeds, sorted by keywords (`scripts/topics.mjs`). Editions at 9am, 12pm, 6pm ET. AI: Gemini free tier. |
| Floor | C-SPAN / C-SPAN2 live links, House + Senate status, today's House topics and full floor log, "This day in Congress" (Daily Digest, any day back to Jan 2025) with C-SPAN video links. | House Clerk floor XML, senate.gov, GovInfo Congressional Record. Every 30 min on weekdays. |
| Bills | All ~20k bills of the 119th Congress; search (title, "HR 1234" or a bare number), filters (chamber, type, became law, summary type), CRS / Official (committee report "Purpose and Summary") / AI summaries. | congress.gov API + GovInfo. Full refresh with each edition run. AI summaries for EVERY bill without one (Gemini backlog in every run; local qwen3:14b job for the big backlog, see docs/LOCAL_SUMMARIES.md). Bill page names the AI model. |
| Jobs | Senate Employment Bulletin (all listings, party detected) + USAJobs DC roles; No preference / Republican / Democrat modes; role filters; resume banks and job board links. | Senate bulletin sitemap + listing pages, USAJobs API. Every 30 min on weekdays. |
| Contacts | Encrypted contact cards (extra emails/phones, Other type), search incl. notes, sorts incl. likelihood of job. CSV / vCard / encrypted backup export, CSV / backup import with column matching and duplicate merge. | User data, end-to-end encrypted in Supabase. |
| Coffee | Schedule coffees, suggestions after 3+ months, ignore, job search mode. | User data (encrypted). |

Accounts: Supabase email + password. The real password never leaves the device (PBKDF2 then HKDF into
an auth password + a key-wrapping key); all user data is AES-GCM encrypted in the browser; recovery
code for forgotten passwords. Settings (topics, job mode, etc.) are encrypted too.

Runs: GitHub's own cron schedules did not fire until 2026-12-03 20:59 UTC (first scheduled run). cron-job.org also starts the workflow through the API
(workflow_dispatch, fine-grained token for this repo only, expires 2027-12-03): editions at 9am / 12pm / 6pm ET
(body `{"ref":"main"}`), optional hourly light runs (body `{"ref":"main","inputs":{"mode":"light"}}`: floor + jobs +
8 min of AI bill backlog, no edition).

Look: Capitol marble colours (slate blue, brass, cool grey) + Source Serif 4 headings / Source Sans 3 text, fonts
bundled (no Google requests). Back returns to the previous screen at the same scroll spot. Backup reminder every
3 months, Dismiss saved in settings.

Infrastructure (all free): GitHub Pages (site), GitHub Actions (data jobs, `.github/workflows/deploy.yml`),
Supabase free tier (auth + encrypted data), Gemini free tier (summaries), congress.gov / GovInfo / USAJobs
keys. Data between runs is kept in the Actions cache (`public/data` + `.cache`).

## Decided 2026-12-04
- **Gemini is kept for the editions** (user: "use gemini summaries for the updates only ... until all of the bills in the backlog
  have summaries"). scripts/fetch-updates.mjs: while more than GEMINI_BACKLOG_UNDER (300) bills have no summary at all, the
  in-between --backfill runs skip Gemini and the edition run only summarizes the bills in today's topics; the backlog is the local
  job's (scripts/local-summaries.mjs). Under 300 left, Gemini helps with the backlog again by itself. Check after the next 6 pm
  edition that all topics have AI text.

## Waiting on the user
- **Hourly light run in cron-job.org** (copy the edition job; schedule :30 past every hour; body
  `{"ref":"main","inputs":{"mode":"light"}}`). Also makes the Floor tab refresh more than 3 times a day.
- **Local summaries backlog: DONE 2026-12-10** (queue run to the end; 115 held back by the check + 71 with no text yet are
  left, under GEMINI_BACKLOG_UNDER, so Gemini takes them on again by itself). New bills: say "start the local summaries"
  for a short run if they pile up. Skill `koth-local-summaries`, runbook `docs/LOCAL_SUMMARIES.md`.
- **Sign-up emails for other people:** Supabase's built-in sender only emails project team members.
  Gmail SMTP with an app password was blocked by Google ("couldn't verify it's you"); Brevo asks for a
  postal address. Options: turn off "Confirm email" (then no password-reset emails), retry the Gmail app
  password later from a usual device, or Brevo with a P.O. box.
- Optional: rewrite the first 2 commits to remove the personal email from history.
- Optional: list of organizations (think tanks, firms) to add to Jobs.

## Next steps (ideas)
- GitHub schedules now fire too: check 2026-12-04 whether editions run twice (GitHub schedule + cron-job.org); if so, turn off the
  cron-job.org edition jobs (or remove the edition crons from deploy.yml).
- After the first full day of light runs: count AI-summary bills on the live site and give the user a finish date.
- After a local summaries run: spot-check posted summaries, report counts (runbook "After a run").
- Watch the first AI editions in production (quality, free-tier limits); adjust prompts if needed.
- If email stays off: adjust the "Forgot password" link to explain resets need the recovery code.
- House Member/committee jobs (only a weekly emailed PDF today) and the newer House career site.
- Smarter topic sorting with Gemini (keyword sorting occasionally misfiles stories).

## Decisions made by the user
- Free everything; Supabase + GitHub Pages; end-to-end encryption with recovery code; import/export.
- Repo made public (needed for free Pages; no secrets in it).
- Project email (lukeprojectinquiries@gmail.com) for USAJobs instead of the personal one.
- Contact types: Government, Foreign government, Private, Military, Media, Think tank, Other.
  Job likelihood: No, Unlikely, Unsure, Likely, Yes ("unknown" maps to Unsure).
- Updates: 3 editions (9am, 12pm, 6pm ET), AI summaries on every edition, no Refresh button.
  Edition icons: Style A (filled color), stars the same blue as the moon.
- App icon: the Capitol, central section only, navy gradient.
- 2026-12-03: every bill should have a summary (official, CRS, or AI); local model allowed for the backlog with a
  double check before posting. Look: Capitol marble + font 3 (Source Serif 4 / Source Sans 3). Backup reminder
  every 3 months, gone until Dismiss is clicked. Schedule stays 9 / 12 / 6.

## Log

### 2026-12-20 afternoon: summaries run again (user: "Run them again")
- Local run: 5 posted (d35efc1), 322 still have no published text.
- Gemini check: all 244 remaining held-back drafts checked, 242 accepted, 2 rejected; flash-lite daily limit hit near the end,
  finished on gemini-3.1-flash-lite. Spot-check 3: accurate. Found progress sentences ("was introduced by ... referred to the
  Committee") in 4 files; a scripted cleanup cut sentences at "Ms."/"S. Res.", so those 4 were deleted and redone by Gemini
  (sres-384 now has a summary from elsewhere, so it was skipped). Held-back backlog is now empty except the 5 rejected.

### 2026-12-19 evening: local summaries + Gemini checks the held-back drafts
- Live site before: 1,367 of 20,962 bills had no summary (820 held back by the local check, 467 new since 12-10, 80 older);
  none were written-but-unposted.
- Local run (user: "start the local summaries"): 212 posted, 15 failed the check, 38 rewritten once, 320 no text yet, 0.62 h
  (commit 13baf92).
- NEW scripts/gemini-check-held.mjs (user: "have Gemini check summaries until the limit is reached"): Gemini reads the bill
  text, the held-back qwen draft and the problems the local check found, returns a corrected summary or rejects the bill;
  every number must appear in the bill text. Output data/gemini-checked-bills/ (+ _rejected.json); merge-local-summaries.mjs
  now publishes that folder too. Bill page model label: "<gemini model> (checked and corrected a qwen3:14b draft)".
  Run: 595 checked, 585 accepted, 3 rejected, 7 errors (not JSON / timeout), daily free limit reached after 65 min;
  222 held-back bills left. Spot-check of 7 (3 test + 4 random): all match the bill text.
- Next: run `env -u GEMINI_API_KEY node --env-file=.env.local scripts/gemini-check-held.mjs` again after the daily
  limit resets (midnight Pacific) for the last ~222 + the 15 new held-back bills; the 320 no-text bills need another local run
  once their text is published. Uses the same Gemini free allowance as the editions.

### 2026-12-11 (overnight, ~23:30 ET 12-10; user: run bill summaries for KOTH overnight)
- Local summaries `--hours=4` on the new bills + the held-back ones: ended by itself after 0.13 h (queue empty):
  57 posted (push ba40fe1), 4 failed the check, 6 needed a rewrite, 83 have no text yet.
- Spot-check of 5 (119-hr-11073, hr-11263, hr-11281, s-1101, s-5869) against GovInfo text: 4 accurate; hr-11073 added
  "effective for taxable years beginning after enactment" (the bill only says property whose construction begins after
  enactment): sentence removed by hand.

### 2026-12-10 (overnight, 23:10-02:39 ET; user: run the remaining summaries that night)
- Local summaries, no limit, all 1,416 bills left in the queue: 1,230 posted (last push ada3020), 115 failed the check
  twice -> left for Gemini, 273 needed one rewrite, 71 no text yet; 3.48 h, ~9 s/bill. Ran to the end of the queue.
- Spot-check of 5 against GovInfo: hr-1462 (no offshore-wind credits in inland/coastal waters, secs. 48 + 45) OK;
  hr-2363 (HHS health-data system access limits, "DOGE POUND Act") OK; hr-2500 (liability when a former commercial
  vessel sold for recreational use sinks) OK; hjres-73 (ends the 1 Feb 2025 emergency, EO 14194) right, but ends with
  two filler sentences; hr-1164 (FEMA: no denial notice while an insurance claim is pending) matches the title, but
  GovInfo returned no text that morning, so it was not checked against the text.
- Live flag-4 count after the run: 11,666. Left of the local backlog: the 115 held back (Gemini) + 71 with no text yet.

### 2026-12-09 (overnight, 00:24-01:32 ET; CUT SHORT by a Windows auto-update reboot at 01:32)
- Local summaries for 1,870 bills (--hours=8.594): 475 done before the reboot (444 posted, 31 failed the check
  twice -> left for Gemini, 96 rewritten once, 45 no text yet), 8.1 s/bill. 300 went out in the run's own posts; the 152
  left on disk + the flagged file were committed next morning (6d14f77). ~1,395 bills left; user: run them the next night.

### 2026-12-08 (overnight, 00:54-08:49 ET; user: "continue to run bill summaries with the remaining time. Run this until 9am")
- Local summaries, 7.9 h (GPU shared with another render job until ~06:15): 2,013 posted (last push f6b8838),
  192 held back by the check, 423 needed one rewrite, 43 no text yet; ~18 s/bill.
- Spot-check of 5: hr-3177 (FEMA: Stafford Act sec. 406/428 project work by state-licensed professionals) OK; s-1621
  (HUD mission / fair housing) OK; s-1619 (OMB disaster-assistance reporting subpage on the FFATA site) OK; s-1629
  (Medicare site-neutral payment, sec. 1834) OK; hr-3219 (adaptive sports: drops the 1-year-after-separation limit) OK.
- Live flag-4 count after the run: 9,220 (the last pushes arrive with the next GitHub runs). Roughly 2,100 bills are left.

### 2026-12-07 (midday, 11:39-13:40 ET; user: "continue running summaries for the next two hours")
- Local summaries, 2 h: 747 posted (last push 3b9cece), 57 held back by the check, 150 needed one rewrite, 52 no text
  yet; ~9 s/bill (a stretch of short bills; GovInfo-first text fetch).
- Spot-check against GovInfo: hr-4018 (seabed minerals: expedited licences/permits, mapping plan) OK; hr-4942 (quantum
  readiness reports, initial within 1 year) OK; hr-5092 (repeals Home Rule Act sec. 740, President's emergency
  control of DC police) OK; s-2676 was correctly held back by the check (stated an intent not in the text).
- Live flag-4 count after the run: 8,774 (the last 147 arrive with the next GitHub run). Roughly 4,100 bills are left.

### 2026-12-07 (overnight, 22:27-08:58 ET; user: "continue running bill summaries overnight")
- 21:25-22:27 first try: 26 posted at ~141 s/bill (congress.gov hung on about every second request, 30 s each even
  with the GovInfo backup). Fix eb27bd2: GovInfo FIRST, congress.gov only when GovInfo has no text, and a quick skip
  (no 4-minute retries) when both fail.
- Main run 10.5 h: 1,303 posted (last push c164c4d), 92 held back by the check, 262 needed one rewrite, 52 no text
  yet; ~26.5 s/bill.
- Spot-check of 5 against GovInfo: hr-5556 (ticket agents refund within 7 days of getting the airline's funds) OK;
  hres-943 (rule for H.J.Res. 117, July 30 2025 emergency) OK; hr-6406 (childcare grants, $10M) OK; s-3275 (humanoid
  robots, SecDef waiver) OK; hr-6010 one wrong sentence ("maximum percentage from 400% to 600%") fixed by hand: premium
  shares 0 to 8.5 percent, credit available up to 600 percent of the poverty line.
- Live flag-4 count after the run: 7,185 (the last 103 arrive with the next GitHub run). Roughly 4,950 bills are left.

### 2026-12-06 (evening, 18:12-21:25 ET; user: "until 10pm", then "continue running bill summaries overnight")
- Local summaries: 96 posted (push 8809614), 12 held back, 30 needed one rewrite, 63 no text yet; ~99 s/bill because
  congress.gov timed out again (12+ bills skipped after ~4 min each). Stopped early to add a fix and restart overnight.
- FIX scripts/local-summaries.mjs: when congress.gov does not answer, the bill text now comes from GovInfo's link
  service (https://www.govinfo.gov/link/bills/119/<type>/<num>?link-type=html -> newest text; version + date read
  from the text header). Tested on hr-6728, s-3480, hr-7690, hres-954, hr-1.

### 2026-12-06 (day, 10:48-15:27 ET; user: "continue running bill summaries until 4pm", then "pause the task for now")
- Local summaries, paused by the user after 4.65 h: 114 posted (push 3f66e28), 15 held back by the check, 22 needed one
  rewrite, 60 no text yet. Very slow (~130 s/bill): the congress.gov bill-text API stopped answering (requests time out
  at 30-40 s; 15 bills skipped after ~4 min of retries each) while the GPU sat idle. Spot-checked later (hr-6773, hr-6830, hr-6897, s-3531): all accurate vs GovInfo.
  Possible fix if it continues: fetch the text from GovInfo directly when congress.gov times out.

### 2026-12-06 (overnight, 00:24-08:58 ET; user: "do bill summaries overnight (until 9am)")
- Local summaries, 8.55 h window: 1,115 posted (last push ce6de5e), 101 held back by the check (left for Gemini),
  227 needed one rewrite, 63 no text yet. Speed ~25 s/bill overall (first 25 bills 62 s/bill, then faster). The GPU
  had only Ollama on it the whole time (99 %, 14.5 GB), so the afternoon slowness was NOT another program: speed
  follows bill length (long bills 60-80 s, short ones ~20 s; the morning run had a stretch of short bills).
- Spot-check of 5 against GovInfo text: hjres-136 (Democracy Day proclamation) OK; hr-6991 (10 % / 15 % duties,
  President may reduce after consulting Ways and Means / Finance) OK; hr-7309 (reentry resource guide grants) OK;
  s-3710 (SOAR Act) OK except it says grants are "extended to 5 years" when they were already 5 years and the bill
  adds a 5-year renewal (fixed by hand); hr-7690 (Upward Bound stipends) OK (the veterans' $300 cap is right; the
  FY2027 raises $60->$180, $300->$900, $40->$120 were missing and were added by hand).
- Live flag-4 count after the run: 5,841 (the last 215 arrive with the next GitHub run). Roughly 6,600 bills are left.

### 2026-12-05 (afternoon, 13:55-16:59 ET; user: "continue with bill summaries until 5pm today")
- Local summaries, 3.05 h window: only 182 posted (push b4205bd), 15 held back by the check, 42 needed one rewrite,
  63 no text yet (2 congress.gov HTTP 599 skips). SLOW: ~54 s/bill vs ~8.4 s/bill in the morning run. Nothing else was
  on the GPU when checked after the run (Ollama unloaded, 632 MiB used), so the cause is unknown; something else was
  probably using the GPU during the window. Check speed in the log early in the next run.
- Spot-check of 5 (s-3985, hr-7819, s-3969, hres-1108, hr-7822): all read correctly; checked against GovInfo text for
  hr-7822 ($5M paid / $10M revenue thresholds), hr-7819 (Jan 6 2026 deal; briefing 30 days after the audit), s-3985
  (search and rescue, safety, invasive species fees).
- Live flag-4 count after the run: 5,653 (the last 182 arrive with the next GitHub run). Roughly 7,750 bills are left.

### 2026-12-05 (morning, 04:24-10:24 ET; user: "work on bill summaries ... until 10:30 am")
- Local summaries, 6 h window, GPU to itself (~8.4 s/bill): 2,390 posted (last push b86ea07), 184 held back by the check
  (left for Gemini; data/local-ai-bills-flagged.json now lists 367), 460 needed one rewrite, 61 no text yet. 10,499 bills
  were left at the start, so roughly 8,000 are left now (about 22 more hours of local runs).
- Spot-check of 5 (hr-6834, s-4108, s-4113, hr-9301, s-4560): all read correctly; numbers checked against the GovInfo text
  (EFAP grants $15M -> $25M; VA burial $2,000 -> $3,000 + CPI adjustment; S. 4113 = AI Guardrails Act, nuclear + waiver
  clauses present).
- Live flag-4 count right after the run: 5,370 (the last 290 arrive with the next GitHub run). data/local-ai-bills: 4,736 files.

### 2026-12-04 (evening, 17:31-18:30 ET; user: "write bill summaries ... at 6:30 finish up the task you're on and then stop")
- Local summaries, 1 h window (shared the GPU with a Blender render job, so ~25 s/bill instead of ~9): 132 posted (commit
  c0cf944), 6 held back by the check (left for Gemini), 20 needed one rewrite, 78 no text yet. 10,614 bills were left at the
  start. Spot-check of 5 (hr-9411, hr-9407, s-5819, hr-9443, hr-9204): match their bills (hr-9443 = Saving FACE Act, the
  summary's "removes abortion-access protections, keeps church protections" fits the title).

### 2026-12-04 (day: save protocol)
- User decision: Gemini only for the editions until the bill backlog has summaries -> built (commit ee9f5f6, see "Decided").
  npm test 43/43, build OK, deploy runs since then succeeded.
- First edition after the change (10 am re-run, generated 15:05 UTC): AI overviews on 23 of 28 topics (was 4 of 28 at 6 pm
  yesterday). Still missing: the LAST five topics in the list (western-europe, eastern-europe, middle-east, africa, asia; 5-8
  stories each), so the Updates step probably ran out of its AI time budget (AI_BUDGET_MIN 15) or hit the daily quota part-way.
  Run logs not read (log download was denied on 2026-12-04). Watch the 6 pm edition; if the tail is still missing, the fix is
  a bigger budget for the edition run or summarizing the topics in a different order.

### 2026-12-04 (overnight autopilot, 23:17-03:30 ET; user: "run for 8 hours, split between each project")
- Local summaries, 4 h window: 1,439 posted, 115 held back by the check (left for Gemini), 288 needed one rewrite, 62 no text
  yet; 9.3 s/bill (a little slower than the first run's 8.6). Spot-check of 5 (hr-9974, sres-863, sres-826, s-3929, hres-1439):
  every key fact/number found in the bill text. Live flag-4 count 2,425 right after (the last 239 arrive with run #50).
  Bills with no summary of any kind: 11,293 live (~11,050 after #50).
- Double editions: NOT seen yet. The 6 pm ET edition (23:00 UTC) was started once (cron-job.org dispatch #35); GitHub's 22:00/23:00
  UTC edition crons did not fire. GitHub's schedule now fires the floor crons (20:59, 01:08, 07:13, 08:14 UTC, late as usual).
  Re-check after the 9 am edition (13:00/14:00 UTC); if both start it, the user picks which one to turn off.
- PROBLEM found: the 6 pm edition has AI overviews + story summaries for only the FIRST 4 of 28 topics (32 of 196 stories).
  The pattern (stops cleanly after topic 4, story summaries too) fits Gemini's free DAILY limit running out: the bill backlog in
  light/edition runs spends the day's requests, and the edition's topic stage comes after. Not confirmed from the run log
  (reading the logs needs a GitHub token; the autopilot was not allowed to use the stored login). Proposed fix (user's call):
  keep a daily reserve for the editions (e.g. the bill backlog stops after N Gemini requests a day, or only runs in the morning
  edition), since the local model now does the backlog anyway.
- Finish estimate: local runs do ~360-390 bills/hour -> ~11,000 left = about 29-31 more hours (e.g. four more 8-hour nights,
  or one long weekend run). Gemini alone added almost nothing overnight (no light runs at night; daily limit), so without
  local runs the backlog would take months.

- GitHub never ran the scheduled jobs (zero scheduled runs since the repo was made). The user set up cron-job.org to start the
  workflow (workflow_dispatch API, fine-grained token for this repo, Actions read/write, expires 2027-12-03) at 9 am, 12 pm and
  6 pm Eastern. A manual-style run also does the full bill refresh (~10 min).
- The first such run hit the 25-minute limit in the Updates step (Gemini waits with no timeout), so the old edition stayed up.
  Fix: the edition is saved before the AI step and after each AI stage; AI work stops after 15 minutes (AI_BUDGET_MIN);
  Gemini and bill-text requests time out (60 s / 30 s).
- Open: floor refreshes every 30 minutes still don't run (the cron-job only starts editions); an 'edition only' mode was offered.
- Later (user): Back from a bill opened on Updates now returns to Updates at the same scroll spot (router keeps a scroll
  position per history entry; Back = history.back() when there is an earlier app screen, else the Bills tab). Same for Bills/Floor.
- Every bill gets a summary: the AI bill job now works through the whole backlog (13,640 bills had none), topic bills first,
  then newest action first, until the time budget or Gemini's DAILY free limit (stops cleanly). Bills with no text yet are
  retried after 3 days (.cache/ai-bills-notext.json).
- New workflow_dispatch input mode=light: floor + jobs refresh + 8 min of bill backlog, no edition, no full bill refresh.
  For cron-job.org: body {"ref":"main","inputs":{"mode":"light"}} at :30 past each hour (away from the :00 editions:
  a newer pending run in the 'pages' group cancels an older PENDING one).
- Backup reminder: every 3 months (from the later of last backup / last Dismiss), stays until Dismiss or backup; Dismiss is
  saved in the encrypted settings (backupDismissedAt), so it survives reloads and other devices.
- Colour + font samples artifact for the user: https://claude.ai/artifact/WVvr2SdgMS4eSfKSrwmygV -> user picked Capitol marble + font 3 (Source Serif 4 headings, Source Sans 3 text), applied: fonts bundled via
  @fontsource-variable (no Google requests); theme-color #2c3e57. First light run: 69 AI bill summaries in 8 min (26 -> 95).
- Local AI summaries for the backlog BUILT (scripts/local-summaries.mjs, runbook docs/LOCAL_SUMMARIES.md, skill
  koth-local-summaries): Ollama qwen3:14b writes + double-checks (numbers in text, rule checks, model re-check, one
  rewrite) and posts via data/local-ai-bills (merged into the cache by scripts/merge-local-summaries.mjs in every run).
  20-bill test: 18 posted, 2 held back, ~8 s/bill -> ~30 h for the backlog. Waiting for the user to say start.
- First real local run (user asked, 2 h, 22:06-00:06 UTC): 775 posted, 62 held back by the check (left for Gemini),
  159 needed one rewrite, 61 had no text yet; ~8.6 s/bill. Spot-check of 5 (119-hr-10674, sres-958, hjres-218,
  hr-10571, hr-10580) against bill text: all accurate, numbers all in the text; one imprecision (hjres-218 effective
  date "one year after ratification" vs "one year after the first January 1 following ratification"). Live flag-4
  count 1,004 right after the run (the last 175 arrive with the next GitHub run). ~12,500 bills left.

### 2026-12-02 (late evening)
- Explained mobile install (Safari Share -> Add to Home Screen; Android Chrome -> Install app).
- Updates: edition badge moved under the heading at the user's request; added a client fallback
  (`editionFor` in `src/components/EditionIcon.tsx`) because the live updates.json had no `edition` field.
- Found no scheduled Actions runs have happened yet (see Next steps).

### 2026-12-02
- Project started from the user's plan PDF. Built accounts + encryption, Contacts, Coffee, import/export,
  privacy policy draft, PWA, GitHub Pages deploy, Supabase setup (with the user).
- Capitol app icon (several rounds from a reference photo).
- Bills tab: daily job for all bills + CRS summaries; bare-number search; committee-report "Official"
  summaries (~800 bills); summary-type tags and filter.
- Floor tab: House floor log, Senate status, Daily Digest by day, C-SPAN links; data kept between runs,
  floor refresh every 30 min.
- Jobs tab: Senate bulletin + USAJobs, party modes, resume banks box.
- Updates tab: topics, news feeds, related bills; then 3 daily editions with Gemini AI summaries
  (flash-lite model; full flash models were overloaded) and edition badge icons.
- User imported 147 contacts converted from their spreadsheet.
- Supabase custom SMTP attempt (Gmail) blocked by Google sign-in verification; email confirmation still
  limited to team members.
