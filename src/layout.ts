import type { Box2, Face, PartKind } from "./teardown";

/*
  Turns Gemini's part list into a layout that could physically exist.

  Gemini is good at naming parts, at real-world sizes and at 2D boxes in the photo, and weak at keeping
  3D coordinates consistent. So, working in millimetres:
    1. photo:    parts seen in a head-on photo are placed from their 2D boxes on the face that was shot
    2. housings: shells become the device envelope (a hollow tub) or flush cover plates
    3. contain:  everything else is kept inside the housing walls
    4. separate: solid parts that occupy the same space are pushed apart, then squeezed if there's no room
    5. layers:   parts are grouped into layers along the thin axis, which is how the model explodes

  Pure functions, no DOM and no three.js: `npm run check:layout` runs this against fixtures.
*/

export type V3 = [number, number, number];
export type Axis = 0 | 1 | 2;

/** One of the 8 ways a rectangular crop can sit on a face: an optional transpose, then flips. */
export interface Turn { swap: boolean; su: 1 | -1; sv: 1 | -1 }
export const NO_TURN: Turn = { swap: false, su: 1, sv: 1 };

export interface LayoutPart {
  kind: PartKind;
  where: "visible" | "inside";
  c: V3; // centre, mm from the device centre
  s: V3; // full size, mm
  box: Box2 | null; // in the photo, 0..1
}

export interface LaidPart {
  c: V3;
  s: V3;
  placed: "photo" | "estimate";
  layer: number;
  hollow: boolean;
  open: 1 | -1;
}

export interface LayoutResult {
  parts: LaidPart[];
  stack: Axis;
  layers: number;
  /** set when the photo is head-on enough to place parts (and a skin) from it */
  skin: { face: Face; turn: Turn } | null;
  stats: { fromPhoto: number; moved: number; squeezed: number };
}

export interface LayoutInput {
  size: V3; // device w, h, d in mm
  parts: LayoutPart[];
  view: { face: Face; headOn: boolean } | null;
  deviceBox: Box2 | null;
  /** photo width / height in pixels; needed to compare the device box with the face it shows */
  imageAspect: number | null;
}

/**
 * How a face maps onto its photo crop. `n` is the face normal; `a` runs along the crop's u (right)
 * and `b` along its v (down), each with a sign, looking at the face from outside.
 */
export const FACES: Record<Face, { n: Axis; ns: 1 | -1; a: Axis; as: 1 | -1; b: Axis; bs: 1 | -1 }> = {
  front: { n: 2, ns: 1, a: 0, as: 1, b: 1, bs: -1 },
  back: { n: 2, ns: -1, a: 0, as: -1, b: 1, bs: -1 },
  top: { n: 1, ns: 1, a: 0, as: 1, b: 2, bs: 1 },
  bottom: { n: 1, ns: -1, a: 0, as: 1, b: 2, bs: -1 },
  right: { n: 0, ns: 1, a: 2, as: -1, b: 1, bs: -1 },
  left: { n: 0, ns: -1, a: 2, as: 1, b: 1, bs: -1 },
};

const TURNS: Turn[] = [false, true].flatMap((swap) => ([1, -1] as const).flatMap((su) => ([1, -1] as const).map((sv) => ({ swap, su, sv }))));

/** Crop coordinates (u right, v down, both -0.5..0.5) to face coordinates under a turn. */
export const applyTurn = (t: Turn, u: number, v: number): [number, number] => (t.swap ? [t.su * v, t.sv * u] : [t.su * u, t.sv * v]);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ASPECT_TOLERANCE = 0.3; // |ln ratio|: the box in the photo may be up to ~35% off the true face shape
const HOUSING: PartKind[] = ["shell", "frame"];

/** The axis parts stack and explode along: the device's thinnest side. */
export function stackAxis(size: V3): Axis {
  const [w, h, d] = size;
  return w <= h && w <= d ? 0 : h <= d ? 1 : 2;
}

const boxValid = (b: Box2 | null): b is Box2 => !!b && b[2] - b[0] > 0.01 && b[3] - b[1] > 0.01;

