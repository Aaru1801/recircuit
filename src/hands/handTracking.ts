/*
  Hand gesture logic, ported from the team's recircuit repo (features/workbench/handTracking.ts).
  One hand pinched and moved = rotate. Two hands pinched = spread/squeeze to zoom, move together to pan.
*/

interface Point {
  x: number
  y: number
}

type HandPair<T> = readonly [T, T]

export type HandLandmarks = readonly Point[]

export interface HandFrame {
  frame: ImageBitmap
  timestamp: number
}

export type HandTrackingMessage =
  | { type: 'ready' }
  | { type: 'landmarks'; hands: readonly HandLandmarks[]; timestamp: number }
  | { type: 'error' }

interface TwoHandActive {
  status: 'two-active' | 'zooming' | 'panning'
  raw: HandPair<Point>
  position: HandPair<Point>
  span: number
  timestamp: number
}

type TwoHandGesture = { status: 'two-ready'; raw: HandPair<Point>; timestamp: number } | TwoHandActive

export type HandGesture = (
  | { status: 'searching' | 'open-hand' | 'open-hands' }
  | { status: 'ready'; raw: Point; timestamp: number }
  | { status: 'rotating'; position: Point; raw: Point; timestamp: number }
  | TwoHandGesture
) & { dropout?: boolean }

interface GestureUpdate {
  gesture: HandGesture
  yaw: number
  pitch: number
  zoom: number
  pan?: Point
}

interface ObservedHand {
  center: Point
  pinch: number
}

const PINCH_THRESHOLD = 0.31
const RELEASE_THRESHOLD = 0.45
const YAW_SENSITIVITY = Math.PI * 1.45
const PITCH_SENSITIVITY = Math.PI * 0.95
const SMOOTHING_MS = 55
const DROPOUT_GRACE_MS = 135
// A slow inference frame can still be valid. Explicit landmark loss has its own shorter grace.
const MAX_FRAME_GAP_MS = 600
const MAX_MOVEMENT_PER_FRAME = 0.16
const MIN_ROTATION = 0.003
const MIN_ZOOM_SPAN = 0.18
const ZOOM_SENSITIVITY = 1.2
const MIN_ZOOM = 0.004
const MAX_ZOOM_DELTA = 0.22
const MIN_PAN = 0.0025

function subtract(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y }
}

function scale(point: Point, factor: number): Point {
  return { x: point.x * factor, y: point.y * factor }
}

function mix(a: Point, b: Point, factor: number): Point {
  return { x: a.x + (b.x - a.x) * factor, y: a.y + (b.y - a.y) * factor }
}

function distance(a: Point, b: Point, aspectRatio = 1): number {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y)
}

function dot(a: Point, b: Point, aspectRatio: number): number {
  return a.x * b.x * aspectRatio ** 2 + a.y * b.y
}

function still(gesture: HandGesture): GestureUpdate {
  return { gesture, yaw: 0, pitch: 0, zoom: 0 }
}

function isTwoHandGesture(gesture: HandGesture): gesture is TwoHandGesture & { dropout?: boolean } {
  return gesture.status === 'two-ready' || isTwoHandActive(gesture)
}

export function isTwoHandActive(gesture: HandGesture): gesture is TwoHandActive {
  return gesture.status === 'two-active' || gesture.status === 'zooming' || gesture.status === 'panning'
}

function observeHand(landmarks: HandLandmarks, aspectRatio: number): ObservedHand | null {
  if (landmarks.length !== 21) return null
  const [wrist, thumb, index, indexBase, middleBase, pinkyBase] = [0, 4, 8, 5, 9, 17].map((i) => landmarks[i])
  const palmSize = Math.max(distance(wrist, middleBase, aspectRatio), distance(indexBase, pinkyBase, aspectRatio))
  if (!Number.isFinite(palmSize) || palmSize < 0.035) return null

  // Palm landmarks stay relatively stable while the fingers close. Mirror x to match the preview.
  const center = {
    x: 1 - (wrist.x + indexBase.x + middleBase.x + pinkyBase.x) / 4,
    y: (wrist.y + indexBase.y + middleBase.y + pinkyBase.y) / 4,
  }
  const pinch = distance(thumb, index, aspectRatio) / palmSize
  return Number.isFinite(pinch) ? { center, pinch } : null
}

