// Scene model for the workbench: part ids, assembly steps, part poses, dimension overlays and the
// procedural donor mouse. Everything here is in the backend frame (docs/SPEC.md "Geometry frame"):
// mm, Z up (z = 0 is the table), Y from the mouse's front edge (cable end) to its rear, X centred,
// +X to your right when you look at the front.
import { BufferGeometry, CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, Vector3 } from 'three'
import type { CradleDerived, CradleNumericKey, CradleParams, FieldGuide } from '../../api/types'

export type PartId = 'mouse' | 'wheel' | 'cable' | 'plug' | 'cradle' | 'feet'
export type ViewMode = 'recovered' | 'finished'
export type Vec3 = [number, number, number]

export const PART_IDS: PartId[] = ['mouse', 'wheel', 'cable', 'plug', 'cradle', 'feet']

export const PART_INFO: Record<PartId, { name: string; detail: string }> = {
  mouse: { name: 'Mouse shell and board', detail: 'Keeps its board, buttons and cable together.' },
  wheel: { name: 'Scroll wheel', detail: 'The dial you turn. Each notch sends one zoom step over USB.' },
  cable: { name: 'USB cable', detail: 'Leaves through the notch in the cradle’s front wall.' },
  plug: { name: 'USB plug', detail: 'Plugs into the laptop. No drivers or code needed.' },
  cradle: { name: 'Snap-on cradle', detail: 'Holds the mouse steady and leaves the wheel exposed.' },
  feet: { name: 'Rubber feet', detail: 'Stop the dial sliding when you turn the wheel.' },
}

/** The derived cradle dimensions the scene and diagrams use. */
export type SceneDims = Pick<
  CradleDerived,
  | 'outer_width'
  | 'outer_length'
  | 'outer_height'
  | 'front_inner_height'
  | 'rear_inner_height'
  | 'step_y'
  | 'window_length'
  | 'window_width'
  | 'window_center_y'
  | 'cable_notch_width'
  | 'cable_notch_height'
>

/** Rubber-foot thickness; the bench top sits this far below z = 0 so the feet rest on it. */
export const FOOT_H = 1.6
export const FOOT_R = 4
export const BENCH_Z = -FOOT_H

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smoothstep = (t: number) => {
  const k = clamp(t, 0, 1)
  return k * k * (3 - 2 * k)
}
export const easeInOut = (t: number) => {
  const k = clamp(t, 0, 1)
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
}
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

/** Stand-in for MeshResponse.derived until the first mesh arrives (or if the server is down). */
export function estimateDims(p: CradleParams): SceneDims {
  const windowLength = p.wheel_slot_length + 2 * p.wheel_clearance
  const front = p.front_height + p.top_gap
  const rear = Math.max(front, p.mouse_height + p.top_gap)
  return {
    outer_width: p.cradle_width + 2 * p.wall,
    outer_length: p.mouse_length + 2 * (p.end_clearance + p.wall),
    outer_height: rear + p.deck,
    front_inner_height: front,
    rear_inner_height: rear,
    step_y: Math.min(0.8 * p.mouse_length, p.wheel_offset + windowLength / 2 + 4),
    window_length: windowLength,
    window_width: p.wheel_slot_width + 2 * p.wheel_clearance,
    window_center_y: p.wheel_offset,
    cable_notch_width: p.cable_exit_width,
    cable_notch_height: p.cable_exit_height + p.cable_diameter / 2 + 1.5,
  }
}

// ------------------------------------------------------------------ donor mouse shape

/** Approximate donor shell, built from the cradle params so it lines up with the cradle. */
export interface DonorShape {
  length: number
  /** Footprint half-width at y. */
  halfWidth: (y: number) => number
  /** Centreline top height at y (top edges rounded at the front and rear). */
  height: (y: number) => number
  /** Height of the widest point of the cross-section at y (the snap ridges sit just under it). */
  wideZ: (y: number) => number
}

