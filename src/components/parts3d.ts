import * as THREE from "three";
import type { PartKind, TPart, Teardown } from "../teardown";

/*
  Procedural parts for the teardown. Gemini reports each part's kind, colour, shape, material and size;
  a builder per kind models it from those, so the result looks like the scanned device and not a stock one.

  Every builder works in a canonical frame: u along x, v along y, t along z. `buildPart` picks which real
  axis z stands for (the stack axis for housings and frames, the round axis for cylinders, else the
  thinnest side) and turns the group to match. Canonical +z always points along the real + axis.
*/

type Mat = THREE.MeshPhysicalMaterial;
type Axis = 0 | 1 | 2;

/* ---------- shared geometry ---------- */

// unit shapes, scaled per mesh, so a board full of chips costs one geometry
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 28).rotateX(Math.PI / 2); // axis along z

function box(m: THREE.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(BOX, m);
  o.scale.set(w, h, d);
  o.position.set(x, y, z);
  return o;
}
function can(m: THREE.Material, du: number, dv: number, len: number, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(CYL, m);
  o.scale.set(du, dv, len);
  o.position.set(x, y, z);
  return o;
}
const std = (color: string, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness });

/** Trace a rounded rectangle centred on the origin. */
function rr<T extends THREE.Path>(s: T, w: number, h: number, r: number): T {
  const x = -w / 2, y = -h / 2, q = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001));
  s.moveTo(x + q, y); s.lineTo(x + w - q, y); s.quadraticCurveTo(x + w, y, x + w, y + q);
  s.lineTo(x + w, y + h - q); s.quadraticCurveTo(x + w, y + h, x + w - q, y + h);
  s.lineTo(x + q, y + h); s.quadraticCurveTo(x, y + h, x, y + h - q);
  s.lineTo(x, y + q); s.quadraticCurveTo(x, y, x + q, y);
  return s;
}