function smoothingFactor(elapsed: number): number {
  return 1 - Math.exp(-Math.max(elapsed, 0) / SMOOTHING_MS)
}

function anchorExpired(gesture: { timestamp: number; dropout?: boolean }, elapsed: number): boolean {
  return elapsed > (gesture.dropout ? DROPOUT_GRACE_MS : MAX_FRAME_GAP_MS)
}

function rotateOneHand(gesture: HandGesture, hand: ObservedHand, timestamp: number): GestureUpdate {
  const raw = hand.center
  if (hand.pinch >= RELEASE_THRESHOLD) return still({ status: 'ready', raw, timestamp })
  if (gesture.status !== 'ready' && gesture.status !== 'rotating') return still({ status: 'open-hand' })

  const elapsed = timestamp - gesture.timestamp
  if (anchorExpired(gesture, elapsed) || distance(raw, gesture.raw) > MAX_MOVEMENT_PER_FRAME) return still({ status: 'open-hand' })
  if (gesture.status === 'ready') {
    return hand.pinch <= PINCH_THRESHOLD
      ? still({ status: 'rotating', position: raw, raw, timestamp })
      : still({ status: 'ready', raw, timestamp })
  }

  const position = mix(gesture.position, raw, smoothingFactor(elapsed))
  const movement = subtract(position, gesture.position)
  const yaw = movement.x * YAW_SENSITIVITY
  const pitch = movement.y * PITCH_SENSITIVITY
  return {
    gesture: { status: 'rotating', position, raw, timestamp },
    yaw: Math.abs(yaw) >= MIN_ROTATION ? yaw : 0,
    pitch: Math.abs(pitch) >= MIN_ROTATION ? pitch : 0,
    zoom: 0,
  }
}

/** Detection array order can change. Match the nearest pair before measuring movement. */
function matchHands(hands: HandPair<Point>, previous: HandPair<Point>): HandPair<Point> {
  const ordered = distance(hands[0], previous[0]) + distance(hands[1], previous[1])
  const flipped = distance(hands[1], previous[0]) + distance(hands[0], previous[1])
  return ordered <= flipped ? hands : [hands[1], hands[0]]
}

