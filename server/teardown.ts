import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";

/*
  POST /api/teardown  { image: "data:image/jpeg;base64,..." }  ->  a stream of JSON lines (application/x-ndjson):
    {type:"model", model}  {type:"partial", name?, model_guess?, parts?}  {type:"skip", model, status}  ...  {type:"done", model, teardown} | {type:"error", code, message}
  Problems found before Gemini is asked (no key, bad image) answer with a plain JSON error and a 4xx/5xx status instead.
  Runs inside the Vite dev/preview server so GEMINI_API_KEY never reaches the browser.
  Model: GEMINI_MODEL if set, otherwise the fastest general "flash" model the key can use.
*/

const API = "https://generativelanguage.googleapis.com/v1beta";

const PROMPT = `You are an electronics teardown and e-waste expert helping someone in Ontario, Canada decide what to do with an old device. Your answer is turned directly into a to-scale 3D model, so real dimensions and positions matter more than anything else.

Work in this order.

1. LOOK. In "evidence", write what you can actually see that identifies the device: brand names, logos, printed model numbers, labels, port types, button layout, materials, colours. One or two sentences, no guessing.

2. IDENTIFY. Name the device as precisely as the evidence supports (brand, model, generation in model_guess). If the evidence only supports a category, say that and lower the confidence. If the photo does not show an electronic device, set is_electronic to false and return an empty parts list.

3. MEASURE. Give the real outside dimensions of that exact model in millimetres if you know them, otherwise a careful estimate for that kind of device.
   Describe the device in its normal resting or use pose, closed if it has a hinge (a laptop is closed and lying flat), with all axes from the point of view of the person using it:
   - x runs left (-) to right (+). size_w_mm is the extent along x.
   - y runs bottom (-) to top (+). size_h_mm is the extent along y.
   - z runs from the far side (-) to the side nearest the user (+). size_d_mm is the extent along z.
   This holds even when the photo shows it open: the lid and display of an open laptop are still listed folded shut, lying flat on top of the base (thin along y, cy_mm near the top), never standing up.
   So a phone held upright has its screen on +z and is thin along z. A mouse, router, console, keyboard or closed laptop lying on a desk is thin along y, with its top surface on +y.
   body_shape: "slab" = thin flat plate (phone, tablet, closed laptop, keyboard); "box" = rectangular case, even with rounded corners (router, console, mini PC, hard drive, charger); "dome" = curved top over a flat base (mouse); "cylinder" = can or tube (smart speaker, flashlight).
   corner_radius_mm: radius of the corners when you look at the largest face (0 for sharp corners).
   body_color: the main colour of the outside as a hex string like "#1f2937", taken from the photo.

4. WHERE THE PHOTO IS. view_face is the face of the device that fills most of the photo: front (+z), back (-z), top (+y), bottom (-y), right (+x) or left (-x). view_head_on is true only when the camera looks almost straight at that face, with little perspective. device_box is the device's bounding box in the photo as [ymin, xmin, ymax, xmax], each 0 to 1000.

5. TAKE IT APART. List 8 to 14 main parts: every distinct part you can see, plus the parts that are certainly inside this exact device. Prefer real, separately removable parts (as in a repair guide) over vague groups. Include the outer shell pieces. Do not list screws, glue or tape.
   For every part:
   - kind: the closest type from the list. "shell" = any outer housing piece (back cover, top case, bottom plate); "frame" = an internal or perimeter structural frame; "coil" = wireless charging or NFC coil; "drive" = hard drive, SSD or optical drive; "psu" = power supply or transformer block; "chip" = a single large IC or module; "generic" only if nothing fits.
   - where: "visible" if you can see it in the photo, "inside" if inferred.
   - fate: "reuse" = a working module someone could take out and use again as-is (screens, cameras, speakers, motors, fans, switches, scroll wheels, cables, drives, power supplies, working controller boards). "recycle" = no practical reuse, goes to a certified e-waste recycler (generic circuit boards, housings, frames, glass). "hazardous" = needs special handling (lithium or NiMH batteries, coin cells, CRTs, mercury lamps, large capacitors).
   - material, and color: the part's real main colour as hex (from the photo if visible, typical for this device if inside).
   - shape: "box" or "cylinder".
   - w_mm, h_mm, d_mm: the part's REAL size in millimetres along x, y and z. Use what you know about this model's components (for example an 18650 cell is 18 x 65 mm, a phone battery is 3 to 5 mm thick, a circuit board is about 1.6 mm thick plus its components).
   - cx_mm, cy_mm, cz_mm: the part's centre, measured from the centre of the device, in millimetres along x, y and z. Every part must lie inside the device, and solid parts must not occupy the same space: think about how they are actually stacked and placed side by side.
   - box_2d: for visible parts only, the part's bounding box in the photo as [ymin, xmin, ymax, xmax], each 0 to 1000. Leave it empty for inside parts.
   - why: one sentence for the fate. reuse_idea: one concrete idea, or "none". test: a quick check that it works, or "none".

safety: one or two sentences on what to watch out for with this device, or an empty string.
Keep every text field short so the answer arrives fast: summary, evidence, safety, why, reuse_idea and test are at most about 18 words each. Never shorten or skip numbers, boxes or parts to save space.
Be honest about uncertainty in confidence (0 to 1). Plain language, no marketing.`;

