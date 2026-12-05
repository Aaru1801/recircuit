import { Component, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentRef, KeyboardEvent, ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { ContactShadows, Edges, Grid, Html, Line, OrbitControls, useCursor } from '@react-three/drei'
import { PerspectiveCamera, Quaternion, Spherical, TubeGeometry, Vector3 } from 'three'
import type { BufferGeometry, Group, Mesh } from 'three'
import type { CradleNumericKey, CradleParams } from '../../api/types'
import { Button, Spinner, Tabs, Toggle } from '../../components/ui'
import HandControls from './HandControls'
import {
  BENCH_Z,
  FOOT_H,
  FOOT_R,
  PART_INFO,
  add,
  buildShellGeometry,
  buildWheelGeometry,
  cableCurve,
  dimensionOverlay,
  donorShape,
  easeInOut,
  feetPositions,
  pivotOf,
  placePoint,
  plugPlacement,
  sceneLayout,
  shellLines,
  wheelSpec,
} from './model'
import type { PartId, PartState, Pose, SceneDims, Vec3, ViewMode, WheelSpec } from './model'
import styles from './Workbench.module.css'

// ------------------------------------------------------------------ shared bits

interface Palette {
  bench: string
  bench2: string
  benchLine: string
  benchText: string
  benchText2: string
  ink2: string
  ink3: string
  pcb: string
  pcbStrong: string
  signal: string
}

let cachedPalette: Palette | null = null
/** Scene colours come from the design tokens so the 3D view matches the rest of the app. */
function palette(): Palette {
  if (cachedPalette) return cachedPalette
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim() || 'gray'
  cachedPalette = {
    bench: token('--rc-bench'),
    bench2: token('--rc-bench-2'),
    benchLine: token('--rc-bench-line'),
    benchText: token('--rc-bench-text'),
    benchText2: token('--rc-bench-text-2'),
    ink2: token('--rc-ink-2'),
    ink3: token('--rc-ink-3'),
    pcb: token('--rc-pcb'),
    pcbStrong: token('--rc-pcb-strong'),
    signal: token('--rc-signal'),
  }
  return cachedPalette
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  )
}

function useDisposeGeometry(geometry: BufferGeometry) {
  useEffect(() => () => geometry.dispose(), [geometry])
}

interface Look {
  opacity: number
  highlight: boolean
  ghost?: boolean
}
const GHOST: Look = { opacity: 1, highlight: false, ghost: true }
const FADED = 0.12 // parts the current step is not about
const DIMMED = 0.3 // parts other than the selected one
const SEE_THROUGH = 0.32 // the cradle while you edit a measurement of the mouse inside it

function Surface({ color, look, roughness = 0.6, metalness = 0 }: { color: string; look: Look; roughness?: number; metalness?: number }) {
  const pal = palette()
  if (look.ghost) return <meshBasicMaterial color={pal.signal} transparent opacity={0.14} depthWrite={false} />
  const faded = look.opacity < 0.999
  // Keyed so switching between opaque and see-through builds a fresh shader program.
  return (
    <meshStandardMaterial
      key={faded ? 'faded' : 'solid'}
      color={color}
      roughness={roughness}
      metalness={metalness}
      transparent={faded}
      opacity={look.opacity}
      depthWrite={!faded}
      emissive={look.highlight ? pal.signal : 'black'}
      emissiveIntensity={look.highlight ? 0.55 : 0}
    />
  )
}

// ---------------------------------------------------------------- part visuals

function MouseVisual({ geometry, lines, look }: { geometry: BufferGeometry; lines: Vec3[][]; look: Look }) {
  const pal = palette()
  return (
    <group>
      <mesh geometry={geometry}>
        <Surface color={pal.benchText2} roughness={0.5} look={look} />
      </mesh>
      {!look.ghost &&
        lines.map((points, i) => (
          <Line key={i} points={points} color={pal.bench2} lineWidth={1.2} transparent={look.opacity < 1} opacity={look.opacity} />
        ))}
    </group>
  )
}

const NOTCH_ANGLE = (2 * Math.PI) / 24