const Q_TOP = 2.4 // cross-section exponent above the widest point (rounded dome)
const Q_BOTTOM = 5 // below it (flat underside with a tight edge radius)

export function donorShape(
  p: Pick<CradleParams, 'mouse_length' | 'mouse_width' | 'mouse_height' | 'front_height' | 'snap_height'>,
  stepY: number,
): DonorShape {
  const L = p.mouse_length
  const H = p.mouse_height
  const front = Math.min(p.front_height, H) // the shell must stay under the low front deck
  const edge = Math.min(0.55 * H, front)
  const ys = clamp(stepY, 0.12 * L, 0.8 * L)
  const yp = Math.min(0.92 * L, Math.max(0.6 * L, ys + 0.08 * L))
  const rear = 0.6 * H

  // Rises from the front edge to front_height by step_y, peaks at mouse_height, falls to the rear.
  const profile = (y: number) => {
    if (y <= ys) return edge + (front - edge) * Math.sin((clamp(y / ys, 0, 1) * Math.PI) / 2)
    if (y <= yp) return front + (H - front) * smoothstep((y - ys) / (yp - ys))
    const t = clamp((y - yp) / (L - yp), 0, 1)
    return H - (H - rear) * t * t
  }
  const wide = (h: number) => Math.min(Math.max(p.snap_height + 2, 3), 0.45 * h)
  const rollFront = 0.06 * L
  const rollRear = 0.1 * L
  const height = (y: number) => {
    const h = profile(y)
    const d = Math.min(y / rollFront, (L - y) / rollRear)
    if (d >= 1) return h
    const zw = wide(h)
    return zw + (h - zw) * Math.sqrt(Math.max(0, 1 - (1 - Math.max(0, d)) ** 2))
  }

  // Plan view: blunt superellipse ends, a little narrower at the buttons than at the palm.
  const raw = (y: number) => {
    const u = clamp(y / L, 0, 1)
    const e = Math.abs(2 * u - 1)
    return Math.cbrt(Math.max(0, 1 - e ** 3)) * (0.84 + 0.16 * smoothstep(u / 0.62))
  }
  let peak = 0
  for (let i = 0; i <= 200; i++) peak = Math.max(peak, raw((i / 200) * L))
  const a = p.mouse_width / 2

  return {
    length: L,
    halfWidth: (y) => (a * raw(y)) / peak,
    height,
    wideZ: (y) => wide(profile(y)),
  }
}

/** Top-surface height of the shell at (x, y). */
export function surfaceZ(shape: DonorShape, x: number, y: number): number {
  const hw = shape.halfWidth(y)
  const h = shape.height(y)
  const zw = Math.min(shape.wideZ(y), h)
  if (hw <= 1e-6) return h
  const c = Math.min(1, Math.abs(x) / hw) ** (Q_TOP / 2)
  return zw + (h - zw) * Math.sqrt(Math.max(0, 1 - c * c)) ** (2 / Q_TOP)
}

