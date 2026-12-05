import { useId, useMemo } from 'react'
import type { CradleNumericKey, CradleParams, FieldGuide } from '../../api/types'
import { diagramViewFor, donorShape, mm, wheelSpec } from './model'
import type { DiagramView, DonorShape, SceneDims } from './model'
import styles from './Workbench.module.css'

// View-plane coordinates in mm: u runs right, v runs down.
//   top:   u = Y (front on the left), v = X (+X, your right seen from the front, points down)
//   side:  u = Y (front on the left), v = -Z
//   front: u = X, v = -Z
type Pt = [number, number]

interface Dim {
  a: Pt
  b: Pt
  label: string
  /** Extension lines from the feature to the dimension line. */
  ext?: Array<[Pt, Pt]>
}

interface Annotation {
  dims: Dim[]
  /** Outlines drawn in signal orange (window, notch, cable section, ridges). */
  marks: Pt[][]
}

const VB_W = 320
const VB_H = 196
const PAD = 22

const CRADLE_KEYS = new Set<CradleNumericKey>([
  'cradle_width',
  'wheel_clearance',
  'cable_exit_offset',
  'cable_exit_width',
  'wall',
  'deck',
  'top_gap',
  'end_clearance',
  'snap_depth',
  'snap_height',
])

const VIEW_NAME: Record<DiagramView, string> = {
  top: 'Top view, front on the left',
  side: 'Side view, front on the left',
  front: 'Front view, looking at the cable end',
}

const rectPts = (u0: number, u1: number, v0: number, v1: number): Pt[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
  [u0, v0],
]

function bodyOutline(view: DiagramView, shape: DonorShape): Pt[] {
  const L = shape.length
  const n = 48
  if (view === 'top') {
    const right: Pt[] = Array.from({ length: n + 1 }, (_, i) => [(L * i) / n, shape.halfWidth((L * i) / n)])
    return [...right, ...right.map(([u, v]): Pt => [u, -v]).reverse()]
  }
  if (view === 'side') {
    return [[0, 0], [L, 0], ...Array.from({ length: n + 1 }, (_, i): Pt => [L - (L * i) / n, -shape.height(L - (L * i) / n)])]
  }
  // Front view: the cross-section at the palm hump.
  const y = 0.6 * L
  const hw = shape.halfWidth(y)
  const h = shape.height(y)
  const zw = Math.min(shape.wideZ(y), h)
  return Array.from({ length: 65 }, (_, i): Pt => {
    const th = (2 * Math.PI * i) / 64
    const c = Math.cos(th)
    const s = Math.sin(th)
    const q = s >= 0 ? 2.4 : 5
    const x = hw * Math.sign(c) * Math.abs(c) ** (2 / q)
    const z = s >= 0 ? zw + (h - zw) * Math.abs(s) ** (2 / q) : zw - zw * Math.abs(s) ** (2 / q)
    return [x, -z]
  })
}

function cradleOutline(view: DiagramView, p: CradleParams, d: SceneDims): Pt[][] {
  const out = p.end_clearance + p.wall
  const half = p.cradle_width / 2
  if (view === 'top') {
    return [
      rectPts(-out, p.mouse_length + out, -(half + p.wall), half + p.wall),
      rectPts(-p.end_clearance, p.mouse_length + p.end_clearance, -half, half),
      rectPts(d.window_center_y - d.window_length / 2, d.window_center_y + d.window_length / 2, -d.window_width / 2, d.window_width / 2),
    ]
  }
  if (view === 'side') {
    const frontTop = d.front_inner_height + p.deck
    return [
      [
        [-out, 0],
        [-out, -frontTop],
        [d.step_y, -frontTop],
        [d.step_y, -d.outer_height],
        [p.mouse_length + out, -d.outer_height],
        [p.mouse_length + out, 0],
      ],
    ]
  }
  const x0 = p.cable_exit_offset - d.cable_notch_width / 2
  const x1 = p.cable_exit_offset + d.cable_notch_width / 2
  return [
    [
      [-(half + p.wall), 0],
      [-(half + p.wall), -d.outer_height],
      [half + p.wall, -d.outer_height],
      [half + p.wall, 0],
    ],
    [
      [-half, 0],
      [-half, -d.rear_inner_height],
      [half, -d.rear_inner_height],
      [half, 0],
    ],
    [
      [x0, 0],
      [x0, -d.cable_notch_height],
      [x1, -d.cable_notch_height],
      [x1, 0],
    ],
  ]
}

