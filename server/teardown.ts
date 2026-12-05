import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";

/*
  POST /api/teardown  { image: "data:image/jpeg;base64,..." }  ->  Teardown JSON
  Runs inside the Vite dev/preview server so GEMINI_API_KEY never reaches the browser.
  Model: GEMINI_MODEL if set, otherwise the newest general "flash" model the key can use.
*/

const API = "https://generativelanguage.googleapis.com/v1beta";

const PROMPT = `You are an electronics teardown and e-waste expert helping someone in Ontario, Canada decide what to do with an old device.
Look at the photo and identify the device as precisely as the image allows.
Then list its main parts (6 to 12): the ones you can see, plus the ones that are almost certainly inside for this kind of device.

For every part give:
- where: "visible" if you can see it in the photo, "inside" if inferred from the device type.
- fate:
  - "reuse": a working module someone could take out and use again as-is (screens, cameras, speakers, motors, fans, switches, buttons, scroll wheels, cables, USB/controller boards that still work, power supplies).
  - "recycle": no practical reuse; should go to a certified e-waste recycler (generic circuit boards, plastic housings, metal frames, glass).
  - "hazardous": needs special handling (lithium/NiMH batteries, swollen batteries, CRTs, mercury lamps, large capacitors).
- An approximate 3D layout INSIDE the device's bounding box, in normalized coordinates:
  x = left(-0.5) to right(+0.5), y = bottom(-0.5) to top(+0.5), z = back(-0.5) to front(+0.5),
  and size w,h,d as fractions of the device size (0.02 to 1). Keep parts inside the box and roughly where they really sit.
- shape: "box" or "cylinder".
- material, a one-sentence why for the fate, one concrete reuse idea (or "none"), and a quick test to check it works (or "none").

size_mm is your best estimate of the whole device's width, height and depth.
If the photo does not show an electronic device, set is_electronic to false and return an empty parts list.
Be honest about uncertainty in confidence (0 to 1). Plain language, no marketing.`;

const S = (type: string, extra: Record<string, unknown> = {}) => ({ type, ...extra });
const SCHEMA = S("OBJECT", {
  properties: {
    is_electronic: S("BOOLEAN"),
    name: S("STRING"),
    model_guess: S("STRING"),
    category: S("STRING"),
    confidence: S("NUMBER"),
    summary: S("STRING"),
    body_shape: S("STRING", { enum: ["slab", "box", "rounded", "cylinder"] }),
    size_w_mm: S("NUMBER"), size_h_mm: S("NUMBER"), size_d_mm: S("NUMBER"),
    safety: S("STRING"),
    parts: S("ARRAY", {
      items: S("OBJECT", {
        properties: {
          name: S("STRING"),
          where: S("STRING", { enum: ["visible", "inside"] }),
          fate: S("STRING", { enum: ["reuse", "recycle", "hazardous"] }),
          material: S("STRING"),
          shape: S("STRING", { enum: ["box", "cylinder"] }),
          x: S("NUMBER"), y: S("NUMBER"), z: S("NUMBER"),
          w: S("NUMBER"), h: S("NUMBER"), d: S("NUMBER"),
          why: S("STRING"), reuse_idea: S("STRING"), test: S("STRING"),
        },
        required: ["name", "where", "fate", "shape", "x", "y", "z", "w", "h", "d", "why"],
      }),
    }),
  },
  required: ["is_electronic", "name", "confidence", "summary", "body_shape", "size_w_mm", "size_h_mm", "size_d_mm", "parts"],
});

let cachedPool: string[] | null = null;
let lastGood: string | null = null;

function version(name: string) {
  const m = name.match(/gemini-(\d+)(?:\.(\d+))?/);
  return m ? +m[1] * 100 + +(m[2] ?? 0) : 0;
}

/** Candidate models, best first. A pinned GEMINI_MODEL goes first; the rest are fallbacks for busy periods. */
async function modelPool(key: string, preferred?: string): Promise<string[]> {
  if (!cachedPool) cachedPool = await listModels(key);
  const pool = preferred ? [preferred, ...cachedPool.filter((m) => m !== preferred)] : cachedPool;
  // try whichever answered last time first
  return lastGood && pool.includes(lastGood) ? [lastGood, ...pool.filter((m) => m !== lastGood)] : pool;
}

async function listModels(key: string): Promise<string[]> {
  const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
  if (!r.ok) throw new Error(`Couldn't list Gemini models (${r.status}). Check the API key.`);
  const { models = [] } = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const usable = models
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => n.startsWith("gemini-") && !/lite|image|tts|live|audio|embed|thinking|exp|robotics|computer|nano/.test(n));
  const byVersion = (a: string, b: string) => version(b) - version(a) || a.length - b.length;
  const flash = usable.filter((n) => n.includes("flash")).sort(byVersion);
  const others = usable.filter((n) => !n.includes("flash")).sort(byVersion);
  const pool = [...flash, ...others].slice(0, 5);
  if (!pool.length) throw new Error("This key has no Gemini model that can read images.");
  return pool;
}

const BUSY = new Set([429, 500, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask each candidate model in turn; retry a busy one once before moving on. */
async function generate(key: string, models: string[], body: unknown) {
  let last = { status: 0, message: "No model answered.", model: models[0] };
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(`${API}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
      });
      const data = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } };
      if (r.ok) { lastGood = model; return { ok: true as const, model, data }; }
      last = { status: r.status, message: data.error?.message ?? `Gemini returned ${r.status}`, model };
      if (!BUSY.has(r.status)) return { ok: false as const, ...last }; // a real error: don't hide it behind fallbacks
      if (attempt === 0) await sleep(900);
    }
  }
  return { ok: false as const, ...last, message: `All Gemini models are busy right now (${last.message}) Try again in a minute.` };
}

function readBody(req: IncomingMessage, limit = 12 * 1024 * 1024): Promise<string> {
  return new Promise((res, rej) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => { size += c.length; if (size > limit) { rej(new Error("Image too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rej);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export function teardownApi(env: Record<string, string>): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith("/api/teardown")) return next();
    if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
    const key = env.GEMINI_API_KEY;
    if (!key) return send(res, 501, { error: "no_key", message: "Add GEMINI_API_KEY to recircuit-web/.env.local and restart the dev server." });
    try {
      const { image } = JSON.parse(await readBody(req)) as { image?: string };
      const m = image?.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
      if (!m) return send(res, 400, { error: "bad_image", message: "Send a JPEG or PNG image." });
      const models = await modelPool(key, env.GEMINI_MODEL || undefined);
      const out = await generate(key, models, {
        contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType: m[1], data: m[2] } }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.3 },
      });
      if (!out.ok) return send(res, 502, { error: BUSY.has(out.status) ? "busy" : "gemini", message: out.message, model: out.model });
      const { model, data } = out;
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      let teardown: unknown;
      try { teardown = JSON.parse(text); } catch { return send(res, 502, { error: "parse", message: "Gemini's answer wasn't valid JSON. Try again.", model }); }
      return send(res, 200, { model, teardown });
    } catch (e) {
      return send(res, 500, { error: "server", message: (e as Error).message });
    }
  };
  return {
    name: "recircuit-teardown-api",
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