/** Closed shell mesh: superellipse cross-sections lofted along Y (denser near the ends). */
export function buildShellGeometry(shape: DonorShape, stations = 72, ring = 56): BufferGeometry {
  const L = shape.length
  const positions = new Float32Array((stations + 1) * ring * 3)
  for (let i = 0; i <= stations; i++) {
    const y = (L * (1 - Math.cos((Math.PI * i) / stations))) / 2
    const hw = shape.halfWidth(y)
    const h = shape.height(y)
    const zw = Math.min(shape.wideZ(y), h)
    for (let j = 0; j < ring; j++) {
      const th = (2 * Math.PI * j) / ring
      const c = Math.cos(th)
      const s = Math.sin(th)
      const top = s >= 0
      const q = top ? Q_TOP : Q_BOTTOM
      const x = hw * Math.sign(c) * Math.abs(c) ** (2 / q)
      const z = top ? zw + (h - zw) * Math.abs(s) ** (2 / q) : zw - zw * Math.abs(s) ** (2 / q)
      positions.set([x, y, z], (i * ring + j) * 3)
    }
  }
  const indices: number[] = []
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * ring + j
      const b = i * ring + ((j + 1) % ring)
      const c = (i + 1) * ring + j
      const d = (i + 1) * ring + ((j + 1) % ring)
      indices.push(a, c, b, b, c, d) // counter-clockwise seen from outside
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

/** Button split lines and the wheel slot outline, drawn just above the shell surface. */
export function shellLines(
  shape: DonorShape,
  p: Pick<CradleParams, 'wheel_offset' | 'wheel_slot_length' | 'wheel_slot_width'>,
): Vec3[][] {
  const L = shape.length
  const lift = 0.35
  const on = (x: number, y: number): Vec3 => [x, y, surfaceZ(shape, x, y) + lift]
  const along = (y0: number, y1: number) => Array.from({ length: 17 }, (_, i) => on(0, y0 + ((y1 - y0) * i) / 16))
  const slotFront = p.wheel_offset - p.wheel_slot_length / 2 - 1.5
  const slotRear = p.wheel_offset + p.wheel_slot_length / 2 + 1.5
  const buttonsEnd = clamp(Math.max(slotRear + 8, 0.42 * L), 0.2 * L, 0.8 * L)
  const lines: Vec3[][] = []
  if (slotFront > 3) lines.push(along(2, slotFront))
  if (buttonsEnd > slotRear + 2) lines.push(along(slotRear, buttonsEnd))
  const hw = 0.94 * shape.halfWidth(buttonsEnd)
  lines.push(Array.from({ length: 25 }, (_, i) => on(-hw + (2 * hw * i) / 24, buttonsEnd)))

  const x0 = p.wheel_slot_width / 2
  const y0 = p.wheel_offset - p.wheel_slot_length / 2
  const y1 = p.wheel_offset + p.wheel_slot_length / 2
  const slot: Vec3[] = []
  for (let i = 0; i <= 8; i++) slot.push(on(-x0, y0 + ((y1 - y0) * i) / 8))
  for (let i = 0; i <= 4; i++) slot.push(on(-x0 + (2 * x0 * i) / 4, y1))
  for (let i = 0; i <= 8; i++) slot.push(on(x0, y1 - ((y1 - y0) * i) / 8))
  for (let i = 0; i <= 4; i++) slot.push(on(x0 - (2 * x0 * i) / 4, y0))
  lines.push(slot)
  return lines
}

// ----------------------------------------------------------------------- wheel

export interface WheelSpec {
  radius: number
  width: number
  y: number
  z: number
}

/** The wheel sits at wheel_offset and pokes about 3 mm above front_height. */
export function wheelSpec(p: CradleParams): WheelSpec {
  const radius = clamp(p.wheel_slot_length / 2 - 1, 5, 16)
  return {
    radius,
    width: clamp(p.wheel_slot_width - 2.5, 3, 14),
    y: p.wheel_offset,
    z: p.front_height + 3 - radius,
  }
}

const WHEEL_SEGMENTS = 96
const RIDGE = 0.7

/** Ridged cylinder with its axle along X. */
export function buildWheelGeometry(radius: number, width: number): BufferGeometry {
  const g = new CylinderGeometry(radius, radius, width, WHEEL_SEGMENTS, 1)
  const pos = g.attributes.position
  const step = (2 * Math.PI) / WHEEL_SEGMENTS
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const r = Math.hypot(x, z)
    if (r < radius * 0.5) continue // cap centres
    const k = Math.round(((Math.atan2(z, x) + 2 * Math.PI) % (2 * Math.PI)) / step) % WHEEL_SEGMENTS
    const f = (Math.floor(k / 2) % 2 === 0 ? radius : radius - RIDGE) / r
    pos.setXYZ(i, x * f, pos.getY(i), z * f)
  }
  g.rotateZ(Math.PI / 2)
  g.computeVertexNormals()
  return g
}

