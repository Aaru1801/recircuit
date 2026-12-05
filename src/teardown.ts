import { applyTurn, solveLayout, type Axis, type Turn, type V3 } from "./layout";

/*
  The teardown a photo turns into: what the device is, and every part with its fate, real size and place.
  Gemini reports millimetres, colours and where each visible part is in the photo; `normalize` checks all
  of it and `solveLayout` (layout.ts) turns it into a model that could physically exist.
*/

export type Fate = "reuse" | "recycle" | "hazardous";
export type Face = "front" | "back" | "top" | "bottom" | "left" | "right";
/** A box in the photo: ymin, xmin, ymax, xmax, each 0..1. */
export type Box2 = [number, number, number, number];

/** Part types the 3D builder can model. Keep in sync with KINDS in server/teardown.ts. */
export const PART_KINDS = [
  "screen", "battery", "board", "camera", "speaker", "mic", "motor", "fan", "switch", "cable", "port", "wheel", "shell", "frame",
  "antenna", "coil", "capacitor", "heatsink", "keys", "lens", "drive", "psu", "chip", "generic",
] as const;
export type PartKind = (typeof PART_KINDS)[number];

export interface TPart {
  id: string;
  name: string;
  kind: PartKind;
  where: "visible" | "inside";
  fate: Fate;
  material: string;
  color: string | null; // the part's own colour, #rrggbb
  shape: "box" | "cylinder";
  x: number; y: number; z: number; // centre, -0.5..0.5 of the device box, after layout
  w: number; h: number; d: number; // size, fraction of the device box, after layout
  mm: { w: number; h: number; d: number }; // real size as identified
  box: Box2 | null; // where it is in the photo
  placed: "photo" | "estimate"; // measured from the photo, or inferred
  layer: number; // exploded-view layer along the stack axis, 0 = far end
  hollow: boolean; // the main housing: drawn as a tub the other parts sit in
  open: 1 | -1; // which way that tub opens along the stack axis
  why: string;
  reuse_idea: string;
  test: string;
}

export interface Teardown {
  is_electronic: boolean;
  name: string;
  model_guess: string;
  category: string;
  confidence: number;
  summary: string;
  evidence: string; // what in the photo identified it
  body_shape: "slab" | "box" | "dome" | "cylinder";
  body_color: string | null;
  corner_mm: number;
  size: { w: number; h: number; d: number }; // mm
  safety: string;
  parts: TPart[];
  stack: Axis; // the axis the parts stack and explode along
  layers: number;
  view: { face: Face; headOn: boolean } | null; // which face the photo shows
  photo: { url: string; aspect: number; device: Box2 | null } | null;
  /** the photographed face, cropped and turned to sit on the model; only when the photo is head-on */
  skin: { face: Face; turn: Turn; url: string | null } | null;
  layout: { fromPhoto: number; moved: number; squeezed: number };
  source: "gemini" | "sample";
  model?: string;
}

export const FATE: Record<Fate, { label: string; color: string; hint: string }> = {
  reuse: { label: "Reuse", color: "#4ade80", hint: "Works as-is in a new build" },
  recycle: { label: "Recycle", color: "#f0743e", hint: "Certified e-waste drop-off" },
  hazardous: { label: "Hazardous", color: "#facc15", hint: "Handle with care, municipal depot" },
};

const num = (v: unknown, lo: number, hi: number, def: number) => {
  const n = typeof v === "number" && isFinite(v) ? v : def;
  return Math.min(hi, Math.max(lo, n));
};
const str = (v: unknown, def = "") => (typeof v === "string" ? v.trim() : def);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], def: T): T => (allowed.includes(v as T) ? (v as T) : def);

/** "#abc" or "#aabbcc" to "#aabbcc"; anything else is not a colour. */
export function hex(v: unknown): string | null {
  const m = str(v).match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return `#${h.toLowerCase()}`;
}

/** Gemini's [ymin, xmin, ymax, xmax] in 0..1000 to a 0..1 box, or null when it isn't a real box. */
function box2(v: unknown): Box2 | null {
  if (!Array.isArray(v) || v.length !== 4 || v.some((n) => typeof n !== "number" || !isFinite(n))) return null;
  const [y0, x0, y1, x1] = (v as number[]).map((n) => Math.min(1, Math.max(0, n / 1000)));
  return y1 - y0 > 0.005 && x1 - x0 > 0.005 ? [y0, x0, y1, x1] : null;
}