const S = (type: string, extra: Record<string, unknown> = {}) => ({ type, ...extra });
const BOX = S("ARRAY", { items: S("INTEGER") });
/** Part types the 3D builder knows how to model. Keep in sync with PART_KINDS in src/teardown.ts. */
const KINDS = ["screen", "battery", "board", "camera", "speaker", "mic", "motor", "fan", "switch", "cable", "port", "wheel", "shell", "frame", "antenna", "coil", "capacitor", "heatsink", "keys", "lens", "drive", "psu", "chip", "generic"];
const SCHEMA = S("OBJECT", {
  properties: {
    evidence: S("STRING"),
    is_electronic: S("BOOLEAN"),
    name: S("STRING"),
    model_guess: S("STRING"),
    category: S("STRING"),
    confidence: S("NUMBER"),
    summary: S("STRING"),
    body_shape: S("STRING", { enum: ["slab", "box", "dome", "cylinder"] }),
    size_w_mm: S("NUMBER"), size_h_mm: S("NUMBER"), size_d_mm: S("NUMBER"),
    corner_radius_mm: S("NUMBER"),
    body_color: S("STRING"),
    view_face: S("STRING", { enum: ["front", "back", "top", "bottom", "left", "right"] }),
    view_head_on: S("BOOLEAN"),
    device_box: BOX,
    safety: S("STRING"),
    parts: S("ARRAY", {
      items: S("OBJECT", {
        properties: {
          name: S("STRING"),
          kind: S("STRING", { enum: KINDS }),
          where: S("STRING", { enum: ["visible", "inside"] }),
          fate: S("STRING", { enum: ["reuse", "recycle", "hazardous"] }),
          material: S("STRING"),
          color: S("STRING"),
          shape: S("STRING", { enum: ["box", "cylinder"] }),
          w_mm: S("NUMBER"), h_mm: S("NUMBER"), d_mm: S("NUMBER"),
          cx_mm: S("NUMBER"), cy_mm: S("NUMBER"), cz_mm: S("NUMBER"),
          box_2d: BOX,
          why: S("STRING"), reuse_idea: S("STRING"), test: S("STRING"),
        },
        required: ["name", "kind", "where", "fate", "shape", "w_mm", "h_mm", "d_mm", "cx_mm", "cy_mm", "cz_mm", "why"],
        propertyOrdering: ["name", "kind", "where", "fate", "material", "color", "shape", "w_mm", "h_mm", "d_mm", "cx_mm", "cy_mm", "cz_mm", "box_2d", "why", "reuse_idea", "test"],
      }),
    }),
  },
  required: ["evidence", "is_electronic", "name", "confidence", "summary", "body_shape", "size_w_mm", "size_h_mm", "size_d_mm", "view_face", "view_head_on", "parts"],
  // evidence first: the model has to look before it names anything
  propertyOrdering: ["evidence", "is_electronic", "name", "model_guess", "category", "confidence", "summary", "body_shape", "size_w_mm", "size_h_mm", "size_d_mm", "corner_radius_mm", "body_color", "view_face", "view_head_on", "device_box", "safety", "parts"],
});

let cachedPool: string[] | null = null;

/*
  How long each model takes to answer, so the pool is tried fastest first.
  Seeded from scans timed on 2026-12-05 (3.6-flash 22 s, 3.8-flash 72 s, 3.7-flash 105 s); unmeasured models count as 60 s.
*/
const SEED_MS: [RegExp, number][] = [[/^gemini-3\.6-flash/, 22_000], [/^gemini-3\.8-flash/, 72_000], [/^gemini-3\.7-flash/, 105_000]];
const latency = new Map<string, number>();
// a measurement can only move a model back: older models answer fast too, but name devices less reliably
const expectedMs = (model: string) => Math.max(latency.get(model) ?? 0, SEED_MS.find(([re]) => re.test(model))?.[1] ?? 60_000);
const noteLatency = (model: string, ms: number) => latency.set(model, latency.has(model) ? (latency.get(model)! + ms) / 2 : ms);