/**
 * Decide whether the photo shows one face squarely enough to measure from, and which way up.
 * The device box's shape must match the face (either way round); among the turns that fit, the one
 * that agrees best with Gemini's own 3D coordinates for the visible parts wins, upright by default.
 */
export function orientPhoto(input: LayoutInput): { face: Face; turn: Turn } | null {
  const { view, deviceBox, imageAspect, size, parts } = input;
  if (!view?.headOn || !boxValid(deviceBox) || !imageAspect) return null;
  const F = FACES[view.face];
  const bw = deviceBox[3] - deviceBox[1], bh = deviceBox[2] - deviceBox[0];
  if (bw * bh < 0.04) return null; // a device that small in the frame can't be measured
  const crop = (bw * imageAspect) / bh;
  const face = size[F.a] / size[F.b];
  const upright = Math.abs(Math.log(crop / face)) <= ASPECT_TOLERANCE;
  const sideways = Math.abs(Math.log(crop * face)) <= ASPECT_TOLERANCE;
  const candidates = TURNS.filter((t) => (t.swap ? sideways : upright));
  if (!candidates.length) return null;

  const seen = parts.filter((p) => p.where === "visible" && boxValid(p.box));
  const error = (t: Turn) => {
    let sum = 0, n = 0;
    for (const p of seen) {
      const [u, v] = cropCentre(p.box!, deviceBox);
      const [fu, fv] = applyTurn(t, u, v);
      const du = fu * F.as - p.c[F.a] / size[F.a], dv = fv * F.bs - p.c[F.b] / size[F.b];
      sum += du * du + dv * dv; n++;
    }
    return n ? sum / n : 0;
  };
  const isUpright = (t: Turn) => !t.swap && t.su === 1 && t.sv === 1;
  let best = candidates[0], bestErr = Infinity;
  for (const t of candidates) {
    // an unusual orientation has to explain the parts clearly better than the plain one
    const e = error(t) + (isUpright(t) ? 0 : 0.004);
    if (e < bestErr * (isUpright(t) ? 1 : 0.6) || bestErr === Infinity) { best = t; bestErr = e; }
  }
  return { face: view.face, turn: best };
}

/** Centre of a part's box inside the device's box, as crop coordinates -0.5..0.5. */
function cropCentre(b: Box2, dev: Box2): [number, number] {
  const u = ((b[1] + b[3]) / 2 - dev[1]) / (dev[3] - dev[1]) - 0.5;
  const v = ((b[0] + b[2]) / 2 - dev[0]) / (dev[2] - dev[0]) - 0.5;
  return [u, v];
}

interface Body {
  c: V3; s: V3;
  housing: boolean; // shell or frame: contains other parts, never pushed
  fixed: boolean; // the envelope, a full-depth frame or a flush cover plate: stays put, others move around it
  plate: boolean; // a housing piece that is a flat cover on one end of the stack: a layer of its own
  lock: [boolean, boolean, boolean]; // axes pinned by the photo
  hollow: boolean; open: 1 | -1;
  placed: "photo" | "estimate";
  min: V3; max: V3; // where its centre may go
  orig: V3;
}

const overlap = (a: Body, b: Body, k: Axis) => (a.s[k] + b.s[k]) / 2 - Math.abs(a.c[k] - b.c[k]);