/**
 * Gemini's answer is close to the schema but never trusted blindly: every number is clamped, every enum
 * checked, and the layout is solved so parts sit inside the device and out of each other.
 * `imageAspect` (photo width / height) lets visible parts be placed from their boxes in the photo.
 */
export function normalize(raw: unknown, source: Teardown["source"], model?: string, imageAspect: number | null = null): Teardown {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rawParts = (Array.isArray(r.parts) ? (r.parts as Record<string, unknown>[]) : []).slice(0, 16);
  const size = { w: num(r.size_w_mm, 5, 3000, 120), h: num(r.size_h_mm, 3, 3000, 60), d: num(r.size_d_mm, 3, 3000, 40) };
  const dims: V3 = [size.w, size.h, size.d];
  const shape = str(r.body_shape) === "rounded" ? "dome" : str(r.body_shape);
  const view = r.view_face ? { face: oneOf<Face>(r.view_face, ["front", "back", "top", "bottom", "left", "right"], "front"), headOn: r.view_head_on === true } : null;
  const device = box2(r.device_box);

  const mm = rawParts.map((p) => ({ w: num(p.w_mm, 0.2, size.w, size.w * 0.3), h: num(p.h_mm, 0.2, size.h, size.h * 0.3), d: num(p.d_mm, 0.2, size.d, size.d * 0.3) }));
  const boxes = rawParts.map((p) => (p.where === "inside" ? null : box2(p.box_2d)));
  const kinds = rawParts.map((p) => oneOf<PartKind>(p.kind, PART_KINDS, "generic"));
  const laid = solveLayout({
    size: dims,
    view, deviceBox: device, imageAspect,
    parts: rawParts.map((p, i) => ({
      kind: kinds[i],
      where: p.where === "inside" ? "inside" : "visible",
      c: [num(p.cx_mm, -size.w, size.w, 0), num(p.cy_mm, -size.h, size.h, 0), num(p.cz_mm, -size.d, size.d, 0)],
      s: [mm[i].w, mm[i].h, mm[i].d],
      box: boxes[i],
    })),
  });

  return {
    is_electronic: r.is_electronic !== false,
    name: str(r.name, "Unknown device"),
    model_guess: str(r.model_guess),
    category: str(r.category),
    confidence: num(r.confidence, 0, 1, 0.5),
    summary: str(r.summary),
    evidence: str(r.evidence),
    body_shape: oneOf(shape, ["slab", "box", "dome", "cylinder"] as const, "box"),
    body_color: hex(r.body_color),
    // the radius rounds the outline made by the two larger sides (a phone seen from the front), so the thin side must not cap it
    corner_mm: num(r.corner_radius_mm, 0, [size.w, size.h, size.d].sort((a, b) => a - b)[1] / 2, 0),
    size,
    safety: str(r.safety),
    stack: laid.stack,
    layers: laid.layers,
    view,
    photo: null,
    skin: laid.skin ? { ...laid.skin, url: null } : null,
    layout: laid.stats,
    source,
    model,
    parts: rawParts.map((p, i) => {
      const L = laid.parts[i];
      const fate = str(p.fate) as Fate;
      return {
        id: `p${i}`,
        name: str(p.name, `Part ${i + 1}`),
        kind: kinds[i],
        where: p.where === "inside" ? "inside" : "visible",
        fate: fate in FATE ? fate : "recycle",
        material: str(p.material),
        color: hex(p.color),
        shape: p.shape === "cylinder" ? "cylinder" : "box",
        x: L.c[0] / size.w, y: L.c[1] / size.h, z: L.c[2] / size.d,
        w: L.s[0] / size.w, h: L.s[1] / size.h, d: L.s[2] / size.d,
        mm: mm[i],
        box: boxes[i],
        placed: L.placed,
        layer: L.layer,
        hollow: L.hollow,
        open: L.open,
        why: str(p.why),
        reuse_idea: str(p.reuse_idea, "none"),
        test: str(p.test, "none"),
      };
    }),
  };
}

/** "71 × 143 × 8 mm", with one decimal only below 10 mm. */
export function fmtMm(...v: number[]) {
  return `${v.map((n) => (n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)))).join(" × ")} mm`;
}

// onload rather than img.decode(): decode() never settles in headless Chrome (measured), which hung dev deep links
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Couldn't read that image."));
    img.src = src;
  });
}

/** Shrink to at most 1280px on the long side; Gemini doesn't need more and uploads stay fast. */
export async function toJpeg(src: string, max = 1280): Promise<{ url: string; aspect: number }> {
  const img = await loadImage(src);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; // transparent PNGs would otherwise turn black
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return { url: c.toDataURL("image/jpeg", 0.86), aspect: c.width / c.height };
}