function annotate(key: CradleNumericKey, view: DiagramView, p: CradleParams, d: SceneDims): Annotation {
  const L = p.mouse_length
  const W = p.mouse_width
  const H = p.mouse_height
  const half = p.cradle_width / 2
  const out = p.end_clearance + p.wall
  const wheel = wheelSpec(p)
  const peakY = 0.6 * L
  const r = p.cable_diameter / 2
  const ox = p.cable_exit_offset
  const value = mm(p[key])
  const none: Annotation = { dims: [], marks: [] }
  const dims = (...list: Dim[]): Annotation => ({ dims: list, marks: [] })
  const ridge = (sx: number): Pt[] => [
    [sx * half, -p.snap_height - 1.6],
    [sx * (half - Math.max(p.snap_depth, 0.4)), -p.snap_height],
    [sx * half, -p.snap_height + 1.6],
  ]

  switch (key) {
    case 'mouse_length':
      return view === 'top'
        ? dims({ a: [0, -(W / 2 + 9)], b: [L, -(W / 2 + 9)], label: value, ext: [[[0, 0], [0, -(W / 2 + 9)]], [[L, 0], [L, -(W / 2 + 9)]]] })
        : dims({ a: [0, 9], b: [L, 9], label: value, ext: [[[0, 0], [0, 9]], [[L, 0], [L, 9]]] })
    case 'mouse_width': {
      if (view === 'top') return dims({ a: [peakY, -W / 2], b: [peakY, W / 2], label: value })
      return dims({ a: [-W / 2, 9], b: [W / 2, 9], label: value, ext: [[[-W / 2, -4], [-W / 2, 9]], [[W / 2, -4], [W / 2, 9]]] })
    }
    case 'mouse_height':
      return view === 'side'
        ? dims({ a: [L + 9, 0], b: [L + 9, -H], label: value, ext: [[[peakY, -H], [L + 9, -H]]] })
        : dims({ a: [W / 2 + 9, 0], b: [W / 2 + 9, -H], label: value, ext: [[[0, -H], [W / 2 + 9, -H]]] })
    case 'front_height': {
      const y = p.wheel_offset + p.wheel_slot_length / 2 + 2
      return dims({ a: [y, 0], b: [y, -p.front_height], label: value })
    }
    case 'wheel_offset':
      return view === 'side'
        ? dims({ a: [0, 9], b: [p.wheel_offset, 9], label: value, ext: [[[p.wheel_offset, -wheel.z], [p.wheel_offset, 9]]] })
        : dims({ a: [0, -(W / 2 + 9)], b: [p.wheel_offset, -(W / 2 + 9)], label: value, ext: [[[p.wheel_offset, 0], [p.wheel_offset, -(W / 2 + 9)]]] })
    case 'wheel_slot_length': {
      const u0 = p.wheel_offset - p.wheel_slot_length / 2
      const u1 = p.wheel_offset + p.wheel_slot_length / 2
      const v = view === 'top' ? -(p.wheel_slot_width / 2 + 7) : -(p.front_height + 9)
      return dims({ a: [u0, v], b: [u1, v], label: value })
    }
    case 'wheel_slot_width': {
      const w = p.wheel_slot_width / 2
      return view === 'top'
        ? dims({ a: [p.wheel_offset + p.wheel_slot_length / 2 + 7, -w], b: [p.wheel_offset + p.wheel_slot_length / 2 + 7, w], label: value })
        : dims({ a: [-w, -(p.front_height + 9)], b: [w, -(p.front_height + 9)], label: value })
    }
    case 'cable_diameter':
      if (view === 'front') {
        const ring = Array.from({ length: 33 }, (_, i): Pt => [ox + (r + 1) * Math.cos((Math.PI * i) / 16), -p.cable_exit_height + (r + 1) * Math.sin((Math.PI * i) / 16)])
        return { dims: [{ a: [ox - r, -p.cable_exit_height - r - 5], b: [ox + r, -p.cable_exit_height - r - 5], label: value }], marks: [ring] }
      }
      return dims({ a: [-12, -(p.cable_exit_height - r)], b: [-12, -(p.cable_exit_height + r)], label: value })
    case 'cable_exit_height':
      return view === 'side'
        ? dims({ a: [-10, 0], b: [-10, -p.cable_exit_height], label: value })
        : dims({ a: [ox + Math.max(r, d.cable_notch_width / 2) + 7, 0], b: [ox + Math.max(r, d.cable_notch_width / 2) + 7, -p.cable_exit_height], label: value, ext: [[[ox, -p.cable_exit_height], [ox + Math.max(r, d.cable_notch_width / 2) + 7, -p.cable_exit_height]]] })
    case 'cradle_width':
      return view === 'front'
        ? dims({ a: [-half, -(d.outer_height + 9)], b: [half, -(d.outer_height + 9)], label: value, ext: [[[-half, -d.rear_inner_height], [-half, -(d.outer_height + 9)]], [[half, -d.rear_inner_height], [half, -(d.outer_height + 9)]]] })
        : dims({ a: [L + out + 9, -half], b: [L + out + 9, half], label: value, ext: [[[L + p.end_clearance, -half], [L + out + 9, -half]], [[L + p.end_clearance, half], [L + out + 9, half]]] })
    case 'wheel_clearance': {
      const window = rectPts(d.window_center_y - d.window_length / 2, d.window_center_y + d.window_length / 2, -d.window_width / 2, d.window_width / 2)
      const slotEnd = p.wheel_offset + p.wheel_slot_length / 2
      return { dims: [{ a: [slotEnd, 0], b: [slotEnd + p.wheel_clearance, 0], label: value }], marks: [window] }
    }
    case 'cable_exit_offset': {
      const label = Math.abs(ox) < 0.05 ? 'Centred (0.0 mm)' : value
      return view === 'front'
        ? dims({ a: [0, 9], b: [ox, 9], label, ext: [[[0, -d.cable_notch_height], [0, 9]], [[ox, 0], [ox, 9]]] })
        : dims({ a: [-out - 9, 0], b: [-out - 9, ox], label, ext: [[[0, ox], [-out - 9, ox]]] })
    }
    case 'cable_exit_width': {
      const x0 = ox - d.cable_notch_width / 2
      const x1 = ox + d.cable_notch_width / 2
      return { dims: [{ a: [x0, -(d.cable_notch_height + 7)], b: [x1, -(d.cable_notch_height + 7)], label: value }], marks: [rectPts(x0, x1, -d.cable_notch_height, 0)] }
    }
    case 'wall':
      return view === 'front'
        ? dims({ a: [half, -(d.outer_height + 9)], b: [half + p.wall, -(d.outer_height + 9)], label: value })
        : dims({ a: [L / 2, half], b: [L / 2, half + p.wall], label: value })
    case 'deck':
      return view === 'side'
        ? dims({ a: [(d.step_y + L) / 2, -d.rear_inner_height], b: [(d.step_y + L) / 2, -d.outer_height], label: value })
        : dims({ a: [0, -d.rear_inner_height], b: [0, -d.outer_height], label: value })
    case 'top_gap':
      return view === 'side'
        ? dims({ a: [peakY, -H], b: [peakY, -d.rear_inner_height], label: value })
        : dims({ a: [0, -H], b: [0, -d.rear_inner_height], label: value })
    case 'end_clearance':
      return view === 'side'
        ? dims({ a: [-p.end_clearance, -4], b: [0, -4], label: value })
        : dims({ a: [-p.end_clearance, 0], b: [0, 0], label: value })
    case 'snap_depth':
      return { dims: [{ a: [half - p.snap_depth, -p.snap_height - 6], b: [half, -p.snap_height - 6], label: value }], marks: [ridge(-1), ridge(1)] }
    case 'snap_height':
      if (view === 'front') {
        return {
          dims: [{ a: [half + p.wall + 8, 0], b: [half + p.wall + 8, -p.snap_height], label: value, ext: [[[half, -p.snap_height], [half + p.wall + 8, -p.snap_height]]] }],
          marks: [ridge(-1), ridge(1)],
        }
      }
      return {
        dims: [{ a: [L + out + 8, 0], b: [L + out + 8, -p.snap_height], label: value }],
        marks: [[[0.2 * L, -p.snap_height], [0.8 * L, -p.snap_height]]],
      }
    default:
      return none
  }
}