export function solveLayout(input: LayoutInput): LayoutResult {
  const size = input.size;
  const stack = stackAxis(size);
  const plane = ([0, 1, 2] as Axis[]).filter((k) => k !== stack) as [Axis, Axis];
  const half: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const maxDim = Math.max(...size);
  const wall = clamp(0.012 * maxDim, 0.6, 3); // housing wall thickness, mm
  const eps = Math.max(0.05, maxDim * 0.0015);

  const bodies: Body[] = input.parts.map((p) => {
    // nothing is bigger than the device, and nothing is thinner than a sheet of foil
    const s = p.s.map((v, k) => clamp(v, Math.min(0.2, size[k]), size[k])) as V3;
    const c = p.c.map((v, k) => clamp(v, -half[k] + s[k] / 2, half[k] - s[k] / 2)) as V3;
    return { c, s, housing: HOUSING.includes(p.kind), fixed: false, plate: false, lock: [false, false, false], hollow: false, open: 1, placed: "estimate", min: [0, 0, 0], max: [0, 0, 0], orig: [...c] as V3 };
  });

  // 1. photo: visible parts go where their 2D boxes say, on the face that was photographed
  const skin = orientPhoto(input);
  let fromPhoto = 0;
  if (skin && input.deviceBox) {
    const F = FACES[skin.face], dev = input.deviceBox;
    input.parts.forEach((p, i) => {
      if (p.where !== "visible" || !boxValid(p.box)) return;
      const [u, v] = cropCentre(p.box, dev);
      if (Math.abs(u) > 0.6 || Math.abs(v) > 0.6) return; // a box outside the device is a mistake, not a measurement
      const su = (p.box[3] - p.box[1]) / (dev[3] - dev[1]), sv = (p.box[2] - p.box[0]) / (dev[2] - dev[0]);
      const [fu, fv] = applyTurn(skin.turn, u, v);
      const [fa, fb] = skin.turn.swap ? [sv, su] : [su, sv];
      const b = bodies[i];
      b.s[F.a] = clamp(fa * size[F.a], Math.min(0.2, size[F.a]), size[F.a]);
      b.s[F.b] = clamp(fb * size[F.b], Math.min(0.2, size[F.b]), size[F.b]);
      b.c[F.a] = clamp(fu * F.as * size[F.a], -half[F.a] + b.s[F.a] / 2, half[F.a] - b.s[F.a] / 2);
      b.c[F.b] = clamp(fv * F.bs * size[F.b], -half[F.b] + b.s[F.b] / 2, half[F.b] - b.s[F.b] / 2);
      b.lock[F.a] = b.lock[F.b] = true;
      b.placed = "photo";
      fromPhoto++;
    });
  }

  // 2. housings and cover plates
  const spans = (b: Body, f: number) => b.s[plane[0]] >= f * size[plane[0]] && b.s[plane[1]] >= f * size[plane[1]];
  const flushSide = (b: Body): 1 | -1 | 0 => {
    const reach = 0.15 * size[stack];
    if (half[stack] - (b.c[stack] + b.s[stack] / 2) <= reach) return 1;
    if (b.c[stack] - b.s[stack] / 2 + half[stack] <= reach) return -1;
    return 0;
  };
  const cover: Record<1 | -1, number> = { 1: 0, [-1]: 0 }; // thickness of the cover plate on each end of the stack
  const thickOf = (b: Body) => b.s[stack] / size[stack];
  // the main housing is the deepest shell that wraps the plane. Half of a two-part clamshell counts (each
  // half is just under 50% deep), or neither half would be the tub and both would crush the parts between them.
  const tub = bodies.reduce<Body | null>((best, b, i) => (input.parts[i].kind === "shell" && spans(b, 0.8) && thickOf(b) >= 0.3 && (!best || thickOf(b) > thickOf(best)) ? b : best), null);
  if (tub) { tub.c = [0, 0, 0]; tub.s = [...size] as V3; tub.hollow = true; tub.fixed = true; } // it is the device's envelope
  // housing plates first: they are the outside, so a screen or panel on the same end sits against their inner face
  for (const housings of [true, false]) bodies.forEach((b, i) => {
    if (b === tub || b.housing !== housings) return;
    if (!(b.housing ? spans(b, 0.8) : spans(b, 0.7))) return;
    const thick = thickOf(b);
    if (thick >= 0.5) { if (b.housing) { b.c[stack] = 0; b.fixed = true; } return; } // a full-depth frame, or a thick solid block
    // an internal board that happens to lie near the back is not a cover: it stays a normal part, inside the covers
    if (!b.housing && input.parts[i].where === "inside") return;
    const side = flushSide(b);
    if (!side) return;
    // the other half of a clamshell: the tub already is the whole envelope, so this half is only its lid
    if (b.housing && tub && thick >= 0.3) b.s[stack] = wall;
    const under = b.housing ? 0 : cover[side];
    if (under + b.s[stack] > 0.8 * size[stack]) return; // no depth left to be a cover
    if (b.housing && spans(b, 0.9)) for (const k of plane) { b.c[k] = 0; b.s[k] = size[k]; }
    b.c[stack] = side * (half[stack] - under - b.s[stack] / 2);
    b.fixed = true;
    b.plate = b.housing;
    cover[side] = b.housing ? Math.max(cover[side], b.s[stack]) : under + b.s[stack];
  });
  if (tub) {
    // the tub opens toward the cover that closes it; otherwise away from the face a device rests on or shows
    tub.open = cover[1] && !cover[-1] ? 1 : cover[-1] && !cover[1] ? -1 : stack === 1 ? -1 : 1;
    // the tub's own floor takes the place of a cover on its closed side
    const closed = -tub.open as 1 | -1;
    cover[closed] = Math.max(cover[closed], wall);
  }
  const enclosed = !!tub || bodies.some((b) => b.housing && spans(b, 0.8));
  // covers never take more than most of the depth, however thick Gemini made them
  const coverFit = Math.min(1, (0.8 * size[stack]) / Math.max(1e-6, cover[1] + cover[-1]));

  // 3. where each centre may go
  bodies.forEach((b, i) => {
    const inside = input.parts[i].where === "inside";
    for (const k of [0, 1, 2] as Axis[]) {
      let lo = -half[k], hi = half[k];
      if (!b.housing && !b.fixed) {
        if (k === stack) { lo += cover[-1] * coverFit; hi -= cover[1] * coverFit; }
        else if (inside && enclosed) { lo += wall; hi -= wall; }
      }
      b.s[k] = Math.min(b.s[k], hi - lo);
      b.min[k] = lo + b.s[k] / 2; b.max[k] = hi - b.s[k] / 2;
      b.c[k] = clamp(b.c[k], b.min[k], b.max[k]);
    }
  });

  // 4. push solid parts out of each other
  // thin housing pieces (cover plates, a battery door) are obstacles: they stay put and parts move off them.
  // The tub and full-depth frames surround the parts instead, so they take no part in this.
  const solids = bodies.filter((b) => !b.housing || (!b.hollow && b.s[stack] < 0.5 * size[stack]));
  const vol = (b: Body) => b.s[0] * b.s[1] * b.s[2];
  const colliding = (a: Body, b: Body) => ([0, 1, 2] as Axis[]).every((k) => overlap(a, b, k) > eps);
  const free = (b: Body, k: Axis) => !b.fixed && !b.housing && !b.lock[k];
  for (let iter = 0; iter < 80; iter++) {
    let any = false;
    for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i], b = solids[j];
      if (!colliding(a, b)) continue;
      const axes = ([0, 1, 2] as Axis[]).filter((k) => free(a, k) || free(b, k));
      if (!axes.length) continue;
      const k = axes.reduce((m, x) => (overlap(a, b, x) < overlap(a, b, m) ? x : m));
      const pen = overlap(a, b, k) + eps * 0.5;
      const dir = a.c[k] === b.c[k] ? (i % 2 ? 1 : -1) : Math.sign(a.c[k] - b.c[k]);
      const fa = free(a, k), fb = free(b, k);
      // the smaller part gives way more
      const shareA = fa && fb ? vol(b) / (vol(a) + vol(b)) : fa ? 1 : 0;
      a.c[k] = clamp(a.c[k] + dir * pen * shareA, a.min[k], a.max[k]);
      b.c[k] = clamp(b.c[k] - dir * pen * (1 - shareA), b.min[k], b.max[k]);
      any = true;
    }
    if (!any) break;
  }

  // no room left: squeeze what still collides along the axis where it collides least
  const shrunk = new Set<Body>();
  for (let round = 0; round < 4; round++) {
    let any = false;
    for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i], b = solids[j];
      if (!colliding(a, b)) continue;
      const k = ([0, 1, 2] as Axis[]).reduce((m, x) => (overlap(a, b, x) < overlap(a, b, m) ? x : m));
      const pen = overlap(a, b, k) + eps * 0.5;
      const dir = a.c[k] >= b.c[k] ? 1 : -1;
      const movable = [a, b].filter((x) => !x.fixed && !x.housing);
      if (!movable.length) continue;
      for (const x of movable) {
        const cut = Math.min(pen / movable.length, x.s[k] * 0.5);
        x.s[k] -= cut;
        x.c[k] += (x === a ? dir : -dir) * cut / 2;
        x.min[k] -= cut / 2; x.max[k] += cut / 2;
        shrunk.add(x);
      }
      any = true;
    }
    if (!any) break;
  }
  const squeezed = shrunk.size;

  // 5. layers along the stack axis: parts sharing a depth band sit side by side in one layer
  const order = bodies.filter((b) => !b.housing || b.plate).sort((p, q) => p.c[stack] - q.c[stack]);
  const layerOf = new Map<Body, number>();
  const bands: { lo: number; hi: number }[] = [];
  for (const b of order) {
    const lo = b.c[stack] - b.s[stack] / 2, hi = b.c[stack] + b.s[stack] / 2;
    const cur = bands[bands.length - 1];
    const shared = cur ? Math.min(hi, cur.hi) - Math.max(lo, cur.lo) : -1;
    if (cur && shared >= 0.5 * Math.min(hi - lo, cur.hi - cur.lo) - eps) {
      if (hi - lo > cur.hi - cur.lo) { cur.lo = lo; cur.hi = hi; } // the thickest member defines the band
      layerOf.set(b, bands.length - 1);
    } else {
      bands.push({ lo, hi });
      layerOf.set(b, bands.length - 1);
    }
  }
  // housings: the tub goes to its closed end, frames join the layer they surround
  let layers = bands.length;
  const shift = tub && tub.open === 1 ? 1 : 0; // a tub closed at the far end becomes layer 0
  for (const b of bodies) {
    if (!b.housing || b.plate) { layerOf.set(b, (layerOf.get(b) ?? 0) + shift); continue; }
    if (b === tub) continue;
    let near = 0, dist = Infinity;
    bands.forEach((band, i) => { const d = Math.abs((band.lo + band.hi) / 2 - b.c[stack]); if (d < dist) { dist = d; near = i; } });
    layerOf.set(b, near + shift);
  }
  if (tub) { layerOf.set(tub, tub.open === 1 ? 0 : layers); layers += 1; }
  layers = Math.max(1, layers);

  const moved = bodies.filter((b) => !b.hollow && Math.hypot(b.c[0] - b.orig[0], b.c[1] - b.orig[1], b.c[2] - b.orig[2]) > 0.03 * maxDim).length;
  return {
    parts: bodies.map((b) => ({ c: b.c, s: b.s, placed: b.placed, layer: layerOf.get(b) ?? 0, hollow: b.hollow, open: b.open })),
    stack, layers, skin,
    stats: { fromPhoto, moved, squeezed },
  };
}

/**
 * The deepest two solid parts still reach into each other, in mm (0 = clean), and which two. A pair only
 * counts when it overlaps on all three axes; its depth is the smallest of the three, which is how far one
 * would have to move to come free. Parts sharing a non-zero `group` (housing pieces) may touch. Used by checks.
 */
export function worstOverlap(parts: { c: V3; s: V3; solid: boolean; group?: number }[]): { mm: number; a: number; b: number } {
  const worst = { mm: 0, a: -1, b: -1 };
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if (!a.solid || !b.solid || (a.group && a.group === b.group)) continue;
    const mm = Math.min(...([0, 1, 2] as Axis[]).map((k) => (a.s[k] + b.s[k]) / 2 - Math.abs(a.c[k] - b.c[k])));
    if (mm > worst.mm) { worst.mm = mm; worst.a = i; worst.b = j; }
  }
  return worst;
}