// ---------------------------------------------------------------- cable and plug

/** Cable path: leaves the front at (cable_exit_offset, 0, cable_exit_height), drops to the table, curves away. */
export function cableCurve(
  p: Pick<CradleParams, 'cable_exit_offset' | 'cable_exit_height' | 'cable_diameter' | 'end_clearance' | 'wall'>,
  layout: ViewMode,
): CatmullRomCurve3 {
  const ox = p.cable_exit_offset
  const ch = p.cable_exit_height
  const r = p.cable_diameter / 2
  const out = p.end_clearance + p.wall // outer face of the cradle's front wall is at y = -out
  const low = r + 0.25 * Math.max(0, ch - r)
  const pts: Vec3[] =
    layout === 'finished'
      ? [
          [ox, 3, ch],
          [ox, -out - 4, ch],
          [ox, -out - 13, low],
          [ox + 1, -out - 22, r],
          [ox + 10, -out - 40, r],
          [ox + 30, -out - 54, r],
          [ox + 54, -out - 60, r],
        ]
      : [
          [ox, 3, ch],
          [ox, -8, ch],
          [ox - 1, -16, low],
          [ox - 6, -26, r],
          [ox - 24, -40, r],
          [ox - 50, -44, r],
          [ox - 72, -36, r],
        ]
  return new CatmullRomCurve3(
    pts.map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    'centripetal',
  )
}

export function plugPlacement(curve: CatmullRomCurve3): { at: Vec3; angle: number } {
  const end = curve.getPoint(1)
  const t = curve.getTangent(1)
  return { at: [end.x, end.y, 0], angle: Math.atan2(t.y, t.x) }
}

export function feetPositions(p: CradleParams, d: SceneDims): Vec3[] {
  const L = p.mouse_length
  const x = d.outer_width / 2 - FOOT_R
  const y0 = (L - d.outer_length) / 2 + FOOT_R
  const y1 = (L + d.outer_length) / 2 - FOOT_R
  const z = -FOOT_H / 2
  return [
    [-x, y0, z],
    [x, y0, z],
    [-x, y1, z],
    [x, y1, z],
  ]
}

// ------------------------------------------------------------------- assembly steps

interface StepScene {
  /** Where the cradle is; `from` makes it the moving piece. */
  cradle: { at: 'beside' | 'above' | 'resting' | 'placed'; from?: 'above' | 'resting' }
  feet: 'hidden' | 'moving' | 'placed'
  /** Start angle (rad, about the cable exit) when the cable and plug swing into line with the notch. */
  cableSwing?: number
  focus: PartId[]
  moving: PartId[]
  spinWheel?: boolean
}

export interface StepDef {
  n: number
  title: string
  /** Instruction; `tabs` is true when the cradle has screw tabs. */
  instruction: (tabs: boolean) => string
  /** null: step 1 builds it from the scroll test result. */
  fits: string | null
  scene: StepScene
}