/** Cut the device's face out of the photo and turn it the way the face sits on the model. */
async function makeSkin(photo: string, device: Box2, turn: Turn, max = 768): Promise<string> {
  const img = await loadImage(photo);
  const sx = device[1] * img.naturalWidth, sy = device[0] * img.naturalHeight;
  const sw = (device[3] - device[1]) * img.naturalWidth, sh = (device[2] - device[0]) * img.naturalHeight;
  const k = Math.min(1, max / Math.max(sw, sh));
  const W = Math.max(1, Math.round((turn.swap ? sh : sw) * k)), H = Math.max(1, Math.round((turn.swap ? sw : sh) * k));
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  // crop pixel (px, py) lands where its crop coordinate lands under the turn
  const [ax, ay] = applyTurn(turn, 1, 0), [bx, by] = applyTurn(turn, 0, 1);
  g.setTransform((ax * W) / sw, (ay * H) / sw, (bx * W) / sh, (by * H) / sh, ((1 - ax - bx) / 2) * W, ((1 - ay - by) / 2) * H);
  g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return c.toDataURL("image/jpeg", 0.85);
}

export class TeardownError extends Error {
  constructor(message: string, public code: string) { super(message); }
}

/** Attach the scanned photo to a teardown, and cut the photographed face out of it when the layout can use one. */
export async function withPhoto(t: Teardown, photo: { url: string; aspect: number }, raw: unknown): Promise<Teardown> {
  const device = box2((raw as Record<string, unknown> | null | undefined)?.device_box);
  t.photo = { url: photo.url, aspect: photo.aspect, device };
  if (t.skin && device) {
    try { t.skin.url = await makeSkin(photo.url, device, t.skin.turn); } catch { t.skin = null; }
  }
  return t;
}

/** What a scan is doing right now, for progress UI. Stages arrive in order; the fields fill in as Gemini answers. */
export interface ScanProgress {
  stage: "upload" | "identify" | "parts" | "layout";
  name?: string; // known as soon as Gemini has named the device
  model_guess?: string;
  parts?: string[]; // part names found so far
  model?: string; // which Gemini model is answering
}

type ScanEvent =
  | { type: "model"; model: string }
  | { type: "partial"; name?: string; model_guess?: string; parts?: string[] }
  | { type: "done"; model?: string; teardown: unknown }
  | { type: "error"; code?: string; message?: string };

/** Reads the server's answer one JSON line at a time, as the lines arrive. */
async function* jsonLines(r: Response): AsyncGenerator<ScanEvent> {
  const reader = r.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as ScanEvent;
    if (done) return;
  }
}

export async function analyzePhoto(dataUrl: string, onProgress?: (p: ScanProgress) => void, signal?: AbortSignal): Promise<Teardown> {
  const cancelled = () => new TeardownError("Scan cancelled.", "cancelled");
  onProgress?.({ stage: "upload" });
  const image = await toJpeg(dataUrl);
  if (signal?.aborted) throw cancelled();
  let r: Response;
  try {
    r = await fetch("/api/teardown", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: image.url }), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw cancelled();
    throw new TeardownError("Couldn't reach the ReCircuit server. Is the dev server running?", "network");
  }
  let seen: ScanProgress = { stage: "identify" };
  const finish = (teardown: unknown, model?: string) => {
    onProgress?.({ ...seen, stage: "layout", model: model ?? seen.model });
    return withPhoto(normalize(teardown, "gemini", model, image.aspect), image, teardown);
  };
  // errors found before Gemini is asked, and servers that don't stream, answer with one plain JSON body
  if (!r.ok || !r.body || !r.headers.get("Content-Type")?.includes("ndjson")) {
    onProgress?.(seen);
    const body = (await r.json().catch(() => ({}))) as { teardown?: unknown; model?: string; error?: string; message?: string };
    if (!r.ok) throw new TeardownError(body.message ?? `Server error ${r.status}`, body.error ?? "server");
    return finish(body.teardown, body.model);
  }
  try {
    for await (const ev of jsonLines(r)) {
      if (ev.type === "model") onProgress?.((seen = { ...seen, model: ev.model }));
      else if (ev.type === "partial") {
        // a hedge model can take over mid-scan: what it has found replaces what the first one had
        seen = { stage: ev.parts?.length ? "parts" : "identify", name: ev.name, model_guess: ev.model_guess, parts: ev.parts, model: seen.model };
        onProgress?.(seen);
      } else if (ev.type === "done") return await finish(ev.teardown, ev.model);
      else if (ev.type === "error") throw new TeardownError(ev.message ?? "The scan failed. Try again.", ev.code ?? "server");
    }
  } catch (e) {
    if (e instanceof TeardownError) throw e;
    if (signal?.aborted || (e as Error).name === "AbortError") throw cancelled();
    throw new TeardownError("Lost the connection to the ReCircuit server mid-scan. Try again.", "network");
  }
  throw new TeardownError("The scan ended without an answer. Try again.", "server");
}

