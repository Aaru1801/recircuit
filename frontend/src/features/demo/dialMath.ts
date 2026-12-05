// Pure maths for the demo dial: wheel events -> notches -> zoom -> camera centre.

/** Zoom levels per wheel notch. */
export const NOTCH_ZOOM = 0.5
/** Fully turned in: street level around the site. */
export const DIAL_MAX_ZOOM = 17.5

/**
 * Chrome and Safari on macOS report one slow notch of a classic (non-smooth) wheel as this many
 * pixels, and faster turns as whole multiples. maplibre uses the same constant to spot real wheels.
 */
export const MAC_NOTCH_PX = 4.000244140625
const PX_PER_NOTCH = 100
const LINES_PER_NOTCH = 3
const MAX_NOTCHES_PER_EVENT = 3
/** A pause this long starts a new scroll gesture. */
const GESTURE_GAP_MS = 300

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export interface WheelSample {
  deltaY: number
  deltaMode: number
  timeStamp: number
}

/**
 * Returns a function that turns wheel events into whole notches (positive = rolled forward = zoom in),
 * each event clamped to ±3:
 * - Line or page deltas only come from notched wheels (Firefox), so every event is at least one notch.
 * - Pixel deltas that are multiples of MAC_NOTCH_PX are macOS wheel notches: one notch per event for
 *   the rest of that gesture, ignoring macOS scroll acceleration.
 * - Other pixel deltas (about 100 px per notch on Windows and Linux, a few px per event on trackpads)
 *   add up at 100 px per notch with the fraction carried over. The first event of a gesture always
 *   counts as a notch, so one slow click is never lost.
 */
export function createWheelNormaliser(): (event: WheelSample) => number {
  let carry = 0
  let lastAt = Number.NEGATIVE_INFINITY
  let macWheel = false

  return ({ deltaY, deltaMode, timeStamp }) => {
    const newGesture = timeStamp - lastAt > GESTURE_GAP_MS
    lastAt = timeStamp
    if (newGesture) {
      carry = 0
      macWheel = false
    }
    if (deltaY === 0) return 0
    const direction = deltaY < 0 ? 1 : -1

    if (deltaMode !== 0) {
      const lines = deltaMode === 1 ? Math.abs(deltaY) : Math.abs(deltaY) * LINES_PER_NOTCH
      return direction * clamp(Math.round(lines / LINES_PER_NOTCH), 1, MAX_NOTCHES_PER_EVENT)
    }

    if (macWheel || isWholeMultiple(Math.abs(deltaY), MAC_NOTCH_PX)) {
      macWheel = true
      return direction
    }

    carry -= deltaY / PX_PER_NOTCH
    if (newGesture && Math.abs(carry) < 1) carry = direction
    const whole = Math.trunc(carry)
    carry -= whole
    return clamp(whole, -MAX_NOTCHES_PER_EVENT, MAX_NOTCHES_PER_EVENT)
  }
}

function isWholeMultiple(value: number, unit: number): boolean {
  const ratio = value / unit
  return ratio >= 0.5 && Math.abs(ratio - Math.round(ratio)) < 1e-6
}

/** Notches from the overview to full zoom (the last one may be a partial step). */
export function notchCount(zMin: number, zMax: number): number {
  return Math.max(1, Math.ceil((zMax - zMin) / NOTCH_ZOOM - 1e-6))
}

export function zoomForNotch(notch: number, zMin: number, zMax: number): number {
  return Math.min(zMin + notch * NOTCH_ZOOM, zMax)
}

/** t in the spec: 0 at the city overview, 1 at full zoom. */
export function dialProgress(zoom: number, zMin: number, zMax: number): number {
  return zMax > zMin ? clamp((zoom - zMin) / (zMax - zMin), 0, 1) : 0
}

/**
 * Camera centre for a dial position: centre = lerp(city, target, ease(t)).
 * The ease cancels the doubling of scale per zoom level, so the target holds its place on screen
 * and then slides to the middle near full zoom. (A plain smoothstep throws it off-screen mid-way.)
 */
export function pathCenter(
  city: [number, number],
  target: [number, number] | null,
  t: number,
  span: number,
): [number, number] {
  if (!target) return city
  const eased = span > 0 ? (1 - 2 ** (-span * t)) / (1 - 2 ** -span) : t
  return [city[0] + (target[0] - city[0]) * eased, city[1] + (target[1] - city[1]) * eased]
}
