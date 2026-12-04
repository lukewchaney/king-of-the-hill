# Autopilot routine (King of the Hill)

**Trigger:** the user says **"run overnight autopilot"** (King of the Hill first, then Treasure of the Dragon King) or
**"run autopilot"** while working in this repo (King of the Hill only). Claude works alone through this file, then (overnight
version) hands over to the Dragon King routine (section 6). Written 2026-12-03 at the user's request.

The user's go-ahead for the local summaries job is given by the trigger itself (it counts as "start the local summaries").

---

## 1. Start-up
1. Read `docs/PROGRESS.md` ("Waiting on the user", "Next steps", newest log entry) and `docs/LOCAL_SUMMARIES.md`.
2. `git pull --ff-only`; `git status` must be clean (no surprises). Delete a leftover `.local-summaries.STOP`.
3. Machine: ComfyUI OFF (`Invoke-WebRequest http://127.0.0.1:8188/system_stats -TimeoutSec 3` fails; if it runs, do NOT
   stop it: skip task A and go on); Ollama answers with `qwen3:14b` (`Invoke-RestMethod http://127.0.0.1:11434/api/tags`).
4. Sleep: check the power plan won't sleep the PC (`powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE`). If it would,
   keep it awake for the run with `powercfg /change standby-timeout-ac 0` and note the old value in the run notes so it is
   put back at the end (section 5).

## 2. Queue (in this order)

**A. Local AI bill summaries (GPU, the main job).**
- Window: **5 hours** (`node scripts/local-summaries.mjs --hours=5`, Bash `run_in_background`), about 2,000 bills at ~8.6 s.
  "run overnight autopilot: summaries N h" changes the window; "run autopilot: summaries all" = no window (then the Dragon
  King part does not start: the GPU stays busy ~30 h).
- While it runs, do only the CPU/web tasks B-D (no other local-LLM job, no ComfyUI). Check the log
  (`.cache/local-summaries.log`) about once an hour; a crash = read the error, fix only if obvious (one try), else note it.
- When it ends: runbook "After a run" (counts from the `end:` line, spot-check 5 random new files against the bill text,
  live flag-4 count from `data/bills-index.json`).

**B. Double editions check** (PROGRESS "Next steps"). GitHub's own schedule started firing 2026-12-03 and cron-job.org also
starts editions. Use the unauthenticated GitHub API (no gh CLI; 60 requests/hour):
`https://api.github.com/repos/lukewchaney/king-of-the-hill/actions/runs?per_page=50` and look at runs since 2026-12-03 20:00 UTC
(event `schedule` vs `workflow_dispatch`, start times). Report whether editions ran twice. **Do not change deploy.yml or
cron-job.org**: that is the user's pick (options: turn off the cron-job.org edition jobs, or remove the edition crons from
deploy.yml). Also note whether the hourly light runs exist yet (they need the user in cron-job.org).

**C. Edition health.** Fetch the live `data/updates.json` + `data/floor/live.json`: the last edition's time and label, AI
overviews present, any topic with no stories. Note the Gemini model used and any errors seen in the newest run's logs if the
API lets you read them without a token (if not, skip and say so).

**D. Backlog finish date.** From the live flag-4 count, bills left, the local run's speed and the Gemini light/edition rate,
write a short estimate of when every bill will have a summary (with and without more local runs).

**Not tonight (waiting on the user):** sign-up email, history rewrite, organization list, any visual change, any schedule
change. Never start the summaries again after the window ends.

## 3. Rules
- King of the Hill only: no other project's files or notes in this repo.
- Free services only; never print or commit keys (`.env.local` stays ignored). Local Node runs that need Gemini use
  `env -u GEMINI_API_KEY node --env-file=.env.local ...` (a different system-wide key exists).
- Commits use the repo's no-reply email (already set). Never force-push or rewrite history.
- A denied permission: note it, move on.

## 4. Stop rules
- ComfyUI starts during the run: the script pauses by itself; do not stop ComfyUI.
- The summaries job dies twice for the same reason: stop task A, write the error.
- Anything needing the user's choice: write the question in the run notes, move on.

## 5. Wrap-up (repo `SAVE_PROTOCOL.md`, all steps)
- `docs/PROGRESS.md`: dated log entry (summaries posted / held back / no text / hours / spot-check result; editions check;
  finish estimate), refresh "Waiting on the user" and "Next steps".
- Commit + push, confirm the "Test and deploy" run succeeded, spot-check the live site.
- Memory `project_king_of_the_hill.md` + its MEMORY.md line.
- Put the sleep setting back only if this run changed it **and** the Dragon King part is not following (it needs the PC
  awake too; the Dragon King wrap-up restores it then).
- Make sure no `local-summaries.mjs` / `node` process this run started is still running and Ollama is idle (frees the GPU).

## 6. Hand-over (overnight version only)
When section 5 is done, start the Dragon King routine: `C:\Users\lukew\Documents\Treasure-of-the-Dragon-King\AUTOPILOT.md`
(its section 1 start-up, then its section 9 queue). Keep the two projects' notes apart: the King of the Hill results go in
this repo and its memory file only. The morning message covers both, King of the Hill first:
(a) summaries posted / held back + live count, (b) double editions: yes/no + the choice the user needs to make,
(c) finish-date estimate, (d) anything that failed.