const toPath = (pts: Pt[], close = false) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ') + (close ? ' Z' : '')

/** Where to put the ruler: a top, side or front view of the mouse with the focused dimension in signal orange. */
export function MeasureDiagram({ params: p, dims: d, field }: { params: CradleParams; dims: SceneDims; field: FieldGuide | null }) {
  const markerId = `rc-dim-${useId().replace(/:/g, '')}`
  const view = diagramViewFor(field)
  const key = field?.key ?? null
  const shape = useMemo(() => donorShape(p, d.step_y), [p, d.step_y])
  const showCradle = key !== null && CRADLE_KEYS.has(key)

  const drawing = useMemo(() => {
    const body = bodyOutline(view, shape)
    const cradle = showCradle ? cradleOutline(view, p, d) : []
    const wheel = wheelSpec(p)
    const annotation = key ? annotate(key, view, p, d) : { dims: [], marks: [] }
    const cableEnd = -18
    const cable: Pt[] =
      view === 'top'
        ? [
            [0, p.cable_exit_offset],
            [cableEnd, p.cable_exit_offset],
          ]
        : view === 'side'
          ? [
              [0, -p.cable_exit_height],
              [cableEnd, -p.cable_exit_height],
            ]
          : []
    const slot: Pt[] | null =
      view === 'top'
        ? rectPts(p.wheel_offset - p.wheel_slot_length / 2, p.wheel_offset + p.wheel_slot_length / 2, -p.wheel_slot_width / 2, p.wheel_slot_width / 2)
        : null

    // Fit everything (shape, cradle and annotations) into the fixed viewBox.
    const pts: Pt[] = [...body, ...cradle.flat(), ...cable, ...annotation.marks.flat()]
    for (const dim of annotation.dims) pts.push(dim.a, dim.b)
    const us = pts.map((q) => q[0])
    const vs = pts.map((q) => q[1])
    const minU = Math.min(...us)
    const minV = Math.min(...vs)
    const spanU = Math.max(1, Math.max(...us) - minU)
    const spanV = Math.max(1, Math.max(...vs) - minV)
    const s = Math.min((VB_W - 2 * PAD) / spanU, (VB_H - 2 * PAD - 12) / spanV)
    const offU = (VB_W - spanU * s) / 2
    const offV = 12 + (VB_H - 12 - spanV * s) / 2
    const T = ([u, v]: Pt): Pt => [offU + (u - minU) * s, offV + (v - minV) * s]
    const centre = T([minU + spanU / 2, minV + spanV / 2])

    return {
      body: toPath(body.map(T), true),
      cradle: cradle.map((line) => toPath(line.map(T))),
      slot: slot ? toPath(slot.map(T), true) : null,
      wheel:
        view === 'side'
          ? { kind: 'circle' as const, c: T([wheel.y, -wheel.z]), r: wheel.radius * s }
          : view === 'top'
            ? { kind: 'rect' as const, path: toPath(rectPts(wheel.y - wheel.radius, wheel.y + wheel.radius, -wheel.width / 2, wheel.width / 2).map(T), true) }
            : { kind: 'rect' as const, path: toPath(rectPts(-wheel.width / 2, wheel.width / 2, -(p.front_height + 3), -(p.front_height - 5)).map(T), true) },
      cable:
        view === 'front'
          ? { kind: 'circle' as const, c: T([p.cable_exit_offset, -p.cable_exit_height]), r: Math.max(1.5, (p.cable_diameter / 2) * s) }
          : { kind: 'line' as const, path: toPath(cable.map(T)), width: Math.max(1.5, p.cable_diameter * s) },
      marks: annotation.marks.map((m) => toPath(m.map(T))),
      dims: annotation.dims.map((dim) => {
        const a = T(dim.a)
        const b = T(dim.b)
        const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const horizontal = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])
        // Put the label on the outside of the drawing.
        const label: Pt = horizontal ? [mid[0], mid[1] + (mid[1] < centre[1] ? -8 : 14)] : [mid[0] + (mid[0] < centre[0] ? -6 : 6), mid[1] + 4]
        return {
          path: toPath([a, b]),
          ext: (dim.ext ?? []).map(([e0, e1]) => toPath([T(e0), T(e1)])),
          text: dim.label,
          label,
          anchor: horizontal ? ('middle' as const) : mid[0] < centre[0] ? ('end' as const) : ('start' as const),
        }
      }),
    }
  }, [view, shape, showCradle, key, p, d])

  const description = field ? `${VIEW_NAME[view]}, with ${field.label.toLowerCase()} marked` : VIEW_NAME[view]

  return (
    <svg className={styles.diagram} viewBox={`0 0 ${VB_W} ${VB_H}`} role="img" aria-label={description}>
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 1 L10 5 L0 9 Z" className={styles.dgArrow} />
        </marker>
      </defs>
      <text x={8} y={14} className={styles.dgCaption}>
        {VIEW_NAME[view]}
      </text>
      {drawing.cable.kind === 'line' && <path d={drawing.cable.path} className={styles.dgCable} strokeWidth={drawing.cable.width} />}
      <path d={drawing.body} className={styles.dgBody} />
      {drawing.slot && <path d={drawing.slot} className={styles.dgSlot} />}
      {drawing.wheel.kind === 'circle' ? (
        <circle cx={drawing.wheel.c[0]} cy={drawing.wheel.c[1]} r={drawing.wheel.r} className={styles.dgWheel} />
      ) : (
        <path d={drawing.wheel.path} className={styles.dgWheel} />
      )}
      {drawing.cable.kind === 'circle' && <circle cx={drawing.cable.c[0]} cy={drawing.cable.c[1]} r={drawing.cable.r} className={styles.dgCableEnd} />}
      {drawing.cradle.map((path, i) => (
        <path key={i} d={path} className={styles.dgCradle} />
      ))}
      {drawing.marks.map((path, i) => (
        <path key={i} d={path} className={styles.dgMark} />
      ))}
      {drawing.dims.map((dim, i) => (
        <g key={i}>
          {dim.ext.map((path, j) => (
            <path key={j} d={path} className={styles.dgExt} />
          ))}
          <path d={dim.path} className={styles.dgDim} markerStart={`url(#${markerId})`} markerEnd={`url(#${markerId})`} />
          <text x={dim.label[0]} y={dim.label[1]} textAnchor={dim.anchor} className={styles.dgLabel}>
            {dim.text}
          </text>
        </g>
      ))}
    </svg>
  )
}
