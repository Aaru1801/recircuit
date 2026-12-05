/*
  Offline proof of the layout solver: `npm run check:layout`.
  Runs every saved Gemini answer in scripts/fixtures and the built-in samples through normalize(), then
  hostile inputs, and checks that the result could physically exist. Exits 1 with the case, parts and
  numbers on any failure. `npm run check:layout -- <dir>` (or LIVE_DIR) also checks raw live scans in <dir>.
*/
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FACES, applyTurn, solveLayout, worstOverlap, type Axis, type LayoutPart, type V3 } from "../src/layout";
import { SAMPLE_TEARDOWNS, normalize, type Box2, type Teardown } from "../src/teardown";

const DIR = join(process.cwd(), "scripts", "fixtures");
const AXES: Axis[] = [0, 1, 2];
const AX = "xyz";
const EXPECT_SKIN: Record<string, boolean> = {
  "iphone-x": true, "ipod-touch": true, // head-on and the box matches the face
  "mac-mini": false, "apple-tv": false, "airport-time-capsule": false, // not head-on
  "macbook-pro-14": false, // box shape doesn't match the face
};

const failures: string[] = [];
const known: string[] = []; // problems outside layout.ts: printed every run, never hidden
const f1 = (n: number) => n.toFixed(2);

interface P { name: string; kind: string; c: V3; s: V3; hollow: boolean; housing: boolean; layer: number; placed: string; box: Box2 | null }
const partsMm = (t: Teardown): P[] => {
  const size: V3 = [t.size.w, t.size.h, t.size.d];
  return t.parts.map((p) => ({
    name: `"${p.name}"`, kind: p.kind, hollow: p.hollow, housing: p.kind === "shell" || p.kind === "frame", layer: p.layer, placed: p.placed, box: p.box,
    c: [p.x * size[0], p.y * size[1], p.z * size[2]], s: [p.w * size[0], p.h * size[1], p.d * size[2]],
  }));
};

/** Every number anywhere in the result must be finite. */
function nonFinite(v: unknown, path = "t"): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? null : `${path} = ${v}`;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { const r = nonFinite(v[i], `${path}[${i}]`); if (r) return r; } return null; }
  if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) { const r = nonFinite(x, `${path}.${k}`); if (r) return r; } }
  return null;
}

/** Which pairs must not share space: solids with solids, and solids with thin housing pieces (cover plates). */
function solidFlags(t: Teardown, ps: P[]) {
  const size: V3 = [t.size.w, t.size.h, t.size.d];
  // a tub and a full-depth frame surround the parts; they are meant to contain them
  return ps.map((p) => ({ c: p.c, s: p.s, solid: !p.hollow && !(p.housing && p.s[t.stack] >= 0.5 * size[t.stack]), group: p.housing ? 1 : 0 }));
}