export const STEPS: StepDef[] = [
  {
    n: 1,
    title: 'Check the tested mouse',
    instruction: () =>
      'Your mouse already passed the scroll test, so its board, wheel, buttons and cable stay together. Unplug it and wipe the shell so the cradle grips it.',
    fits: null,
    scene: { cradle: { at: 'beside' }, feet: 'hidden', focus: ['mouse', 'wheel'], moving: [], spinWheel: true },
  },
  {
    n: 2,
    title: 'Make the cradle',
    instruction: () =>
      'Print the cradle from the Export tab, or cut the cardboard version. Print the small fit sample first and try it on the front of the mouse.',
    fits: 'The fit sample clicks onto the mouse and the wheel turns without rubbing.',
    scene: { cradle: { at: 'beside' }, feet: 'hidden', focus: ['cradle'], moving: [] },
  },
  {
    n: 3,
    title: 'Lay the cable in the notch',
    instruction: () =>
      'Run the cable straight out of the front of the mouse, in line with the notch in the cradle’s front wall, and let it lie flat.',
    fits: 'The cable leaves the front in a straight line and lies flat where the notch will sit.',
    scene: { cradle: { at: 'above' }, feet: 'hidden', cableSwing: -0.75, focus: ['cable', 'plug'], moving: ['cable', 'plug'] },
  },
  {
    n: 4,
    title: 'Lower the cradle over the mouse',
    instruction: () =>
      'Hold the cradle level above the mouse, front over front, and lower it straight down. The open bottom drops over the mouse and the notch drops over the cable.',
    fits: 'The wheel rises through the window, centred, with a gap all round.',
    scene: { cradle: { at: 'resting', from: 'above' }, feet: 'hidden', focus: ['cradle', 'wheel'], moving: ['cradle'] },
  },
  {
    n: 5,
    title: 'Press until it clicks',
    instruction: () => 'Press the rear deck down firmly until you hear both sides click.',
    fits: 'Both snap ridges click under the mouse’s sides, the cradle sits flat and the mouse doesn’t rock.',
    scene: { cradle: { at: 'placed', from: 'resting' }, feet: 'hidden', focus: ['cradle', 'mouse'], moving: ['cradle'] },
  },
  {
    n: 6,
    title: 'Fix it down',
    instruction: (tabs) =>
      tabs
        ? 'Stick four rubber feet under the corners, or screw the tabs to a board, so the dial stays put.'
        : 'Stick four rubber feet under the corners so the dial stays put.',
    fits: 'Turning the wheel doesn’t slide the dial.',
    scene: { cradle: { at: 'placed' }, feet: 'moving', focus: ['feet'], moving: ['feet'] },
  },
  {
    n: 7,
    title: 'Plug in and test the dial',
    instruction: () =>
      'Plug the USB cable into the laptop and open the city map. Each notch of the wheel zooms the map one step.',
    fits: 'Five notches zoom the map five steps.',
    scene: { cradle: { at: 'placed' }, feet: 'placed', focus: ['wheel'], moving: [], spinWheel: true },
  },
]

// ---------------------------------------------------------------------- poses

export interface Pose {
  visible: boolean
  offset: Vec3
  /** Rotation about the vertical axis through the part's pivot (the cable exit for cable and plug). */
  rotZ: number
}

export interface PartState {
  pose: Pose
  /** Set for the step's moving piece: it animates from here to `pose`. */
  from: Pose | null
}

export interface SceneLayout {
  parts: Record<PartId, PartState>
  /** Parts the current step is about (others fade). null outside the assembly guide. */
  focus: PartId[] | null
  moving: PartId[]
  spinWheel: boolean
}

/** Rotation pivot for each part (cable and plug swing about the cable exit). */
export function pivotOf(id: PartId, p: CradleParams): Vec3 {
  return id === 'cable' || id === 'plug' ? [p.cable_exit_offset, 0, 0] : [0, 0, 0]
}