function WheelVisual({ geometry, spec, look, spin }: { geometry: BufferGeometry; spec: WheelSpec; look: Look; spin: boolean }) {
  const pal = palette()
  const ref = useRef<Mesh>(null)
  useFrame((state) => {
    const mesh = ref.current
    if (!mesh) return
    if (!spin) {
      mesh.rotation.x = 0
      return
    }
    // One notch every half second, like someone scrolling.
    const t = state.clock.elapsedTime / 0.5
    mesh.rotation.x = -(Math.floor(t) + easeInOut((t % 1) / 0.35)) * NOTCH_ANGLE
  })
  return (
    <mesh ref={ref} position={[0, spec.y, spec.z]} geometry={geometry}>
      <Surface color={pal.bench2} roughness={0.85} look={look} />
    </mesh>
  )
}

function CableVisual({ geometry, look }: { geometry: BufferGeometry; look: Look }) {
  const pal = palette()
  return (
    <mesh geometry={geometry}>
      <Surface color={pal.ink3} roughness={0.55} look={look} />
    </mesh>
  )
}

function PlugVisual({ at, angle, look }: { at: Vec3; angle: number; look: Look }) {
  const pal = palette()
  return (
    <group position={at} rotation-z={angle}>
      <mesh position={[11, 0, 3.6]}>
        <boxGeometry args={[22, 15, 7.2]} />
        <Surface color={pal.ink2} roughness={0.5} look={look} />
      </mesh>
      <mesh position={[28, 0, 3.6]}>
        <boxGeometry args={[12, 12, 4.5]} />
        <Surface color={pal.benchText} roughness={0.3} metalness={0.4} look={look} />
      </mesh>
    </group>
  )
}

function FeetVisual({ positions, look }: { positions: Vec3[]; look: Look }) {
  const pal = palette()
  return (
    <group>
      {positions.map((at, i) => (
        <mesh key={i} position={at} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[FOOT_R, FOOT_R, FOOT_H, 20]} />
          <Surface color={pal.ink3} roughness={0.9} look={look} />
        </mesh>
      ))}
    </group>
  )
}

function CradleVisual({ geometry, look }: { geometry: BufferGeometry; look: Look }) {
  const pal = palette()
  if (look.ghost) {
    return (
      <mesh geometry={geometry}>
        <Surface color={pal.signal} look={look} />
        <Edges threshold={25} color={pal.signal} lineWidth={1.2} dashed dashSize={3} gapSize={2} />
      </mesh>
    )
  }
  const faded = look.opacity < 0.999
  return (
    <mesh geometry={geometry}>
      <Surface color={pal.pcb} roughness={0.6} look={look} />
      <Edges threshold={25} color={look.highlight ? pal.signal : pal.pcbStrong} lineWidth={1} transparent={faded} opacity={look.opacity} />
    </mesh>
  )
}

// ------------------------------------------------------------------ scene pieces

const CYCLE_S = 2.8 // one demonstration of a step's movement, then a pause
const MOVE_S = 1.6

/** Positions a part for its pose; the step's moving piece loops from its start to its target. */
function PartRig({
  id,
  state,
  pivot,
  animKey,
  reduced,
  onPick,
  onHover,
  children,
}: {
  id: PartId
  state: PartState
  pivot: Vec3
  animKey: string
  reduced: boolean
  onPick: (id: PartId) => void
  onHover: (id: PartId | null) => void
  children: ReactNode
}) {
  const ref = useRef<Group>(null)
  const placed = useRef(false)
  const restart = useRef(true)
  const startedAt = useRef(0)
  useEffect(() => {
    restart.current = true
  }, [animKey])

  useFrame((frame, dt) => {
    const group = ref.current
    if (!group) return
    const { pose, from } = state
    const tx = pose.offset[0] + pivot[0]
    const ty = pose.offset[1] + pivot[1]
    const tz = pose.offset[2] + pivot[2]
    if (from && !reduced) {
      if (restart.current) {
        startedAt.current = frame.clock.elapsedTime
        restart.current = false
      }
      const k = easeInOut(((frame.clock.elapsedTime - startedAt.current) % CYCLE_S) / MOVE_S)
      group.position.set(
        from.offset[0] + pivot[0] + (tx - from.offset[0] - pivot[0]) * k,
        from.offset[1] + pivot[1] + (ty - from.offset[1] - pivot[1]) * k,
        from.offset[2] + pivot[2] + (tz - from.offset[2] - pivot[2]) * k,
      )
      group.rotation.z = from.rotZ + (pose.rotZ - from.rotZ) * k
      placed.current = true
      return
    }
    if (!placed.current || reduced) {
      group.position.set(tx, ty, tz)
      group.rotation.z = pose.rotZ
      placed.current = true
      return
    }
    // Ease other parts to new poses (view, explode and step changes).
    const f = 1 - Math.exp(-9 * Math.min(dt, 0.1))
    group.position.x += (tx - group.position.x) * f
    group.position.y += (ty - group.position.y) * f
    group.position.z += (tz - group.position.z) * f
    group.rotation.z += (pose.rotZ - group.rotation.z) * f
  })

  return (
    <group
      ref={ref}
      name={id}
      visible={state.pose.visible}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        if (e.delta <= 6) onPick(id) // ignore the click that ends an orbit drag
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation()
        onHover(id)
      }}
      onPointerOut={() => onHover(null)}
    >
      <group position={[-pivot[0], -pivot[1], -pivot[2]]}>{state.pose.visible && children}</group>
    </group>
  )
}