function version(name: string) {
  const m = name.match(/gemini-(\d+)(?:\.(\d+))?/);
  return m ? +m[1] * 100 + +(m[2] ?? 0) : 0;
}

/** Candidate models, fastest first. A pinned GEMINI_MODEL goes first; the rest are hedges and fallbacks. */
async function modelPool(key: string, preferred?: string): Promise<string[]> {
  if (!cachedPool) cachedPool = await listModels(key);
  const pool = [...cachedPool].sort((a, b) => expectedMs(a) - expectedMs(b)); // stable: ties keep newest first
  return preferred ? [preferred, ...pool.filter((m) => m !== preferred)] : pool;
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
const GONE = 404; // a listed model can still be retired for this key: skip it, don't fail the scan
const PARSE = -1; // answered, but not with usable JSON
const TTFB_MS = 12_000; // no text after this long: start the next model alongside
const ATTEMPT_MS = 60_000; // one model's whole answer
const TOTAL_MS = 100_000; // the whole scan, hedges included
const RETRY_WAIT_MS = 8_000; // longest a busy model is waited for before an older one is asked instead

/** Thinking levels to try: thinking is most of the wait. "minimal" was tried and named an iPhone X as an XS Max, so start at "low". A model that rejects a level moves a step right; "" sends none. */
const THINKING = ["low", ""];
const thinkStep = new Map<string, number>();

type Event =
  | { type: "model"; model: string }
  | { type: "partial"; name?: string; model_guess?: string; parts?: string[] }
  | { type: "skip"; model: string; status: number }
  | { type: "done"; model: string; teardown: unknown }
  | { type: "error"; code: string; message: string; model?: string };
type Win = { ok: true; model: string; teardown: unknown };
type Fail = { ok: false; status: number; message: string; model: string };
type Request = { contents: unknown; generationConfig: Record<string, unknown> };

const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const unquote = (s: string) => { try { return JSON.parse(`"${s}"`) as string; } catch { return s; } };

/** Reads the device name and the part names out of the answer while it is still being written. Returns an event only when something new is complete. */
function partials() {
  let sent = "";
  return (text: string): Event | null => {
    // top-level fields come before "parts" (see propertyOrdering), so the first "name" is the device
    const at = text.search(/"parts"\s*:\s*\[/);
    const head = at < 0 ? text : text.slice(0, at);
    const name = head.match(new RegExp(`"name"\\s*:\\s*${STR}`))?.[1];
    if (name === undefined) return null;
    const guess = head.match(new RegExp(`"model_guess"\\s*:\\s*${STR}`))?.[1];
    const parts = at < 0 ? [] : [...text.slice(at).matchAll(new RegExp(`"name"\\s*:\\s*${STR}`, "g"))].map((m) => unquote(m[1]));
    const ev: Event = { type: "partial", name: unquote(name), ...(guess ? { model_guess: unquote(guess) } : {}), ...(parts.length ? { parts } : {}) };
    const sig = JSON.stringify(ev);
    if (sig === sent) return null;
    sent = sig;
    return ev;
  };
}

/** One streamed answer from one model. onText gets the whole answer so far each time more arrives. */
async function attempt(key: string, model: string, request: Request, signal: AbortSignal, onText: (text: string) => void): Promise<Win | Fail> {
  for (;;) {
    const level = THINKING[thinkStep.get(model) ?? 0];
    const generationConfig = level ? { ...request.generationConfig, thinkingConfig: { thinkingLevel: level } } : request.generationConfig;
    const r = await fetch(`${API}/models/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: request.contents, generationConfig }),
      signal,
    });
    if (!r.ok || !r.body) {
      const data = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
      const message = data.error?.message ?? `Gemini returned ${r.status}`;
      // this model doesn't take that thinking level: remember it and ask again one step up
      if (r.status === 400 && level && /thinking/i.test(message)) { thinkStep.set(model, (thinkStep.get(model) ?? 0) + 1); continue; }
      return { ok: false, status: r.status, message, model };
    }
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let text = "", buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        let chunk: { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; error?: { code?: number; message?: string } };
        try { chunk = JSON.parse(line.slice(5)); } catch { continue; }
        if (chunk.error) return { ok: false, status: chunk.error.code ?? 500, message: chunk.error.message ?? "Gemini stopped mid-answer.", model };
        const more = chunk.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("") ?? "";
        if (more) { text += more; onText(text); }
      }
    }
    try { return { ok: true, model, teardown: JSON.parse(text) }; } catch { return { ok: false, status: PARSE, message: "Gemini's answer wasn't valid JSON. Try again.", model }; }
  }
}

/**
  Ask the fastest model; if it hasn't written anything after TTFB_MS, start the next one alongside it.
  The first complete answer wins and the rest are cancelled. A busy model gets one more turn: before any older
  model if Gemini says it frees up within RETRY_WAIT_MS (older models misname devices), otherwise last.
*/
function generate(key: string, models: string[], request: Request, cancel: AbortSignal, emit: (ev: Event) => void): Promise<Win | Fail> {
  return new Promise((resolve) => {
    const running = new Map<string, AbortController>();
    const queue = [...models];
    const retried = new Set<string>();
    let last: Fail = { ok: false, status: 0, message: "No model answered.", model: models[0] };
    let leader: string | null = null; // the model whose answer the browser is watching
    let shown: string | null = null;
    let settled = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;

    const finish = (out: Win | Fail) => {
      if (settled) return;
      settled = true;
      clearTimeout(hedge);
      clearTimeout(total);
      for (const c of running.values()) c.abort();
      resolve(out);
    };
    const total = setTimeout(() => finish({ ok: false, status: 504, message: "Gemini is taking too long right now. Try again in a minute.", model: leader ?? models[0] }), TOTAL_MS);
    cancel.addEventListener("abort", () => finish({ ...last, message: "Scan cancelled." }));
    const show = (model: string) => { if (shown !== model) { shown = model; emit({ type: "model", model }); } };

    const start = () => {
      if (settled) return;
      const model = queue.shift();
      if (!model) {
        if (running.size) return;
        const busy = BUSY.has(last.status);
        return finish(busy ? { ...last, message: `All Gemini models are busy right now (${last.message}) Try again in a minute.` } : last);
      }
      const own = new AbortController();
      running.set(model, own);
      const began = Date.now();
      const deadline = setTimeout(() => own.abort(), ATTEMPT_MS);
      if (!leader) show(model);
      clearTimeout(hedge);
      hedge = setTimeout(() => { if (!leader) start(); }, TTFB_MS);
      const read = partials();
      attempt(key, model, request, own.signal, (text) => {
        if (settled) return;
        if (!leader) { leader = model; clearTimeout(hedge); show(model); }
        const ev = leader === model ? read(text) : null;
        if (ev) emit(ev);
      })
        .catch((e): Fail => ({ ok: false, status: own.signal.aborted ? 504 : 0, message: own.signal.aborted ? `${model} took too long.` : (e as Error).message, model }))
        .then((out) => {
          clearTimeout(deadline);
          running.delete(model);
          if (settled) return;
          if (out.ok) { noteLatency(model, Date.now() - began); return finish(out); }
          last = out;
          if (leader === model) leader = null;
          if (out.status === 504) noteLatency(model, ATTEMPT_MS * 2); // timed out: try it last next time
          emit({ type: "skip", model, status: out.status });
          const busy = BUSY.has(out.status);
          let wait = 0;
          if (busy && !retried.has(model)) {
            retried.add(model);
            const hint = +(out.message.match(/retry in ([\d.]+) ?s/i)?.[1] ?? NaN) * 1000; // Gemini's 429 says when to come back
            const older = queue.findIndex((m) => version(m) < version(model));
            // no hint: a blind wait was measured to cost 3.4 s and still meet a 429, so the retry goes last
            if (!(hint <= RETRY_WAIT_MS) || older < 0) queue.push(model);
            else { queue.splice(older, 0, model); if (older === 0) wait = hint + 200; }
          }
          // a real error (bad key, bad request): don't hide it behind fallbacks
          if (!busy && out.status !== GONE && out.status !== PARSE && out.status !== 0 && !running.size) return finish(out);
          if (!running.size) setTimeout(start, Math.max(wait, queue[0] === model ? 900 : 0));
        });
    };
    start();
  });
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
      // the browser went away (cancelled scan, closed tab): stop paying for the answer
      const gone = new AbortController();
      res.on("close", () => { if (!res.writableEnded) gone.abort(); });
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/x-ndjson");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      const emit = (ev: Event) => { if (!res.writableEnded && !gone.signal.aborted) res.write(JSON.stringify(ev) + "\n"); };
      const out = await generate(key, models, {
        contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType: m[1], data: m[2] } }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.2 },
      }, gone.signal, emit);
      if (out.ok) emit({ type: "done", model: out.model, teardown: out.teardown });
      else emit({ type: "error", code: out.status === PARSE ? "parse" : BUSY.has(out.status) ? "busy" : "gemini", message: out.message, model: out.model });
      return res.end();
    } catch (e) {
      if (!res.headersSent) return send(res, 500, { error: "server", message: (e as Error).message });
      if (!res.writableEnded) res.end(JSON.stringify({ type: "error", code: "server", message: (e as Error).message }) + "\n");
    }
  };
  return {
    name: "recircuit-teardown-api",
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
