// Copies the AI bill summaries written on the user's PC (scripts/local-summaries.mjs -> data/local-ai-bills,
// committed to the repo) into the AI summary cache, so the next Updates/backlog step publishes them on the site.
// A bill that already has a cached summary keeps it. Runs in every workflow run (cheap).
import fs from 'node:fs/promises';
import path from 'node:path';

const SRC = path.resolve('data/local-ai-bills');
const DST = path.resolve('.cache/ai-bills');

const files = (await fs.readdir(SRC).catch(() => [])).filter((f) => /^[0-9]+-[a-z]+-[0-9]+\.json$/.test(f));
await fs.mkdir(DST, { recursive: true });
const have = new Set(await fs.readdir(DST));
let added = 0;
for (const f of files) {
  if (have.has(f)) continue;
  await fs.copyFile(path.join(SRC, f), path.join(DST, f));
  added++;
}
console.log(`  local AI summaries: ${files.length} in the repo, ${added} new this run`);
if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `added=${added}\n`);
