# Local AI bill summaries (runbook)

The user's PC writes AI summaries for the bill backlog with the local model (Ollama, `qwen3:14b`), double-checks
each one, and posts them through the repo. Gemini keeps doing the editions and new bills every day; this clears the
backlog (bills with no CRS, official or AI summary) without Gemini's free daily limit.

**Start it when the user says so** ("start the local summaries", "run the bill summaries", or an autopilot window).
It runs for hours and uses the GPU, so never start it unprompted.

## Before starting

1. ComfyUI must be OFF: `Invoke-WebRequest http://127.0.0.1:8188/system_stats` should fail. (The script also checks
   before every bill and waits, freeing the GPU, if ComfyUI starts.) Don't run other local-LLM jobs at the same time.
2. Ollama answers: `Invoke-RestMethod http://127.0.0.1:11434/api/tags` lists `qwen3:14b`.
3. `.env.local` has `CONGRESS_API_KEY` (it does; never print it).
4. `git status` in the repo: the script commits only `data/local-ai-bills*`, but the push needs the branch to be clean
   of unpushed surprises. Pull first: `git pull --ff-only`.
5. The PC must stay awake: set Windows sleep to Never for the run (Settings > System > Power), or keep it plugged in
   with sleep off.

## Run

From the repo (`Documents/king-of-the-hill`), in the background:

```
node scripts/local-summaries.mjs                # everything (about 30 h for ~13,500 bills at ~8 s each)
node scripts/local-summaries.mjs --hours=10     # a fixed window (overnight)
node scripts/local-summaries.mjs --limit=500    # a fixed number
```

- Progress: printed every 25 bills and logged to `.cache/local-summaries.log` (bills done, posted, failed the check,
  seconds per bill).
- Stop: create the file `.local-summaries.STOP` in the repo root (or kill the process). Delete it before the next run.
  The next run carries on where the last stopped (bills already in `data/local-ai-bills/` are skipped).
- Posting: every 300 summaries (and at the end) it commits `data/local-ai-bills/` + `data/local-ai-bills-flagged.json`
  and pushes. Each push starts a GitHub run; its "Merge locally written AI summaries" step copies them into the
  summary cache, and the backlog/Updates step publishes them (bill page: "Written by AI (Qwen3 14B, run locally)").

## The double check (per bill)

1. Write the summary (bill text first in the prompt, rules: only what the bill does, no Congress progress, no
   "does not" / intent filler, no editing steps like punctuation or renumbering, exact amounts and dates).
2. Rule checks: every number in the summary must appear in the bill text ("$200 million" also matches 200,000,000);
   no progress/filler/intent/editing-step sentences; length sanity.
3. The model re-reads the bill and lists any summary sentence the text doesn't support.
4. Any problem: one rewrite with the problems listed; checked again. Still failing: NOT posted, recorded in
   `data/local-ai-bills-flagged.json`, and left for the Gemini job.

Bill text over 90,000 characters: only the first 90,000 are read; the summary is marked `partial: true`.

## Test results (2026-12-03, RTX 5060 Ti 16 GB)

- 20-bill test (`--test=<dir>`: 10 bills with CRS summaries to compare + 10 backlog bills; posts nothing):
  18 posted, 2 held back by the check, 2 skipped (no text yet), ~8 s per bill including the check.
- Quality vs CRS: main point right on all 10, often more detail (amounts, phase-out schedules), no invented facts or
  numbers seen. Fixed before the full run: filler sentences, bill-status sentences, ``quote'' marks, punctuation-level
  descriptions of technical amendments.

## After a run

- Report to the user: posted / held back / no text yet / hours, from the `end:` line of the log.
- Spot-check 5 random new files in `data/local-ai-bills/` against their bill text.
- Count on the live site: bills with flag 4 in `https://lukewchaney.github.io/king-of-the-hill/data/bills-index.json`.
- Note the run in `docs/PROGRESS.md`.