/*
  Built-in samples, in the same raw format Gemini returns, so they run through the same checks and layout.
  The 3D view works with no key and no network (useful as a demo fallback).
*/
export const SAMPLE_TEARDOWNS: Record<"phone" | "mouse", Teardown> = {
  phone: normalize({
    evidence: "Sample device.", is_electronic: true, name: "Android smartphone", model_guess: "About 2016, 5-inch class", category: "Phone", confidence: 0.9,
    summary: "A typical slab phone: glass screen on the front, a battery glued in the middle and a small logic board at the top.",
    body_shape: "slab", size_w_mm: 71, size_h_mm: 143, size_d_mm: 8, corner_radius_mm: 9, body_color: "#30343b",
    safety: "Lithium battery inside. If the back is bulging, don't open it: take it to a municipal depot.",
    parts: [
      { name: "Display and touch glass", kind: "screen", where: "visible", fate: "reuse", material: "Glass, LCD/OLED", color: "#0b0c10", shape: "box", w_mm: 68, h_mm: 138, d_mm: 1.4, cx_mm: 0, cy_mm: 0, cz_mm: 3.3, why: "Still lights up and responds; usable as a small status screen.", reuse_idea: "A trail counter or bus-stop display", test: "Open any app and check for dead lines or touch spots." },
      { name: "Aluminium mid-frame", kind: "frame", where: "visible", fate: "recycle", material: "Aluminium", color: "#8d9098", shape: "box", w_mm: 71, h_mm: 143, d_mm: 6, cx_mm: 0, cy_mm: 0, cz_mm: -0.2, why: "Clean aluminium is highly recyclable.", reuse_idea: "none", test: "none" },
      { name: "Lithium-ion battery", kind: "battery", where: "inside", fate: "hazardous", material: "Li-ion pouch", color: "#b9bbc3", shape: "box", w_mm: 56, h_mm: 78, d_mm: 3.6, cx_mm: 0, cy_mm: -12, cz_mm: 0.2, why: "Fire risk if punctured or swollen.", reuse_idea: "none", test: "Look for bulging; never puncture." },
      { name: "Logic board", kind: "board", where: "inside", fate: "recycle", material: "PCB, gold, copper", color: "#14532d", shape: "box", w_mm: 44, h_mm: 34, d_mm: 2.4, cx_mm: 9, cy_mm: 50, cz_mm: 0.2, why: "No practical reuse alone, but rich in recoverable metals.", reuse_idea: "none", test: "none" },
      { name: "Rear camera module", kind: "camera", where: "visible", fate: "reuse", material: "Plastic, glass lens", color: "#1c1c21", shape: "cylinder", w_mm: 11, h_mm: 11, d_mm: 4.6, cx_mm: -24, cy_mm: 58, cz_mm: -0.6, why: "Camera modules keep working long after the phone is retired.", reuse_idea: "Motion counter, time-lapse camera", test: "Wave a hand in front of it in the camera app." },
      { name: "Speaker", kind: "speaker", where: "inside", fate: "reuse", material: "Magnet, paper cone", color: "#2a2a30", shape: "box", w_mm: 22, h_mm: 8, d_mm: 3.4, cx_mm: 17, cy_mm: -62, cz_mm: 0, why: "Small speakers are easy to wire into new projects.", reuse_idea: "Alert chime for a sensor", test: "Play a sound before taking it out." },
      { name: "Vibration motor", kind: "motor", where: "inside", fate: "reuse", material: "Steel, copper", color: "#a5a6ae", shape: "cylinder", w_mm: 9, h_mm: 9, d_mm: 3, cx_mm: -24, cy_mm: -57, cz_mm: 0, why: "A tiny motor that still buzzes is ready for a new project.", reuse_idea: "Silent alert for a wearable", test: "Put the phone on vibrate and call it." },
      { name: "Microphone", kind: "mic", where: "inside", fate: "reuse", material: "MEMS", color: "#9a9ba3", shape: "box", w_mm: 4, h_mm: 3, d_mm: 1.5, cx_mm: -12, cy_mm: -65, cz_mm: 0, why: "Works for sound-level logging.", reuse_idea: "Street noise log", test: "Clap and watch a level meter." },
      { name: "USB-C charging port", kind: "port", where: "visible", fate: "recycle", material: "Steel, plastic", color: "#c9cad1", shape: "box", w_mm: 9, h_mm: 7, d_mm: 3, cx_mm: 0, cy_mm: -67.5, cz_mm: 0, why: "Worn ports are not worth reusing alone.", reuse_idea: "none", test: "none" },
      { name: "Back cover", kind: "shell", where: "visible", fate: "recycle", material: "Glass or plastic", color: "#30343b", shape: "box", w_mm: 71, h_mm: 143, d_mm: 0.9, cx_mm: 0, cy_mm: 0, cz_mm: -3.55, why: "Cracked cover; no reuse value.", reuse_idea: "none", test: "none" },
    ],
  }, "sample"),
  mouse: normalize({
    evidence: "Sample device.", is_electronic: true, name: "Wired USB mouse", model_guess: "Generic optical, two buttons + wheel", category: "Computer accessory", confidence: 0.95,
    summary: "A simple USB mouse: a shell, one controller board that already speaks USB, a scroll wheel encoder and an optical sensor.",
    body_shape: "dome", size_w_mm: 62, size_h_mm: 38, size_d_mm: 115, corner_radius_mm: 24, body_color: "#2b2d33",
    safety: "No battery. Safe to open with a small screwdriver.",
    parts: [
      { name: "Top shell", kind: "shell", where: "visible", fate: "recycle", material: "ABS plastic", color: "#2b2d33", shape: "box", w_mm: 62, h_mm: 32, d_mm: 115, cx_mm: 0, cy_mm: 3, cz_mm: 0, why: "Plastic housing; recycle unless reused as a cradle.", reuse_idea: "none", test: "none" },
      { name: "Scroll wheel and encoder", kind: "wheel", where: "visible", fate: "reuse", material: "Rubber, plastic, metal contacts", color: "#1b1b1f", shape: "cylinder", w_mm: 8, h_mm: 20, d_mm: 20, cx_mm: 0, cy_mm: 6, cz_mm: -30, why: "Already sends clean scroll steps over USB.", reuse_idea: "Map dial for a library exhibit", test: "Scroll five clicks on a test page." },
      { name: "Micro switches", kind: "switch", where: "inside", fate: "reuse", material: "Plastic, metal", color: "#26262c", shape: "box", w_mm: 40, h_mm: 7, d_mm: 8, cx_mm: 0, cy_mm: -7.5, cz_mm: -45, why: "Click switches outlive the mouse.", reuse_idea: "Arcade-style buttons", test: "Click both buttons on a test page." },
      { name: "Optical sensor", kind: "lens", where: "inside", fate: "recycle", material: "Silicon, plastic lens", color: "#b8d4ff", shape: "box", w_mm: 12, h_mm: 7, d_mm: 12, cx_mm: 0, cy_mm: -7.5, cz_mm: 10, why: "Not needed for a dial, and hard to reuse alone.", reuse_idea: "none", test: "none" },
      { name: "Controller board", kind: "board", where: "inside", fate: "reuse", material: "PCB", color: "#14532d", shape: "box", w_mm: 48, h_mm: 1.6, d_mm: 74, cx_mm: 0, cy_mm: -12.2, cz_mm: -6, why: "Keeping the board intact means nothing to program.", reuse_idea: "Any USB input device", test: "Pointer moves when plugged in." },
      { name: "USB cable", kind: "cable", where: "visible", fate: "reuse", material: "Copper, PVC", color: "#1d1d22", shape: "cylinder", w_mm: 4, h_mm: 4, d_mm: 9, cx_mm: 0, cy_mm: -2, cz_mm: -52, why: "Working cables are always useful.", reuse_idea: "Power or data lead", test: "Pointer moves when plugged in." },
      { name: "Base plate", kind: "shell", where: "visible", fate: "recycle", material: "ABS plastic", color: "#222429", shape: "box", w_mm: 62, h_mm: 3, d_mm: 115, cx_mm: 0, cy_mm: -17.5, cz_mm: 0, why: "Plastic housing.", reuse_idea: "none", test: "none" },
    ],
  }, "sample"),
};