export function roundedPlate(w: number, h: number, d: number, r: number) {
  const q = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001));
  const bev = Math.min(0.04, d / 3, q / 2);
  const depth = Math.max(0.004, d - bev * 2);
  const g = new THREE.ExtrudeGeometry(rr(new THREE.Shape(), w, h, q), { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** A rounded rectangle with a rounded window cut out: frame rails and tub walls. */
function ring(w: number, h: number, r: number, wall: number, depth: number) {
  const s = rr(new THREE.Shape(), w, h, r);
  s.holes.push(rr(new THREE.Path(), w - wall * 2, h - wall * 2, Math.max(0.001, r - wall)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** The photographed face: a flat rounded rectangle whose UVs span the whole image. */
export function skinPlate(w: number, h: number, r: number) {
  const g = new THREE.ShapeGeometry(rr(new THREE.Shape(), w, h, r), 8);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
  return g;
}

/* ---------- colour and finish ---------- */

const DEFAULT_COLOR: Record<PartKind, string> = {
  screen: "#0b0c10", battery: "#b9bbc3", board: "#1d5c3a", camera: "#1c1c21", speaker: "#2a2a30", mic: "#9a9ba3", motor: "#a5a6ae",
  fan: "#2b2b31", switch: "#26262c", cable: "#c9772e", port: "#c9cad1", wheel: "#1b1b1f", shell: "#3a3d44", frame: "#8d9098",
  antenna: "#c9a24a", coil: "#c47a4a", capacitor: "#2c3e66", heatsink: "#a5a6ae", keys: "#1f1f24", lens: "#b8d4ff", drive: "#9fa3ab",
  psu: "#8d9098", chip: "#15151a", generic: "#4a4d55",
};
const METAL_KINDS = new Set<PartKind>(["motor", "port", "heatsink", "frame", "psu", "drive", "mic", "coil", "antenna"]);

const FINISH: [RegExp, Partial<Mat>][] = [
  [/alumin|steel|metal|magnes|titan|copper|brass|zinc|iron|nickel/, { metalness: 0.9, roughness: 0.34 }],
  [/glass|sapphire|acrylic/, { metalness: 0.1, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.05 }],
  [/rubber|silicone|foam|fabric|paper/, { metalness: 0, roughness: 0.9 }],
  [/plastic|abs|polycarb|nylon|pvc|resin/, { metalness: 0.05, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 }],
];
const hsl = { h: 0, s: 0, l: 0 };

/** The part's own material: Gemini's colour (lifted when too dark for the dark stage) and a finish from its material text. */
function partMaterial(p: TPart, t: Teardown): Mat {
  const own = p.color ?? ((p.kind === "shell" || p.kind === "frame" || p.hollow) ? t.body_color : null) ?? DEFAULT_COLOR[p.kind];
  const m = new THREE.MeshPhysicalMaterial({ color: own, roughness: 0.5, metalness: 0.05 });
  m.color.getHSL(hsl, THREE.SRGBColorSpace);
  // a screen is black glass when the device is off: a saturated colour is what was on the display in the photo
  if (p.kind === "screen" && hsl.s > 0.25 && hsl.l > 0.12) { m.color.set(DEFAULT_COLOR.screen); m.color.getHSL(hsl, THREE.SRGBColorSpace); }
  if (hsl.l < 0.12) m.color.setHSL(hsl.h, hsl.s, 0.12 + hsl.l * 0.4, THREE.SRGBColorSpace);
  // the material named first is what the part is mostly made of
  const text = p.material.toLowerCase();
  let best = -1, at = Infinity;
  FINISH.forEach(([re], i) => { const j = text.search(re); if (j >= 0 && j < at) { at = j; best = i; } });
  if (p.kind === "screen" || p.kind === "lens") best = 1;
  else if (p.kind === "board") best = -2;
  if (best >= 0) Object.assign(m, FINISH[best][1]);
  else if (best === -1 && METAL_KINDS.has(p.kind)) Object.assign(m, FINISH[0][1]);
  return m;
}

/* ---------- builders (canonical frame: u × v × t) ---------- */

interface Ctx {
  u: number; v: number; t: number;
  mat: Mat;
  round: boolean; // Gemini says the part is a cylinder
  r: number; // corner radius for plates
  out: 1 | -1; // which way the part's outer face points along z
  seed: number; // from the part id, for deterministic detail
  small: boolean; // only a few centimetres across in real life
  hollow: boolean; open: 1 | -1; wall: number; body: Teardown["body_shape"];
}
type Build = (c: Ctx) => THREE.Object3D[];

const plate = (c: Ctx, r = c.r) => new THREE.Mesh(roundedPlate(c.u, c.v, c.t, r), c.mat);
const dia = (c: Ctx) => Math.min(c.u, c.v);
function lcg(seed: number) {
  let s = (seed % 233280) + 7;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
}

/** The device's tub: a floor and walls, open on one side so the parts inside show when it lifts off. */
function tub(c: Ctx): THREE.Object3D[] {
  const s = c.open;
  if (c.body === "dome") {
    const g = new THREE.SphereGeometry(0.5, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX((-s * Math.PI) / 2);
    // a plain half-ellipsoid leaves the corners of the footprint bare, so parts there poke through:
    // square the footprint off (superellipse) and fill out the shoulders
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), rho = Math.hypot(x, y) * 2;
      if (rho < 1e-4) continue;
      const ca = Math.abs(x) * 2 / rho, sa = Math.abs(y) * 2 / rho;
      const f = Math.pow(rho, -0.3) / Math.pow(ca ** 4 + sa ** 4, 0.25);
      pos.setXY(i, x * f, y * f);
    }
    g.computeVertexNormals();
    g.scale(c.u, c.v, c.t * 2).translate(0, 0, (s * c.t) / 2);
    c.mat.side = THREE.DoubleSide;
    return [new THREE.Mesh(g, c.mat)];
  }
  if (c.t <= c.wall * 2) return [plate(c)];
  const floorZ = -s * (c.t / 2 - c.wall / 2);
  if (c.body === "cylinder") {
    const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 40, 1, true).rotateX(Math.PI / 2).scale(c.u, c.v, c.t);
    c.mat.side = THREE.DoubleSide;
    return [new THREE.Mesh(g, c.mat), can(c.mat, c.u, c.v, c.wall, 0, 0, floorZ)];
  }
  const floor = new THREE.Mesh(roundedPlate(c.u, c.v, c.wall, c.r), c.mat);
  floor.position.z = floorZ;
  const walls = new THREE.Mesh(ring(c.u, c.v, c.r, c.wall, c.t - c.wall), c.mat);
  walls.position.z = (s * c.wall) / 2;
  return [floor, walls];
}

const builders: Record<PartKind, Build> = {
  screen: (c) => {
    // glass slab with a thin bezel around a dark glossy panel
    const bz = Math.max(0.04, dia(c) * 0.035);
    const panel = new THREE.Mesh(skinPlate(c.u - bz * 2, c.v - bz * 2, Math.max(0.01, c.r - bz)), new THREE.MeshPhysicalMaterial({ color: "#06080d", roughness: 0.08, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide }));
    panel.position.z = c.out * (c.t / 2 + 0.006);
    return [plate(c), panel];
  },
  battery: (c) => {
    c.mat.metalness = Math.max(c.mat.metalness, 0.55); c.mat.roughness = 0.42;
    const label = std("#1c1c22", 0.1, 0.6), tab = std("#c47a4a", 0.9, 0.3);
    if (c.round) return [can(c.mat, c.u, c.v, c.t * 0.94, 0, 0, -c.t * 0.03), can(label, c.u * 1.01, c.v * 1.01, c.t * 0.5), can(tab, c.u * 0.35, c.v * 0.35, c.t * 0.06, 0, 0, c.t * 0.47)];
    const body = new THREE.Mesh(roundedPlate(c.u, c.v * 0.96, c.t, dia(c) * 0.07), c.mat);
    body.position.y = -c.v * 0.02;
    return [body, box(label, c.u * 0.72, c.v * 0.26, 0.01, 0, 0, c.out * (c.t / 2 + 0.004)), box(tab, c.u * 0.24, c.v * 0.05, c.t * 0.3, c.u * 0.18, c.v * 0.475, 0)];
  },
  board: (c) => {
    c.mat.roughness = 0.6; c.mat.metalness = 0.15;
    const th = Math.min(c.t, Math.max(0.03, dia(c) * 0.03)), top = -c.t / 2 + th, room = c.t - th;
    const out: THREE.Object3D[] = [box(c.mat, c.u, c.v, th, 0, 0, top - th / 2)];
    if (room < 0.01) return out;
    const chip = std("#15151a", 0.3, 0.4), shield = std("#b9bbc3", 0.9, 0.3), pad = std("#d8b24a", 0.9, 0.35);
    const rnd = lcg(c.seed), n = 4 + (c.seed % 3);
    // one chip per cell of a 3 × 2 grid, so they never overlap
    for (let i = 0; i < n; i++) {
      const w = (0.14 + rnd() * 0.12) * c.u, h = (0.18 + rnd() * 0.18) * c.v, hh = room * (0.45 + rnd() * 0.5);
      const x = (((i % 3) + 0.5) / 3 - 0.5) * c.u + (rnd() - 0.5) * c.u * 0.04, y = (i < 3 ? -0.24 : 0.24) * c.v + (rnd() - 0.5) * c.v * 0.04;
      out.push(box(i === 0 ? shield : chip, w, h, hh, x, y, top + hh / 2));
    }
    for (let i = 0; i < 5; i++) out.push(box(pad, c.u * 0.035, c.v * 0.035, room * 0.12, (rnd() - 0.5) * c.u * 0.86, (i % 2 ? 0.46 : -0.46) * c.v, top + room * 0.06));
    return out;
  },
  camera: (c) => {
    const d = dia(c), z = c.out * c.t * 0.5;
    const glass = new THREE.MeshPhysicalMaterial({ color: "#101a30", roughness: 0.03, metalness: 0.2, clearcoat: 1 });
    const body = c.round ? can(c.mat, c.u, c.v, c.t * 0.9, 0, 0, -c.out * c.t * 0.05) : plate(c, d * 0.2);
    return [body, can(std("#9a9ba3", 0.9, 0.3), d * 0.74, d * 0.74, c.t * 0.08, 0, 0, z - c.out * c.t * 0.04), can(glass, d * 0.52, d * 0.52, c.t * 0.1, 0, 0, z - c.out * c.t * 0.03)];
  },
  speaker: (c) => {
    const dark = std("#0c0c0f", 0.2, 0.7), z = c.out * (c.t / 2 + 0.003);
    const out: THREE.Object3D[] = [c.round ? can(c.mat, c.u, c.v, c.t) : plate(c, dia(c) * 0.18)];
    const long = c.u >= c.v, n = 5;
    for (let i = 0; i < n; i++) {
      const k = ((i + 0.5) / n - 0.5) * 0.7, w = c.round ? 0.62 * Math.sqrt(1 - (k / 0.5) ** 2) : 0.78;
      out.push(long ? box(dark, c.u * w, c.v * 0.07, 0.008, 0, c.v * k, z) : box(dark, c.u * 0.07, c.v * w, 0.008, c.u * k, 0, z));
    }
    return out;
  },
  mic: (c) => [c.round ? can(c.mat, c.u, c.v, c.t) : plate(c, dia(c) * 0.15), can(std("#060608", 0.2, 0.6), dia(c) * 0.3, dia(c) * 0.3, 0.008, 0, 0, c.out * (c.t / 2 + 0.003))],
  motor: (c) => {
    const d = dia(c), shaft = std("#dcdde2", 1, 0.2);
    if (!c.round) return [plate(c, d * 0.12), can(shaft, d * 0.3, d * 0.3, c.t * 0.1, 0, 0, c.out * c.t * 0.46)];
    return [can(c.mat, c.u, c.v, c.t * 0.82, 0, 0, -c.t * 0.09), can(std("#2a2a30", 0.2, 0.5), c.u * 0.6, c.v * 0.6, c.t * 0.06, 0, 0, c.t * 0.35), can(shaft, d * 0.14, d * 0.14, c.t * 0.12, 0, 0, c.t * 0.44)];
  },
  fan: (c) => {
    const d = dia(c) * 0.96, tube = Math.min(c.t / 2, d * 0.04);
    const out: THREE.Object3D[] = [new THREE.Mesh(new THREE.TorusGeometry(d / 2 - tube, tube, 6, 28), c.mat), can(c.mat, d * 0.28, d * 0.28, c.t * 0.9)];
    const blade = std("#3a3a42", 0.1, 0.5);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2, b = box(blade, d * 0.3, d * 0.13, c.t * 0.12, Math.cos(a) * d * 0.29, Math.sin(a) * d * 0.29, 0);
      b.rotation.set(0.45, 0, a);
      out.push(b);
    }
    return out;
  },
  switch: (c) => [box(c.mat, c.u, c.v, c.t * 0.72, 0, 0, -c.out * c.t * 0.14), box(std("#d9d9de", 0.1, 0.4), c.u * 0.3, c.v * 0.3, c.t * 0.26, 0, 0, c.out * c.t * 0.36)],
  cable: (c) => {
    const end = std("#2a2a30", 0.3, 0.45);
    // a round lead, or a flat flex ribbon with a connector at each end
    if (c.round) return [can(c.mat, c.u, c.v, c.t * 0.8, 0, 0, c.t * 0.1), can(end, c.u * 1.0, c.v * 1.0, c.t * 0.2, 0, 0, -c.t * 0.4)];
    const long = c.u >= c.v, th = Math.min(c.t, Math.max(0.02, dia(c) * 0.08));
    const e = long ? box(end, c.u * 0.08, c.v, c.t) : box(end, c.u, c.v * 0.08, c.t), f = e.clone();
    e.position.set(long ? c.u * 0.46 : 0, long ? 0 : c.v * 0.46, 0);
    f.position.copy(e.position).negate();
    return [box(c.mat, long ? c.u * 0.92 : c.u * 0.86, long ? c.v * 0.86 : c.v * 0.92, th), e, f];
  },
  port: (c) => {
    // metal shell with the socket cavity on its narrowest free face
    const dark = std("#050506", 0.2, 0.6), d = dia(c);
    return [plate(c, d * 0.28), new THREE.Mesh(skinPlate(c.u * 0.74, c.v * 0.5, d * 0.2), Object.assign(dark, { side: THREE.DoubleSide })).translateZ(c.out * (c.t / 2 + 0.004))];
  },
  wheel: (c) => [can(c.mat, c.u, c.v, c.t), can(std("#3a3a42", 0.1, 0.8), c.u * 1.02, c.v * 1.02, c.t * 0.3), can(std("#b9bbc3", 0.9, 0.3), c.u * 0.22, c.v * 0.22, c.t * 1.0)],
  shell: (c) => (c.round ? [can(c.mat, c.u, c.v, c.t)] : [plate(c)]),
  frame: (c) => {
    const wall = Math.min(dia(c) * 0.3, Math.max(c.wall * 1.4, dia(c) * 0.045));
    return [new THREE.Mesh(ring(c.u, c.v, c.r, wall, c.t), c.mat)];
  },
  antenna: (c) => {
    const long = c.u >= c.v;
    return [box(c.mat, c.u, c.v, Math.min(c.t, Math.max(0.02, dia(c) * 0.2))), box(std("#2a2a30", 0.2, 0.5), long ? c.u * 0.1 : c.u, long ? c.v : c.v * 0.1, c.t, long ? -c.u * 0.45 : 0, long ? 0 : -c.v * 0.45, 0)];
  },
  coil: (c) => {
    const d = dia(c), tube = Math.min(c.t / 2, d * 0.035), out: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry((d / 2 - tube) * (1 - i * 0.17), tube, 6, 32), c.mat);
      m.scale.set(c.u / d, c.v / d, 1);
      out.push(m);
    }
    return out;
  },
  capacitor: (c) => {
    const top = std("#c9cad1", 0.9, 0.25), long = c.u >= c.v, n = c.round ? 1 : Math.max(1, Math.min(5, Math.round(Math.max(c.u, c.v) / dia(c))));
    const out: THREE.Object3D[] = [], d = dia(c) * 0.94;
    for (let i = 0; i < n; i++) {
      const k = ((i + 0.5) / n - 0.5) * Math.max(c.u, c.v), x = long ? k : 0, y = long ? 0 : k;
      out.push(can(c.mat, c.round ? c.u : d, c.round ? c.v : d, c.t * 0.94, x, y, -c.t * 0.03), can(top, d * 0.9, d * 0.9, c.t * 0.06, x, y, c.t * 0.47));
    }
    return out;
  },
  heatsink: (c) => {
    const long = c.u >= c.v, L = Math.max(c.u, c.v), n = Math.max(5, Math.min(12, Math.round(L / Math.max(0.12, c.t * 0.5))));
    const out: THREE.Object3D[] = [box(c.mat, c.u, c.v, c.t * 0.25, 0, 0, -c.out * c.t * 0.375)];
    for (let i = 0; i < n; i++) {
      const k = ((i + 0.5) / n - 0.5) * L;
      out.push(long ? box(c.mat, (L / n) * 0.4, c.v, c.t * 0.75, k, 0, c.out * c.t * 0.125) : box(c.mat, c.u, (L / n) * 0.4, c.t * 0.75, 0, k, c.out * c.t * 0.125));
    }
    return out;
  },
  keys: (c) => {
    const base = box(c.mat, c.u, c.v, c.t * 0.45, 0, 0, -c.out * c.t * 0.275);
    const rows = Math.max(1, Math.min(6, Math.round(c.v / Math.max(0.3, c.u / 14)))), cols = Math.max(3, Math.min(15, Math.round((c.u / c.v) * rows)));
    const cap = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
    cap.color.copy(c.mat.color).multiplyScalar(0.7).addScalar(0.01);
    const inst = new THREE.InstancedMesh(BOX, cap, cols * rows);
    const m = new THREE.Matrix4(), size = new THREE.Vector3((c.u / cols) * 0.84, (c.v / rows) * 0.82, c.t * 0.5), q = new THREE.Quaternion(), at = new THREE.Vector3();
    for (let r = 0, i = 0; r < rows; r++) for (let k = 0; k < cols; k++) inst.setMatrixAt(i++, m.compose(at.set(-c.u / 2 + (c.u / cols) * (k + 0.5), -c.v / 2 + (c.v / rows) * (r + 0.5), c.out * c.t * 0.2), q, size));
    return [base, inst];
  },
  lens: (c) => {
    Object.assign(c.mat, { transparent: true, opacity: 0.8 });
    return [c.round ? can(c.mat, c.u, c.v, c.t) : plate(c, dia(c) * 0.25)];
  },
  drive: (c) => {
    const z = c.out * (c.t / 2 + 0.004);
    // an M.2-style stick when small, else a metal box with a label
    if (c.small) {
      const long = c.u >= c.v, chip = std("#15151a", 0.3, 0.4);
      const stick = box(Object.assign(c.mat, { metalness: 0.15, roughness: 0.6 }), c.u, c.v, c.t * 0.5, 0, 0, -c.out * c.t * 0.25);
      return [stick, ...[-0.25, 0.1, 0.33].map((k) => box(chip, long ? c.u * 0.18 : c.u * 0.7, long ? c.v * 0.7 : c.v * 0.18, c.t * 0.45, long ? c.u * k : 0, long ? 0 : c.v * k, c.out * c.t * 0.22))];
    }
    return [plate(c, dia(c) * 0.04), box(std("#e6e6ea", 0.05, 0.7), c.u * 0.7, c.v * 0.5, 0.008, 0, 0, z)];
  },
  psu: (c) => {
    const dark = std("#0c0c0f", 0.3, 0.6), long = c.u >= c.v, out: THREE.Object3D[] = [plate(c, dia(c) * 0.04)], z = c.out * (c.t / 2 + 0.004);
    for (let i = 0; i < 6; i++) {
      const k = ((i + 0.5) / 6 - 0.5) * 0.6;
      out.push(long ? box(dark, c.u * 0.035, c.v * 0.6, 0.008, c.u * k, 0, z) : box(dark, c.u * 0.6, c.v * 0.035, 0.008, 0, c.v * k, z));
    }
    return out;
  },
  chip: (c) => [box(c.mat, c.u * 0.9, c.v * 0.9, c.t * 0.8, 0, 0, c.t * 0.1), box(std("#c9cad1", 0.9, 0.3), c.u, c.v, c.t * 0.18, 0, 0, -c.t * 0.41)],
  generic: (c) => (c.round ? [can(c.mat, c.u, c.v, c.t)] : [plate(c, Math.min(c.r, dia(c) * 0.12))]),
};