/** A part drawn at its target pose. */
function PoseGroup({ pose, pivot, children }: { pose: Pose; pivot: Vec3; children: ReactNode }) {
  return (
    <group position={add(pose.offset, pivot)} rotation-z={pose.rotZ}>
      <group position={[-pivot[0], -pivot[1], -pivot[2]]}>{children}</group>
    </group>
  )
}

const UP = new Vector3(0, 1, 0)

function Arrow({ from, to, color }: { from: Vec3; to: Vec3; color: string }) {
  const [ax, ay, az] = from
  const [bx, by, bz] = to
  const shape = useMemo(() => {
    const a = new Vector3(ax, ay, az)
    const b = new Vector3(bx, by, bz)
    const dir = b.clone().sub(a)
    const length = dir.length()
    if (length < 4) return null
    dir.normalize()
    const head = Math.min(8, length * 0.4)
    const base = b.clone().addScaledVector(dir, -head)
    return {
      points: [a.toArray(), base.toArray()] as Vec3[],
      cone: b.clone().addScaledVector(dir, -head / 2).toArray() as Vec3,
      quaternion: new Quaternion().setFromUnitVectors(UP, dir),
      head,
    }
  }, [ax, ay, az, bx, by, bz])
  if (!shape) return null
  return (
    <group>
      <Line points={shape.points} color={color} lineWidth={2} dashed dashSize={4} gapSize={2.5} />
      <mesh position={shape.cone} quaternion={shape.quaternion}>
        <coneGeometry args={[shape.head * 0.38, shape.head, 16]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </group>
  )
}

function Tag({
  at,
  title,
  note,
  approx,
  active,
  onPick,
}: {
  at: Vec3
  title: string
  note?: string
  approx?: boolean
  active: boolean
  onPick: () => void
}) {
  return (
    <Html position={at} center zIndexRange={[20, 0]}>
      <button
        type="button"
        className={active ? `${styles.tag} ${styles.tagActive}` : styles.tag}
        aria-pressed={active}
        // Keep label clicks away from the orbit controls and the canvas click handlers.
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
      >
        <span className={styles.tagTitle}>{title}</span>
        {note && <span className={approx ? styles.tagApprox : styles.tagNote}>{note}</span>}
      </button>
    </Html>
  )
}

// ----------------------------------------------------------------------- model

interface ModelProps {
  params: CradleParams
  dims: SceneDims
  cradle: BufferGeometry | null
  view: ViewMode
  explode: number
  step: number | null
  selected: PartId | null
  onSelect: (id: PartId | null) => void
  focusField: CradleNumericKey | null
  focusLabel: string | null
  cradleSeeThrough: boolean
  partNotes: Record<PartId, string>
}

function Model({
  params: p,
  dims: d,
  cradle,
  view,
  explode,
  step,
  selected,
  onSelect,
  focusField,
  focusLabel,
  cradleSeeThrough,
  partNotes,
}: ModelProps) {
  const pal = palette()
  const reduced = useReducedMotion()
  const [hovered, setHovered] = useState<PartId | null>(null)
  useCursor(hovered !== null)

  const { mouse_length, mouse_width, mouse_height, front_height, snap_height, wheel_offset, wheel_slot_length,
    wheel_slot_width, cable_exit_offset, cable_exit_height, cable_diameter, end_clearance, wall } = p
  const { step_y } = d

  const shape = useMemo(
    () => donorShape({ mouse_length, mouse_width, mouse_height, front_height, snap_height }, step_y),
    [mouse_length, mouse_width, mouse_height, front_height, snap_height, step_y],
  )
  const shell = useMemo(() => buildShellGeometry(shape), [shape])
  useDisposeGeometry(shell)

  const lines = useMemo(
    () => shellLines(shape, { wheel_offset, wheel_slot_length, wheel_slot_width }),
    [shape, wheel_offset, wheel_slot_length, wheel_slot_width],
  )
  const wheel = wheelSpec(p)
  const wheelGeometry = useMemo(() => buildWheelGeometry(wheel.radius, wheel.width), [wheel.radius, wheel.width])
  useDisposeGeometry(wheelGeometry)

  const curve = useMemo(
    () => cableCurve({ cable_exit_offset, cable_exit_height, cable_diameter, end_clearance, wall }, view),
    [view, cable_exit_offset, cable_exit_height, cable_diameter, end_clearance, wall],
  )
  const cableGeometry = useMemo(() => new TubeGeometry(curve, 160, cable_diameter / 2, 10, false), [curve, cable_diameter])
  useDisposeGeometry(cableGeometry)

  const plug = useMemo(() => plugPlacement(curve), [curve])
  const cableMid = useMemo(() => curve.getPoint(0.6).toArray() as Vec3, [curve])
  const feet = feetPositions(p, d)
  const layout = useMemo(() => sceneLayout({ view, step, explode, params: p, dims: d }), [view, step, explode, p, d])
  const overlay = useMemo(() => (focusField ? dimensionOverlay(focusField, p, d, shape) : null), [focusField, p, d, shape])

  const animKey = `${view}:${step ?? 'free'}`
  const lookOf = (id: PartId): Look => {
    let opacity = layout.focus && !layout.focus.includes(id) ? FADED : 1
    if (id === 'cradle' && cradleSeeThrough) opacity = Math.min(opacity, SEE_THROUGH)
    if (selected) opacity = selected === id ? 1 : Math.min(opacity, DIMMED)
    return { opacity, highlight: selected === id }
  }
  const showTag = (id: PartId) => view === 'recovered' || selected === id
  const tag = (id: PartId, at: Vec3, note?: string, approx?: boolean) =>
    showTag(id) ? (
      <Tag at={at} title={PART_INFO[id].name} note={note} approx={approx} active={selected === id} onPick={() => onSelect(id)} />
    ) : null

  const rig = (id: PartId, children: ReactNode) => (
    <PartRig
      key={id}
      id={id}
      state={layout.parts[id]}
      pivot={pivotOf(id, p)}
      animKey={animKey}
      reduced={reduced}
      onPick={onSelect}
      onHover={setHovered}
    >
      {children}
    </PartRig>
  )

  const visualFor = (id: PartId, look: Look): ReactNode => {
    switch (id) {
      case 'mouse':
        return <MouseVisual geometry={shell} lines={lines} look={look} />
      case 'wheel':
        return <WheelVisual geometry={wheelGeometry} spec={wheel} look={look} spin={layout.spinWheel && !reduced && !look.ghost} />
      case 'cable':
        return <CableVisual geometry={cableGeometry} look={look} />
      case 'plug':
        return <PlugVisual at={plug.at} angle={plug.angle} look={look} />
      case 'cradle':
        return cradle ? <CradleVisual geometry={cradle} look={look} /> : null
      case 'feet':
        return <FeetVisual positions={feet} look={look} />
    }
  }

  // Arrow anchors: a point on each moving piece, shown at its start and at its target.
  const anchors: Partial<Record<PartId, Vec3>> = {
    cradle: [0, p.mouse_length / 2, d.outer_height + 6],
    plug: [plug.at[0], plug.at[1], 9],
    feet: [feet[1][0], feet[1][1], 2],
  }

  return (
    // Backend frame is Z-up; three.js is Y-up. Units stay mm. Centre the mouse on the origin.
    <group rotation-x={-Math.PI / 2}>
      <group position={[0, -p.mouse_length / 2, 0]}>
        {rig(
          'mouse',
          <>
            {visualFor('mouse', lookOf('mouse'))}
            {tag('mouse', [0, 0.72 * p.mouse_length, p.mouse_height + 10], view === 'recovered' ? 'Approximate donor shape' : partNotes.mouse, view === 'recovered')}
          </>,
        )}
        {rig(
          'wheel',
          <>
            {visualFor('wheel', lookOf('wheel'))}
            {tag('wheel', [0, wheel.y, p.front_height + 13], partNotes.wheel)}
          </>,
        )}
        {rig(
          'cable',
          <>
            {visualFor('cable', lookOf('cable'))}
            {tag('cable', cableMid, partNotes.cable)}
          </>,
        )}
        {rig(
          'plug',
          <>
            {visualFor('plug', lookOf('plug'))}
            {tag('plug', [plug.at[0], plug.at[1], 16], partNotes.plug)}
          </>,
        )}
        {rig(
          'cradle',
          <>
            {visualFor('cradle', lookOf('cradle'))}
            {cradle && tag('cradle', [0, p.mouse_length / 2, d.outer_height + 12], partNotes.cradle)}
          </>,
        )}
        {rig(
          'feet',
          <>
            {visualFor('feet', lookOf('feet'))}
            {tag('feet', [feet[1][0], feet[1][1], 8], partNotes.feet)}
          </>,
        )}

        {/* Where the moving piece goes: a dashed ghost at the target and an arrow from start to target. */}
        {layout.moving.map((id) => {
          const part = layout.parts[id]
          if (!part.from || !part.pose.visible) return null
          const pivot = pivotOf(id, p)
          const anchor = anchors[id]
          return (
            <group key={`ghost-${id}`}>
              <PoseGroup pose={part.pose} pivot={pivot}>
                {visualFor(id, GHOST)}
              </PoseGroup>
              {anchor && <Arrow from={placePoint(anchor, part.from, pivot)} to={placePoint(anchor, part.pose, pivot)} color={pal.signal} />}
            </group>
          )
        })}

        {overlay && (overlay.on === 'mouse' || layout.parts.cradle.pose.visible) && (
          <group position={overlay.on === 'cradle' ? layout.parts.cradle.pose.offset : [0, 0, 0]}>
            {overlay.lines.map((points, i) => (
              <Line key={i} points={points} color={pal.signal} lineWidth={2.5} depthTest={false} renderOrder={10} />
            ))}
            {focusLabel && (
              <Html position={overlay.label} center zIndexRange={[20, 0]} pointerEvents="none">
                <span className={styles.dimLabel}>{focusLabel}</span>
              </Html>
            )}
          </group>
        )}
      </group>
    </group>
  )
}

// ------------------------------------------------------------- camera framing

type OrbitController = ComponentRef<typeof OrbitControls>

const TARGET = new Vector3(9, 13, 27)
const CAMERA_RADIUS = 315
const PRESETS = {
  isometric: { label: 'Isometric', direction: new Vector3(1, 1, 1).normalize() },
  front: { label: 'Front', direction: new Vector3(0, 0, 1) },
  side: { label: 'Side', direction: new Vector3(1, 0, 0) },
  top: { label: 'Top', direction: new Vector3(0, 1, 0.008).normalize() },
}
type CameraPreset = keyof typeof PRESETS
const PRESET_NAMES = Object.keys(PRESETS) as CameraPreset[]

function placeCamera(controls: OrbitController, preset: CameraPreset, viewport: HTMLDivElement | null) {
  const aspect = viewport ? viewport.clientWidth / Math.max(1, viewport.clientHeight) : 1.2
  const scale = Math.max(1, 1.2 / Math.max(aspect, 0.65))
  const damping = controls.enableDamping
  controls.enableDamping = false
  controls.update() // Clear residual drag momentum before placing the preset.
  controls.target.copy(TARGET)
  controls.object.position.copy(TARGET).addScaledVector(PRESETS[preset].direction, CAMERA_RADIUS * scale)
  controls.update()
  controls.enableDamping = damping
}

const KEY_ROTATION = 0.14
const KEY_PAN = 0.055
const ZOOM_STEP = Math.log(1.25)
const ARROW_DIRECTIONS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
} as const