function check(name: string, t: Teardown, raw: Record<string, unknown> | null): string {
  const fail = (m: string) => failures.push(`${name}: ${m}`);
  const size: V3 = [t.size.w, t.size.h, t.size.d];
  const ps = partsMm(t);
  const bad = nonFinite(t);
  if (bad) fail(`non-finite number at ${bad}`);

  // a. inside the device box
  for (const p of ps) for (const k of AXES) {
    const out = Math.abs(p.c[k]) + p.s[k] / 2 - size[k] / 2;
    if (out > 0.1) fail(`a. ${p.name} sticks out of the device by ${f1(out)} mm on ${AX[k]} (centre ${f1(p.c[k])}, size ${f1(p.s[k])}, device ${size[k]})`);
    if (!(p.s[k] > 0)) fail(`a. ${p.name} has size ${p.s[k]} on ${AX[k]}`);
  }

  // b. no interpenetration
  const w = worstOverlap(solidFlags(t, ps));
  if (w.mm > 0.3) fail(`b. ${ps[w.a].name} and ${ps[w.b].name} interpenetrate by ${f1(w.mm)} mm (centres ${ps[w.a].c.map(f1)} / ${ps[w.b].c.map(f1)}, sizes ${ps[w.a].s.map(f1)} / ${ps[w.b].s.map(f1)})`);

  // c. layers
  if (!Number.isInteger(t.layers) || t.layers < 1) fail(`c. layers = ${t.layers}`);
  if (ps.length >= 3 && t.layers < 2) fail(`c. ${ps.length} parts but only ${t.layers} layer`);
  for (const p of ps) if (!Number.isInteger(p.layer) || p.layer < 0 || p.layer >= t.layers) fail(`c. ${p.name} has layer ${p.layer} of ${t.layers}`);
  // layers count up along +stack; the tub is filed at its closed end, not by its centre
  const ordered = ps.filter((p) => !p.hollow);
  for (const p of ordered) for (const q of ordered) {
    if (p.layer < q.layer && p.c[t.stack] > q.c[t.stack] + 0.05) fail(`c. ${p.name} (layer ${p.layer}, ${AX[t.stack]} ${f1(p.c[t.stack])}) is above ${q.name} (layer ${q.layer}, ${AX[t.stack]} ${f1(q.c[t.stack])})`);
  }
  const hollows = ps.filter((p) => p.hollow);
  for (const h of hollows) {
    const open = t.parts[ps.indexOf(h)].open;
    if (h.layer !== (open === 1 ? 0 : t.layers - 1)) fail(`c. tub ${h.name} opens ${open} but is layer ${h.layer} of ${t.layers}`);
  }

  // d. parts placed from the photo keep the in-plane centre the photo gave them
  const dev = raw && Array.isArray(raw.device_box) ? (raw.device_box as number[]).map((n) => n / 1000) : null;
  if (t.skin && dev) {
    const F = FACES[t.skin.face];
    for (const p of ps) {
      if (p.placed !== "photo" || !p.box) continue;
      const u = ((p.box[1] + p.box[3]) / 2 - dev[1]) / (dev[3] - dev[1]) - 0.5, v = ((p.box[0] + p.box[2]) / 2 - dev[0]) / (dev[2] - dev[0]) - 0.5;
      const [fu, fv] = applyTurn(t.skin.turn, u, v);
      for (const [k, want] of [[F.a, fu * F.as * size[F.a]], [F.b, fv * F.bs * size[F.b]]] as [Axis, number][]) {
        const lim = size[k] / 2 - p.s[k] / 2; // a box that pokes past the device edge is pulled back inside
        const off = Math.abs(p.c[k] - Math.min(lim, Math.max(-lim, want)));
        if (off > 0.02 * size[k]) fail(`d. ${p.name} was placed from the photo at ${AX[k]} ${f1(want)} but ended at ${f1(p.c[k])} (off ${f1(off)} mm, limit ${f1(0.02 * size[k])})`);
      }
    }
  } else if (ps.some((p) => p.placed === "photo")) fail("d. parts are marked as placed from the photo but there is no skin");
  if (t.layout.fromPhoto !== ps.filter((p) => p.placed === "photo").length) fail(`d. fromPhoto ${t.layout.fromPhoto} does not match the parts marked "photo"`);

  // e. skin
  if (name in EXPECT_SKIN && !!t.skin !== EXPECT_SKIN[name]) fail(`e. skin should be ${EXPECT_SKIN[name] ? "set" : "null"} but is ${t.skin ? `${t.skin.face} ${JSON.stringify(t.skin.turn)}` : "null"}`);

  // f. one tub for box and dome bodies with a shell
  if (hollows.length > 1) fail(`f. ${hollows.length} hollow tubs: ${hollows.map((h) => h.name).join(", ")}`);
  if ((t.body_shape === "box" || t.body_shape === "dome") && ps.some((p) => p.kind === "shell") && hollows.length !== 1) {
    fail(`f. ${t.body_shape} body with shells ${ps.filter((p) => p.kind === "shell").map((p) => `${p.name} ${p.s.map(f1)}`).join(", ")} in ${size} got ${hollows.length} tubs`);
  }

  const turn = t.skin ? `${t.skin.face} ${t.skin.turn.swap ? "swap " : ""}${t.skin.turn.su > 0 ? "+" : "-"}u${t.skin.turn.sv > 0 ? "+" : "-"}v` : "none";
  return [name.padEnd(22), String(ps.length).padStart(5), AX[t.stack].padStart(5), String(t.layers).padStart(6), `${t.layout.fromPhoto} / ${t.layout.moved} / ${t.layout.squeezed}`.padStart(11), f1(w.mm).padStart(10), `  ${turn}`].join(" ");
}