export function sceneLayout(args: {
  view: ViewMode
  step: number | null
  explode: number
  params: CradleParams
  dims: SceneDims
}): SceneLayout {
  const { view, step, explode: e, dims: d } = args
  const pose = (offset: Vec3, visible = true, rotZ = 0): Pose => ({ visible, offset, rotZ })
  const finished = view === 'finished'
  // Exploded view: the cradle lifts, the cable and plug move forward, the feet drop away from the cradle.
  const cradleX: Vec3 = [0, 0, 70 * e]
  const cableX: Vec3 = [0, -36 * e, 0]
  const feetX: Vec3 = [0, 0, 46 * e]
  const parts: Record<PartId, PartState> = {
    mouse: { pose: pose([0, 0, 0]), from: null },
    wheel: { pose: pose([0, 0, 0]), from: null },
    cable: { pose: pose(cableX), from: null },
    plug: { pose: pose(cableX), from: null },
    cradle: { pose: pose(cradleX, finished), from: null },
    feet: { pose: pose(feetX, finished), from: null },
  }
  if (!finished || step === null) return { parts, focus: null, moving: [], spinWheel: false }

  const scene = STEPS[clamp(step, 1, STEPS.length) - 1].scene
  const cradleSpot: Record<StepScene['cradle']['at'], Vec3> = {
    beside: [d.outer_width + 26, 0, 0],
    above: [0, 0, 60],
    resting: [0, 0, 3], // sitting on the snap ridges, not clicked yet
    placed: [0, 0, 0],
  }
  parts.cradle = {
    pose: pose(add(cradleSpot[scene.cradle.at], cradleX)),
    from: scene.cradle.from ? pose(add(cradleSpot[scene.cradle.from], cradleX)) : null,
  }
  if (scene.cableSwing !== undefined) {
    parts.cable.from = pose(cableX, true, scene.cableSwing)
    parts.plug.from = pose(cableX, true, scene.cableSwing)
  }
  parts.feet = {
    pose: pose(feetX, scene.feet !== 'hidden'),
    from: scene.feet === 'moving' ? pose(add(feetX, [0, -28, 0])) : null,
  }
  return { parts, focus: scene.focus, moving: scene.moving, spinWheel: Boolean(scene.spinWheel) }
}

/** Where a point attached to a part ends up for a given pose. */
export function placePoint(point: Vec3, pose: Pose, pivot: Vec3): Vec3 {
  const dx = point[0] - pivot[0]
  const dy = point[1] - pivot[1]
  const c = Math.cos(pose.rotZ)
  const s = Math.sin(pose.rotZ)
  return [pivot[0] + dx * c - dy * s + pose.offset[0], pivot[1] + dx * s + dy * c + pose.offset[1], point[2] + pose.offset[2]]
}

// ------------------------------------------------------------ dimension overlays (3D)

export interface DimensionOverlay {
  lines: Vec3[][]
  label: Vec3
  /** Which part the overlay is attached to (it follows that part's pose). */
  on: 'mouse' | 'cradle'
}

const rect = (x0: number, x1: number, y0: number, y1: number, z: number): Vec3[] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
  [x0, y0, z],
]

/** Dimension line from a to b with short end ticks along `tick`. */
function dimLine(a: Vec3, b: Vec3, tick: Vec3): Vec3[][] {
  const t = (q: Vec3, s: number): Vec3 => [q[0] + tick[0] * s, q[1] + tick[1] * s, q[2] + tick[2] * s]
  return [
    [a, b],
    [t(a, -1), t(a, 1)],
    [t(b, -1), t(b, 1)],
  ]
}