/** Which real axis a part's canonical z stands for. */
function partAxis(p: TPart, size: [number, number, number], stack: Axis): Axis {
  if (p.hollow || p.kind === "frame") return stack;
  if (p.shape === "cylinder") {
    // the round axis is the one whose other two sides match best
    const skew = (a: number, b: number) => Math.max(a, b) / Math.max(1e-6, Math.min(a, b));
    const s = [skew(size[1], size[2]), skew(size[0], size[2]), skew(size[0], size[1])];
    return s[0] <= s[1] && s[0] <= s[2] ? 0 : s[1] <= s[2] ? 1 : 2;
  }
  const m = Math.min(size[0], size[1], size[2]);
  return size[stack] <= m * 1.001 ? stack : size[0] === m ? 0 : size[1] === m ? 1 : 2;
}

/**
 * Build a part that fills a box of `size` scene units (`k` scene units per millimetre).
 * Returns a group centred on the origin; every mesh carries userData.id for picking.
 */
export function buildPart(p: TPart, t: Teardown, size: [number, number, number], k: number): THREE.Group {
  const stack = t.stack as Axis;
  const ax = partAxis(p, size, stack);
  const [u, v, th] = ax === 0 ? [size[2], size[1], size[0]] : ax === 1 ? [size[0], size[2], size[1]] : [size[0], size[1], size[2]];
  const largest = Math.max(t.size.w, t.size.h, t.size.d);
  // plates that span the device face get its real corner radius; smaller parts a modest one
  const frac = ax === 0 ? p.d * p.h : ax === 1 ? p.w * p.d : p.w * p.h;
  const spans = ax === stack && frac > 0.72;
  const r = Math.min(Math.min(u, v) / 2, spans ? Math.max(0.02, t.corner_mm * k) : Math.min(u, v) * 0.1);
  let seed = 0;
  for (let i = 0; i < p.id.length; i++) seed = (seed * 31 + p.id.charCodeAt(i)) % 9973;
  const c: Ctx = {
    u, v, t: th, mat: partMaterial(p, t), round: p.shape === "cylinder", r, seed,
    out: (ax === 0 ? p.x : ax === 1 ? p.y : p.z) < -1e-4 ? -1 : 1,
    small: Math.max(p.mm.w, p.mm.h, p.mm.d) < 90 && Math.min(p.mm.w, p.mm.h, p.mm.d) < 5,
    hollow: p.hollow, open: p.open, wall: Math.min(3, Math.max(0.6, largest * 0.012)) * k, body: t.body_shape,
  };
  const inner = new THREE.Group();
  (p.hollow ? tub(c) : builders[p.kind](c)).forEach((o) => inner.add(o));
  if (ax === 0) inner.rotation.y = Math.PI / 2;
  if (ax === 1) inner.rotation.x = -Math.PI / 2;
  inner.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.userData.id = p.id; });
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

/** Soft round shadow under the model, so it sits on the floor instead of floating. */
let shadowTex: THREE.Texture | null = null;
export function contactShadow(radius: number) {
  if (!shadowTex) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!, grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(0,0,0,.55)"); grd.addColorStop(0.6, "rgba(0,0,0,.18)"); grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}