function twoHandTransform(
  gesture: HandGesture,
  hands: HandPair<ObservedHand>,
  aspectRatio: number,
  timestamp: number,
): GestureUpdate {
  const points = [hands[0].center, hands[1].center] as const
  if (hands.every((hand) => hand.pinch >= RELEASE_THRESHOLD)) {
    return still({ status: 'two-ready', raw: points, timestamp })
  }
  if (!isTwoHandGesture(gesture)) return still({ status: 'open-hands' })

  const elapsed = timestamp - gesture.timestamp
  const raw = matchHands(points, gesture.raw)
  if (anchorExpired(gesture, elapsed) || raw.some((point, i) => distance(point, gesture.raw[i]) > MAX_MOVEMENT_PER_FRAME)) {
    return still({ status: 'open-hands' })
  }

  const threshold = gesture.status === 'two-ready' ? PINCH_THRESHOLD : RELEASE_THRESHOLD
  if (!hands.every((hand) => hand.pinch <= threshold)) return still({ status: 'two-ready', raw, timestamp })
  const rawSpan = distance(raw[0], raw[1], aspectRatio)
  if (rawSpan < MIN_ZOOM_SPAN) return still({ status: 'open-hands' })

  if (gesture.status === 'two-ready') {
    return still({ status: 'two-active', raw, position: raw, span: rawSpan, timestamp })
  }

  const smoothing = smoothingFactor(elapsed)
  const position = [mix(gesture.position[0], raw[0], smoothing), mix(gesture.position[1], raw[1], smoothing)] as const
  const midpoint = mix(position[0], position[1], 0.5)
  const previousMidpoint = mix(gesture.position[0], gesture.position[1], 0.5)
  const pan = subtract(midpoint, previousMidpoint)
  const midpointMovement = distance(midpoint, previousMidpoint, aspectRatio)

  const [moveA, moveB] = [subtract(position[0], gesture.position[0]), subtract(position[1], gesture.position[1])]
  const [lengthA, lengthB] = [Math.sqrt(dot(moveA, moveA, aspectRatio)), Math.sqrt(dot(moveB, moveB, aspectRatio))]
  const parallel = dot(moveA, moveB, aspectRatio) > 0.65 * lengthA * lengthB
  const comparable = Math.min(lengthA, lengthB) > 0.35 * Math.max(lengthA, lengthB)
  // Filter distance independently so swinging the pair around its midpoint doesn't appear to squeeze it.
  const previousSpan = gesture.span
  const span = previousSpan + (rawSpan - previousSpan) * smoothing

  // A shared translation is pan. When the hands primarily move apart/together, ignore midpoint drift.
  if (parallel && comparable && midpointMovement >= Math.max(MIN_PAN, Math.abs(span - previousSpan))) {
    const boundedPan = scale(pan, Math.min(1, 0.09 / midpointMovement))
    return { ...still({ status: 'panning', raw, position, span, timestamp }), pan: boundedPan }
  }

  const zoom = Math.log(span / previousSpan) * ZOOM_SENSITIVITY
  if (Math.abs(zoom) >= MIN_ZOOM) {
    return { ...still({ status: 'zooming', raw, position, span, timestamp }), zoom: Math.max(-MAX_ZOOM_DELTA, Math.min(MAX_ZOOM_DELTA, zoom)) }
  }

  return still({ status: gesture.status, raw, position, span, timestamp })
}

/** A clutch anchors a mode to the number of open hands seen before pinching. */
export function updateHandGesture(
  gesture: HandGesture,
  landmarks: readonly HandLandmarks[],
  aspectRatio: number,
  timestamp: number,
): GestureUpdate {
  const hands = landmarks.map((hand) => observeHand(hand, aspectRatio)).filter((hand) => hand !== null)
  const [first, second] = hands
  if (first && second) return twoHandTransform(gesture, [first, second], aspectRatio, timestamp)

  // Brief occlusion holds the active anchor with no motion. A missing hand can't turn a zoom into a rotation.
  if ((!first || isTwoHandGesture(gesture)) && 'timestamp' in gesture && timestamp - gesture.timestamp <= DROPOUT_GRACE_MS) {
    return still({ ...gesture, dropout: true })
  }
  return first ? rotateOneHand(gesture, first, timestamp) : still({ status: 'searching' })
}

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [17, 0],
] as const

export function drawHandLandmarks(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  hands: readonly HandLandmarks[],
  engaged: boolean,
) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  ctx.strokeStyle = engaged ? '#ffc59b' : '#e8f0e9'
  ctx.fillStyle = ctx.strokeStyle
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'

  for (const landmarks of hands) {
    if (landmarks.length !== 21) continue
    ctx.beginPath()
    for (const [start, end] of HAND_CONNECTIONS) {
      ctx.moveTo(landmarks[start].x * width, landmarks[start].y * height)
      ctx.lineTo(landmarks[end].x * width, landmarks[end].y * height)
    }
    ctx.stroke()

    for (const [i, point] of landmarks.entries()) {
      ctx.beginPath()
      ctx.arc(point.x * width, point.y * height, i === 4 || i === 8 ? 5.5 : 2.5, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
}

/** How closed the pinch is for one hand (lower = tighter; <= PINCH_THRESHOLD counts as a pinch), plus where it is on screen. */
export function pinchOf(landmarks: HandLandmarks, aspectRatio: number): { pinch: number; x: number; y: number } | null {
  const hand = observeHand(landmarks, aspectRatio)
  if (!hand) return null
  const thumb = landmarks[4], index = landmarks[8]
  return { pinch: hand.pinch, x: (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 }
}

export const PINCH_ON = PINCH_THRESHOLD
export const PINCH_OFF = RELEASE_THRESHOLD