/** The focused field drawn on the model: cradle width across the cradle, clearance as the window, cable fields at the notch. */
export function dimensionOverlay(key: CradleNumericKey, p: CradleParams, d: SceneDims, shape: DonorShape): DimensionOverlay | null {
  const L = p.mouse_length
  const halfW = p.mouse_width / 2
  const front = -(p.end_clearance + p.wall) - 0.6 // just in front of the cradle's front wall
  const side = Math.max(halfW, d.outer_width / 2) + 10
  const peakY = 0.6 * L
  const behindWheel = p.wheel_offset + p.wheel_slot_length / 2 + 2
  const notch = (): Vec3[] => {
    const x0 = p.cable_exit_offset - d.cable_notch_width / 2
    const x1 = p.cable_exit_offset + d.cable_notch_width / 2
    return [
      [x0, front, 0],
      [x0, front, d.cable_notch_height],
      [x1, front, d.cable_notch_height],
      [x1, front, 0],
    ]
  }
  switch (key) {
    case 'mouse_length':
      return { on: 'mouse', lines: dimLine([side, 0, 1], [side, L, 1], [3, 0, 0]), label: [side + 6, L / 2, 4] }
    case 'mouse_width': {
      const z = p.mouse_height + 8
      return { on: 'mouse', lines: dimLine([-halfW, peakY, z], [halfW, peakY, z], [0, 0, 3]), label: [0, peakY, z + 6] }
    }
    case 'mouse_height':
      return {
        on: 'mouse',
        lines: [...dimLine([side, peakY, 0], [side, peakY, p.mouse_height], [0, 3, 0]), [[0, peakY, p.mouse_height], [side, peakY, p.mouse_height]]],
        label: [side + 6, peakY, p.mouse_height / 2],
      }
    case 'front_height':
      return {
        on: 'mouse',
        lines: [
          ...dimLine([side, behindWheel, 0], [side, behindWheel, p.front_height], [0, 3, 0]),
          [[0, behindWheel, surfaceZ(shape, 0, behindWheel)], [side, behindWheel, p.front_height]],
        ],
        label: [side + 6, behindWheel, p.front_height / 2],
      }
    case 'wheel_offset':
      return {
        on: 'mouse',
        lines: [...dimLine([-side, 0, 1], [-side, p.wheel_offset, 1], [3, 0, 0]), [[-side, p.wheel_offset, 1], [0, p.wheel_offset, p.front_height]]],
        label: [-side - 6, p.wheel_offset / 2, 4],
      }
    case 'wheel_slot_length': {
      const z = p.front_height + 5
      const x = p.wheel_slot_width / 2 + 5
      const y0 = p.wheel_offset - p.wheel_slot_length / 2
      const y1 = p.wheel_offset + p.wheel_slot_length / 2
      return { on: 'mouse', lines: dimLine([x, y0, z], [x, y1, z], [2, 0, 0]), label: [x + 8, p.wheel_offset, z + 2] }
    }
    case 'wheel_slot_width': {
      const z = p.front_height + 5
      const y = p.wheel_offset - p.wheel_slot_length / 2 - 4
      const x = p.wheel_slot_width / 2
      return { on: 'mouse', lines: dimLine([-x, y, z], [x, y, z], [0, 2, 0]), label: [0, y - 6, z + 2] }
    }
    case 'cable_diameter': {
      const r = p.cable_diameter / 2 + 1
      const ring: Vec3[] = Array.from({ length: 25 }, (_, i) => {
        const a = (2 * Math.PI * i) / 24
        return [p.cable_exit_offset + r * Math.cos(a), front - 8, p.cable_exit_height + r * Math.sin(a)]
      })
      return { on: 'mouse', lines: [ring], label: [p.cable_exit_offset, front - 8, p.cable_exit_height + r + 6] }
    }
    case 'cable_exit_height': {
      const x = p.cable_exit_offset + d.cable_notch_width / 2 + 5
      return {
        on: 'mouse',
        lines: [...dimLine([x, front - 2, 0], [x, front - 2, p.cable_exit_height], [2, 0, 0]), [[p.cable_exit_offset, front - 2, p.cable_exit_height], [x, front - 2, p.cable_exit_height]]],
        label: [x + 7, front - 2, p.cable_exit_height / 2],
      }
    }
    case 'cradle_width': {
      const z = d.outer_height + 8
      const y = 0.75 * L
      const x = p.cradle_width / 2
      return {
        on: 'cradle',
        lines: [...dimLine([-x, y, z], [x, y, z], [0, 0, 3]), [[-x, y, z], [-x, y, d.outer_height]], [[x, y, z], [x, y, d.outer_height]]],
        label: [0, y, z + 6],
      }
    }
    case 'wheel_clearance': {
      const z = d.front_inner_height + p.deck + 0.4
      const x = d.window_width / 2
      return {
        on: 'cradle',
        lines: [rect(-x, x, d.window_center_y - d.window_length / 2, d.window_center_y + d.window_length / 2, z)],
        label: [0, d.window_center_y - d.window_length / 2 - 6, z + 4],
      }
    }
    case 'cable_exit_offset':
      return {
        on: 'cradle',
        lines: [notch(), ...dimLine([0, front, d.cable_notch_height + 6], [p.cable_exit_offset, front, d.cable_notch_height + 6], [0, 0, 2])],
        label: [p.cable_exit_offset / 2, front, d.cable_notch_height + 12],
      }
    case 'cable_exit_width':
      return {
        on: 'cradle',
        lines: [notch(), ...dimLine([p.cable_exit_offset - d.cable_notch_width / 2, front, d.cable_notch_height + 5], [p.cable_exit_offset + d.cable_notch_width / 2, front, d.cable_notch_height + 5], [0, 0, 2])],
        label: [p.cable_exit_offset, front, d.cable_notch_height + 11],
      }
    case 'snap_height':
    case 'snap_depth': {
      const x = p.cradle_width / 2 - p.snap_depth
      const ridge = (sx: number): Vec3[] => [
        [sx * x, 0.2 * L, p.snap_height],
        [sx * x, 0.8 * L, p.snap_height],
      ]
      return { on: 'cradle', lines: [ridge(-1), ridge(1)], label: [x + 10, 0.5 * L, p.snap_height] }
    }
    case 'wall': {
      const z = d.outer_height + 5
      const y = 0.5 * L
      return { on: 'cradle', lines: dimLine([p.cradle_width / 2, y, z], [d.outer_width / 2, y, z], [0, 0, 2]), label: [d.outer_width / 2 + 8, y, z + 4] }
    }
    default:
      return null
  }
}