console.log(["case".padEnd(22), "parts", "stack", "layers", "photo/mv/sq", "overlap mm", "  skin"].join(" "));

// fixtures: real Gemini answers
for (const file of readdirSync(DIR).filter((f) => f.endsWith(".json")).sort()) {
  const name = file.replace(/\.json$/, "");
  const f = JSON.parse(readFileSync(join(DIR, file), "utf8")) as { model?: string; imageAspect?: number; teardown: Record<string, unknown> };
  const t = normalize(f.teardown, "gemini", f.model, f.imageAspect ?? null);
  console.log(check(name, t, f.teardown));
  // g. deterministic
  if (JSON.stringify(t) !== JSON.stringify(normalize(f.teardown, "gemini", f.model, f.imageAspect ?? null))) failures.push(`${name}: g. normalize gave two different results for the same input`);
}

// live answers: raw scans saved like the fixtures ({ model, imageAspect, teardown }) in a directory given as the
// first argument or LIVE_DIR (`npm run check:layout -- <dir>`). Same checks, plus a comparison with the fixture.
const LIVE = process.argv[2] ?? process.env.LIVE_DIR;
const liveRows: string[] = [];
if (LIVE) {
  const words = (v: unknown) => new Set(String(v ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const isBox = (v: unknown) => Array.isArray(v) && v.length === 4 && v.every((n) => Number.isFinite(n)) && v[2] > v[0] && v[3] > v[1];
  for (const file of readdirSync(LIVE).filter((f) => f.endsWith(".json")).sort()) {
    const name = file.replace(/\.json$/, "");
    const live = JSON.parse(readFileSync(join(LIVE, file), "utf8")) as { model?: string; imageAspect?: number; teardown?: Record<string, unknown> };
    const raw = live.teardown;
    if (!raw || typeof raw !== "object") { failures.push(`live:${name}: no "teardown" object in ${file}`); continue; }
    const t = normalize(raw, "gemini", live.model, live.imageAspect ?? null);
    console.log(check(`live:${name}`, t, raw));
    const parts = Array.isArray(raw.parts) ? (raw.parts as Record<string, unknown>[]) : [];
    const boxes = parts.filter((p) => p.where === "visible" && isBox(p.box_2d)).length;
    const res: Record<string, boolean | null> = { device: null, dims: null, parts: parts.length >= 8, boxes: isBox(raw.device_box) && boxes >= 1 };
    if (!res.parts) failures.push(`live:${name}: only ${parts.length} parts (need 8)`);
    if (!res.boxes) failures.push(`live:${name}: 2D boxes missing (device_box ${JSON.stringify(raw.device_box)}, ${boxes} visible parts with box_2d)`);
    let worst = NaN, fxSkin = "-";
    try {
      const fx = JSON.parse(readFileSync(join(DIR, file), "utf8")) as { model?: string; imageAspect?: number; teardown: Record<string, unknown> };
      // same device: most of the words of the shorter name appear in the other one
      const a = words(raw.name), b = words(fx.teardown.name);
      const shared = [...a].filter((x) => b.has(x)).length;
      res.device = shared >= 0.6 * Math.max(1, Math.min(a.size, b.size));
      if (!res.device) failures.push(`live:${name}: named "${raw.name}" but the fixture is "${fx.teardown.name}"`);
      worst = Math.max(...(["size_w_mm", "size_h_mm", "size_d_mm"] as const).map((k) => Math.abs(num(raw[k]) - num(fx.teardown[k])) / num(fx.teardown[k])));
      res.dims = worst <= 0.05;
      if (!res.dims) failures.push(`live:${name}: size ${raw.size_w_mm} x ${raw.size_h_mm} x ${raw.size_d_mm} mm is ${f1(worst * 100)}% off the fixture's ${fx.teardown.size_w_mm} x ${fx.teardown.size_h_mm} x ${fx.teardown.size_d_mm} (limit 5%)`);
      fxSkin = normalize(fx.teardown, "gemini", fx.model, fx.imageAspect ?? null).skin?.face ?? "none";
    } catch {
      known.push(`live:${name}: no fixture ${file} to compare with`);
    }
    const mark = (v: boolean | null) => (v === null ? "  -  " : v ? "pass " : "FAIL ");
    liveRows.push([name.padEnd(22), String(live.model ?? "?").padEnd(24), mark(res.device).padEnd(7), `${mark(res.dims)}${Number.isNaN(worst) ? "" : `${f1(worst * 100)}%`}`.padEnd(12), `${mark(res.parts)}${parts.length}`.padEnd(9), `${mark(res.boxes)}${boxes}`.padEnd(9), `${raw.view_face}${raw.view_head_on ? " head-on" : ""}`.padEnd(14), `${t.skin?.face ?? "none"} (fixture ${fxSkin})`].join(" "));
  }
}

// samples: hand-made, so the solver should have nothing to repair
for (const [name, t] of Object.entries(SAMPLE_TEARDOWNS)) {
  console.log(check(`sample:${name}`, t, null));
  if (t.layout.moved || t.layout.squeezed) failures.push(`sample:${name}: i. a hand-made sample needed moved ${t.layout.moved}, squeezed ${t.layout.squeezed}`);
}

// h. hostile input: must not throw, must stay finite, must be quick
const part = (o: Record<string, unknown> = {}) => ({ name: "p", kind: "board", where: "inside", shape: "box", w_mm: 30, h_mm: 20, d_mm: 5, cx_mm: 0, cy_mm: 0, cz_mm: 0, ...o });
const base = { size_w_mm: 100, size_h_mm: 60, size_d_mm: 20, body_shape: "box", view_face: "front", view_head_on: true, device_box: [100, 100, 700, 900] };
const shell = part({ kind: "shell", where: "visible", w_mm: 100, h_mm: 60, d_mm: 20, box_2d: [100, 100, 700, 900] });
const door = part({ kind: "shell", where: "visible", w_mm: 30, h_mm: 20, d_mm: 2, cz_mm: -9 }); // a small housing piece: an obstacle, not an envelope
const HOSTILE: Record<string, unknown> = {
  "null": null,
  "empty object": {},
  "no parts": { ...base, parts: [] },
  "parts not a list": { ...base, parts: "none" },
  "one part": { ...base, parts: [part()] },
  "missing fields": { parts: [{}, { name: 3 }, { kind: "nope", where: 7 }] },
  "zero and negative": { size_w_mm: 0, size_h_mm: -5, size_d_mm: 0, parts: [part({ w_mm: 0, h_mm: -3, d_mm: 0 }), part({ w_mm: -1 }), shell] },
  "NaN and Infinity": { size_w_mm: NaN, size_h_mm: Infinity, size_d_mm: -Infinity, device_box: [NaN, 0, 1000, Infinity], parts: [part({ w_mm: NaN, cx_mm: Infinity, cy_mm: -Infinity, box_2d: [NaN, NaN, NaN, NaN] }), shell] },
  "strings for numbers": { size_w_mm: "100", size_h_mm: "tall", size_d_mm: null, device_box: "all of it", view_face: 4, parts: [part({ w_mm: "30", cx_mm: "left", box_2d: ["0", "0", "1000", "1000"] }), shell] },
  "40 parts": { ...base, parts: Array.from({ length: 40 }, (_, i) => part({ cx_mm: (i % 8) * 10 - 35, cy_mm: (i % 5) * 10 - 20, ...(i ? { kind: "chip" } : shell) })) },
  "all at the origin": { ...base, parts: [shell, ...Array.from({ length: 15 }, () => part())] },
  "bigger than the device": { ...base, parts: [shell, ...Array.from({ length: 6 }, (_, i) => part({ w_mm: 500, h_mm: 500, d_mm: 500, where: i % 2 ? "inside" : "visible", box_2d: [0, 0, 1000, 1000] }))] },
  "degenerate boxes": { ...base, device_box: [500, 500, 500, 500], parts: [shell, part({ where: "visible", box_2d: [10, 10, 10, 10] }), part({ where: "visible", box_2d: [900, 900, 100, 100] })] },
  "small shell piece": { ...base, body_shape: "slab", parts: [door, part({ cz_mm: -8 }), part({ cz_mm: -8, cx_mm: 5 })] },
  "tiny device": { size_w_mm: 5, size_h_mm: 3, size_d_mm: 3, parts: [shell, part(), part(), part()] },
};
let slowest = 0;
for (const [name, raw] of Object.entries(HOSTILE)) {
  try {
    const t0 = performance.now();
    const t = normalize(raw, "gemini", "check", name === "NaN and Infinity" ? NaN : 4 / 3);
    const ms = performance.now() - t0;
    slowest = Math.max(slowest, ms);
    if (ms >= 50) failures.push(`hostile "${name}": h. took ${f1(ms)} ms (limit 50)`);
    console.log(check(`hostile:${name}`.slice(0, 22), t, raw as Record<string, unknown> | null));
  } catch (e) {
    failures.push(`hostile "${name}": h. threw ${(e as Error).stack ?? e}`);
  }
}
// normalize keeps 16 parts; the solver itself must also survive a crowd it was never meant to hold
try {
  const crowd: LayoutPart[] = Array.from({ length: 40 }, (_, i) => ({ kind: i ? "chip" : "shell", where: "inside", c: [0, 0, 0], s: i ? [30, 20, 5] : [100, 60, 20], box: null }));
  const t0 = performance.now();
  const r = solveLayout({ size: [100, 60, 20], parts: crowd, view: null, deviceBox: null, imageAspect: null });
  const ms = performance.now() - t0;
  slowest = Math.max(slowest, ms);
  const bad = nonFinite(r);
  if (bad) failures.push(`solver with 40 parts at the origin: h. non-finite ${bad}`);
  if (ms >= 50) failures.push(`solver with 40 parts at the origin: h. took ${f1(ms)} ms (limit 50)`);
  console.log(`solver, 40 parts at the origin: ${f1(ms)} ms, moved ${r.stats.moved}, squeezed ${r.stats.squeezed}, ${r.layers} layers (too many to fit: overlap not asserted)`);
} catch (e) {
  failures.push(`solver with 40 parts at the origin: h. threw ${(e as Error).stack ?? e}`);
}
console.log(`slowest hostile case: ${f1(slowest)} ms`);

if (liveRows.length) console.log(`\nLIVE against fixtures (${LIVE}):\n${["case".padEnd(22), "model".padEnd(24), "device ", "size        ", "parts    ", "2D boxes ", "view          ", "skin"].join(" ")}\n${liveRows.join("\n")}`);

if (known.length) console.log(`\nKNOWN, outside src/layout.ts (${known.length}):\n${known.map((k) => `  - ${k}`).join("\n")}`);
if (failures.length) {
  console.error(`\nFAILED ${failures.length} check(s):\n${failures.map((f) => `  - ${f}`).join("\n")}`);
  process.exit(1);
}
console.log("\nlayout: all checks passed");