// ------------------------------------------------------------------- canvas

class CanvasBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function CanvasFailure() {
  return (
    <div className={styles.canvasFailure}>
      <p>Your browser can’t show the 3D view here. You can still size the cradle and download the files from the panel.</p>
    </div>
  )
}

const VIEW_OPTIONS: Array<{ value: ViewMode; label: string }> = [
  { value: 'recovered', label: 'Recovered parts' },
  { value: 'finished', label: 'Finished device' },
]

export interface WorkbenchCanvasProps extends Omit<ModelProps, 'explode'> {
  onViewChange: (view: ViewMode) => void
  exploded: boolean
  onExplodedChange: (exploded: boolean) => void
  explodeAmount: number
  onExplodeAmountChange: (amount: number) => void
  /** 'building' before the first cradle arrives, 'updating' while a new one is on its way. */
  busy: 'building' | 'updating' | null
}

export function WorkbenchCanvas({
  onViewChange,
  exploded,
  onExplodedChange,
  explodeAmount,
  onExplodeAmountChange,
  busy,
  ...model
}: WorkbenchCanvasProps) {
  const [preset, setPreset] = useState<CameraPreset | null>('isometric')
  const [ready, setReady] = useState(false)
  const [previewContainer, setPreviewContainer] = useState<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const orbitRef = useRef<OrbitController | null>(null)
  const orbitOffset = useRef(new Vector3())
  const orbitAngles = useRef(new Spherical())
  const panOffset = useRef(new Vector3())

  const attachControls = useCallback((controls: OrbitController | null) => {
    orbitRef.current = controls
    if (controls) placeCamera(controls, 'isometric', viewportRef.current)
    setReady(controls !== null)
  }, [])

  function selectPreset(next: CameraPreset) {
    const controls = orbitRef.current
    if (!controls) return
    placeCamera(controls, next, viewportRef.current)
    setPreset(next)
  }

  const rotate = useCallback((yawDelta: number, pitchDelta: number) => {
    const controls = orbitRef.current
    if (!controls) return

    // Use the same orientation as dragging with a pointer. The radius stays fixed.
    const offset = orbitOffset.current.copy(controls.object.position).sub(controls.target)
    const angles = orbitAngles.current.setFromVector3(offset)
    angles.theta -= yawDelta
    angles.phi = Math.max(controls.minPolarAngle, Math.min(controls.maxPolarAngle, angles.phi - pitchDelta))
    controls.object.position.copy(controls.target).add(offset.setFromSpherical(angles))
    controls.update()
    setPreset(null)
  }, [])

  const zoom = useCallback((logDistanceDelta: number) => {
    if (!Number.isFinite(logDistanceDelta) || logDistanceDelta === 0) return
    // OrbitControls applies the same distance limits as it does for scroll and touch.
    orbitRef.current?.setScale(Math.exp(-logDistanceDelta))
  }, [])

  const pan = useCallback((horizontalDelta: number, verticalDelta: number) => {
    const controls = orbitRef.current
    if (!controls || !Number.isFinite(horizontalDelta) || !Number.isFinite(verticalDelta)) return
    const camera = controls.object
    const height = camera instanceof PerspectiveCamera
      ? 2 * controls.getDistance() * Math.tan(camera.getEffectiveFOV() * Math.PI / 360)
      : (camera.top - camera.bottom) / camera.zoom
    const width = camera instanceof PerspectiveCamera
      ? height * camera.aspect
      : (camera.right - camera.left) / camera.zoom
    // Translate the camera and its orbit center together in the plane of the screen.
    const offset = panOffset.current.set(-horizontalDelta * width, verticalDelta * height, 0)
      .applyQuaternion(camera.quaternion)
    camera.position.add(offset)
    controls.target.add(offset)
    controls.update()
  }, [])

  function onOrbitKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault()
      zoom(event.key === '-' ? -ZOOM_STEP : ZOOM_STEP)
    } else if (Object.hasOwn(ARROW_DIRECTIONS, event.key)) {
      event.preventDefault()
      const [x, y] = ARROW_DIRECTIONS[event.key as keyof typeof ARROW_DIRECTIONS]
      if (event.shiftKey) pan(x * KEY_PAN, y * KEY_PAN)
      else rotate(x * KEY_ROTATION, y * KEY_ROTATION)
    }
  }

  const percent = Math.round(explodeAmount * 100)
  return (
    <section className={styles.stage} aria-label="3D model of the dial">
      <div className={styles.toolbar}>
        <Tabs bench label="Model view" value={model.view} onChange={onViewChange} options={VIEW_OPTIONS} />
        <div className={styles.explode}>
          <Toggle label="Exploded" checked={exploded} onChange={onExplodedChange} />
          {exploded && (
            <label className={styles.amount}>
              <span className="rc-visually-hidden">How far apart</span>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={percent}
                aria-valuetext={`${percent}%`}
                onChange={(e) => onExplodeAmountChange(Number(e.target.value) / 100)}
              />
            </label>
          )}
        </div>
      </div>

      {ready && (
        <div className={styles.handControls}>
          <HandControls onRotate={rotate} onZoom={zoom} onPan={pan} previewContainer={previewContainer} />
        </div>
      )}

      <div
        ref={viewportRef}
        className={styles.canvas}
        role="region"
        aria-label="3D viewport. Arrow keys rotate, Shift with arrow keys pans, plus and minus zoom."
        tabIndex={ready ? 0 : undefined}
        onKeyDown={onOrbitKey}
      >
        <CanvasBoundary fallback={<CanvasFailure />}>
          <Canvas
            flat
            dpr={[1, 2]}
            camera={{ fov: 40, near: 1, far: 4000, position: [164, 137, 186] }}
            fallback={<CanvasFailure />}
            onPointerMissed={() => model.onSelect(null)}
          >
            <color attach="background" args={[palette().bench]} />
            <hemisphereLight args={[palette().benchText, palette().bench, 1.6]} />
            <directionalLight position={[140, 260, 180]} intensity={2.4} />
            <directionalLight position={[-180, 140, -160]} intensity={0.7} />
            <Grid
              position={[0, BENCH_Z, 0]}
              args={[1200, 1200]}
              infiniteGrid
              cellSize={10}
              cellThickness={0.6}
              cellColor={palette().benchLine}
              sectionSize={50}
              sectionThickness={1}
              sectionColor={palette().ink2}
              fadeDistance={900}
              fadeStrength={2}
            />
            <ContactShadows position={[0, BENCH_Z + 0.1, 0]} scale={460} resolution={512} far={90} blur={2.4} opacity={0.55} />
            <Model {...model} explode={exploded ? explodeAmount : 0} />
            <OrbitControls
              ref={attachControls}
              makeDefault
              enableDamping
              dampingFactor={0.1}
              minDistance={90}
              maxDistance={900}
              minPolarAngle={0.008}
              maxPolarAngle={Math.PI / 2}
              onStart={() => setPreset(null)}
            />
          </Canvas>
        </CanvasBoundary>
        {ready && (
          <div className={styles.zoomButtons} role="group" aria-label="Zoom">
            <Button size="sm" variant="ghost" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(ZOOM_STEP)}>
              +
            </Button>
            <Button size="sm" variant="ghost" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoom(-ZOOM_STEP)}>
              −
            </Button>
          </div>
        )}
        <div className={styles.cameraPreview} ref={setPreviewContainer} />
        {busy && (
          <p className={styles.chip} aria-live="polite">
            <Spinner label={busy === 'building' ? 'Building the cradle' : 'Updating the cradle'} />
            {busy === 'building' ? 'Building the cradle…' : 'Updating…'}
          </p>
        )}
      </div>

      <div className={styles.cameraBar}>
        <div className={styles.presetGroup} role="group" aria-label="View angle">
          {PRESET_NAMES.map((name) => (
            <Button
              key={name}
              size="sm"
              variant="ghost"
              className={styles.preset}
              aria-pressed={preset === name}
              disabled={!ready}
              onClick={() => selectPreset(name)}
            >
              {PRESETS[name].label}
            </Button>
          ))}
        </div>
        <Button
          size="sm"
          variant="ghost"
          className={styles.resetView}
          aria-label="Reset view"
          disabled={!ready}
          onClick={() => selectPreset('isometric')}
        >
          Reset
        </Button>
      </div>
      <p className={styles.caption}>
        <span>Approximate mouse shape</span>
        <span>Drag or use arrow keys to rotate · Scroll, pinch the screen, or press +/− to zoom</span>
      </p>
    </section>
  )
}