// ------------------------------------------------------------------ field helpers

export type DiagramView = 'top' | 'side' | 'front'

/** Views each field can be drawn in; the first one is the fallback when the guide's view isn't supported. */
const FIELD_VIEWS: Record<CradleNumericKey, DiagramView[]> = {
  mouse_length: ['top', 'side'],
  mouse_width: ['top', 'front'],
  mouse_height: ['side', 'front'],
  front_height: ['side'],
  wheel_offset: ['side', 'top'],
  wheel_slot_length: ['top', 'side'],
  wheel_slot_width: ['top', 'front'],
  cable_diameter: ['front', 'side'],
  cable_exit_height: ['side', 'front'],
  cradle_width: ['front', 'top'],
  wheel_clearance: ['top'],
  cable_exit_offset: ['front', 'top'],
  cable_exit_width: ['front'],
  wall: ['front', 'top'],
  deck: ['side', 'front'],
  top_gap: ['side', 'front'],
  end_clearance: ['side', 'top'],
  snap_depth: ['front'],
  snap_height: ['front', 'side'],
}

export function diagramViewFor(field: FieldGuide | null): DiagramView {
  if (!field) return 'top'
  const views = FIELD_VIEWS[field.key] ?? ['top']
  return field.view && views.includes(field.view) ? field.view : views[0]
}

/** True while cradle_width still follows the suggested mouse width + 1.0 mm. */
export const SUGGESTED_EXTRA_WIDTH = 1
export function followsSuggestedWidth(p: CradleParams): boolean {
  return Math.abs(p.cradle_width - (p.mouse_width + SUGGESTED_EXTRA_WIDTH)) < 0.05
}

export const mm = (v: number) => `${v.toFixed(1)} mm`

export function formatMinutes(total: number): string {
  const m = Math.max(1, Math.round(total))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

/** Rough fit-sample print time: its share of the cradle's length (the sample is a slice of the front). */
export function fitSampleMinutes(d: CradleDerived): number {
  const share = (d.fit_sample_y1 - d.fit_sample_y0) / Math.max(1, d.outer_length)
  return Math.max(5, Math.round(d.est_print_minutes * clamp(share, 0.05, 1)))
}
