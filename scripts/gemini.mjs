// Minimal Gemini client for the data jobs (free tier). Only public text (headlines,
// outlet descriptions, bill text) is ever sent; never anything from users.

const API = 'https://generativelanguage.googleapis.com/v1beta';
const KEY = process.env.GEMINI_API_KEY;

export const geminiAvailable = () => Boolean(KEY);

let modelsPromise = null;
let current = 0; // index into the model list; moves on when a model is overloaded

/**
 * Stable models, in order of preference (override with GEMINI_MODEL):
 * newest "flash-lite" first (fast, generous free limits, what Google offers free accounts),
 * then full "flash" models as a backup. Gemini 1.x/2.x models are closed to new accounts.
 */
function models() {
  modelsPromise ??= (async () => {
    if (process.env.GEMINI_MODEL) return [process.env.GEMINI_MODEL];
    const res = await fetch(`${API}/models?pageSize=200&key=${KEY}`);
    if (!res.ok) throw new Error(`Gemini models list: HTTP ${res.status}`);
    const { models = [] } = await res.json();
    const names = models
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => m.name.replace(/^models[/]/, ''))
      .filter((n) => /flash/.test(n) && !/(image|tts|audio|live|embedding|thinking|exp|preview)/.test(n));
    const version = (n) => parseFloat(n.match(/gemini-([0-9]+([.][0-9]+)?)/)?.[1] ?? '0');
    const rank = (n) => (/lite/.test(n) ? 0 : 1); // lite first, full flash as backup
    const usable = names.filter((n) => /latest$/.test(n) || version(n) >= 3);
    usable.sort((a, b) => rank(a) - rank(b) || version(b) - version(a) || a.length - b.length);
    return usable.length ? usable : ['gemini-flash-lite-latest', 'gemini-flash-latest'];
  })();
  return modelsPromise;
}

/** The model currently in use. */
export async function pickModel() {
  const list = await models();
  return list[Math.min(current, list.length - 1)];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
const MIN_GAP_MS = Number(process.env.GEMINI_MIN_GAP_MS ?? 4500); // stay under free-tier requests/minute

/** Asks for JSON and returns the parsed object. Retries rate limits and server errors. */
export async function askJson(prompt, { temperature = 0.2, maxTokens = 2048 } = {}) {
  if (!KEY) throw new Error('GEMINI_API_KEY not set');
  for (let attempt = 1; ; attempt++) {
    const model = await pickModel();
    const wait = last + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(`${API}/models/${model}:generateContent?key=${KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(60_000), // a hung request must not stall the whole job
    }).catch((e) => ({ ok: false, status: 599, text: async () => String(e?.message ?? e) }));
    if (res.ok) {
      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      try {
        return JSON.parse(text.replace(/^```(json)?\s*|\s*```$/g, ''));
      } catch {
        if (attempt >= 3) throw new Error('Gemini returned something that is not JSON');
        continue;
      }
    }
    // This model isn't offered to this account: move straight on to the next one.
    if (res.status === 404 && current < (await models()).length - 1) {
      current++;
      console.warn(`  Gemini ${model} not available; switching to ${await pickModel()}`);
      continue;
    }
    if (res.status === 429) {
      // The free tier's DAILY limit: no point retrying today (the bill backlog stops and waits for tomorrow).
      const body = await res.text();
      if (/per ?day|PerDay|daily/i.test(body)) {
        const err = new Error(`Gemini ${model}: daily free limit reached`);
        err.daily = true;
        if (current < (await models()).length - 1) {
          current++;
          console.warn(`  Gemini ${model} daily limit reached; switching to ${await pickModel()}`);
          continue;
        }
        throw err;
      }
      res.text = async () => body;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      // Overloaded or over the free limit: after two tries, move on to the next model.
      if (attempt % 2 === 0 && current < (await models()).length - 1) {
        current++;
        console.warn(`  Gemini ${model} busy (HTTP ${res.status}); switching to ${await pickModel()}`);
      } else {
        await sleep(5_000 * attempt);
      }
      continue;
    }
    throw new Error(`Gemini ${model}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}

/** Shared rules for every summary the app shows. */
export const STYLE_RULES = `Rules:
- Use only the information provided. Do not add facts, numbers, names or context that are not in it.
- Neutral, nonpartisan, plain English, for congressional staff. No opinions, predictions or advice.
- If the provided text is too thin to say something, say less rather than guessing.`;
