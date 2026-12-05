// Pure scroll-test logic: how far each wheel event moves the pointer, and whether the
// stream of events looks like a notched mouse wheel or a smooth trackpad.
import type { ScrollTestResult } from '../../api/types'

export type WheelPattern = ScrollTestResult['pattern']

/** Pointer units at which the five targets light up (one unit is about one wheel notch). */
export const TARGET_UNITS = [3, 6, 9, 12, 15] as const
export const TARGET_COUNT = TARGET_UNITS.length
export const TRACK_UNITS = TARGET_UNITS[TARGET_COUNT - 1]

export interface WheelSample {
  deltaY: number
  deltaMode: number
  /** Legacy WheelEvent.wheelDeltaY (Chromium, WebKit): a multiple of 120 per physical notch. */
  wheelDeltaY?: number
  /** Event timestamp in ms. */
  time: number
}

export interface WheelStats {
  /** Units travelled downward, capped at TRACK_UNITS. */
  pointer: number
  /** Wheel events with a vertical delta, either direction. */
  events: number
  /** Events that looked like a physical notch. */
  notched: number
  /** Events that scrolled up (they don't move the pointer). */
  upward: number
  lastTime: number | null
}

export const EMPTY_STATS: WheelStats = { pointer: 0, events: 0, notched: 0, upward: 0, lastTime: null }

/** deltaY in pixels: line mode is about 33 px per line, page mode about 400 px per page. */
export function normaliseDelta(deltaY: number, deltaMode: number): number {
  return deltaY * (deltaMode === 1 ? 33 : deltaMode === 2 ? 400 : 1)
}

/** One event looks like a wheel notch: line mode, a big delta after a pause, or a legacy 120 step. */
export function looksNotched(sample: WheelSample, gapMs: number): boolean {
  if (sample.deltaMode === 1) return true
  if (Math.abs(sample.deltaY) >= 15 && gapMs >= 20) return true
  const legacy = sample.wheelDeltaY
  return typeof legacy === 'number' && legacy !== 0 && legacy % 120 === 0
}

export function addWheelEvent(stats: WheelStats, sample: WheelSample): WheelStats {
  if (sample.deltaY === 0) return stats
  const gap = stats.lastTime === null ? Number.POSITIVE_INFINITY : sample.time - stats.lastTime
  const step = Math.min(1, Math.abs(normaliseDelta(sample.deltaY, sample.deltaMode)) / 50)
  return {
    pointer: sample.deltaY > 0 ? Math.min(TRACK_UNITS, stats.pointer + step) : stats.pointer,
    events: stats.events + 1,
    notched: stats.notched + (looksNotched(sample, gap) ? 1 : 0),
    upward: stats.upward + (sample.deltaY < 0 ? 1 : 0),
    lastTime: sample.time,
  }
}

export function targetsHit(pointer: number): number {
  // Small tolerance: many fractional trackpad steps rarely sum to an exact integer.
  return TARGET_UNITS.filter((units) => pointer >= units - 1e-6).length
}

export function classifyPattern(stats: Pick<WheelStats, 'events' | 'notched'>): WheelPattern {
  if (stats.events < 3) return 'unknown'
  const share = stats.notched / stats.events
  if (share >= 0.75) return 'notched'
  if (share <= 0.25) return 'smooth'
  return 'mixed'
}

export const PATTERN_TEXT: Record<WheelPattern, string> = {
  notched: 'Looks like a notched mouse wheel',
  smooth: "Looks like a trackpad: use the old mouse's wheel",
  mixed: "Looks like a mix of wheel notches and smooth scrolling: use only the old mouse's wheel",
  unknown: 'Roll a few notches so we can tell a wheel from a trackpad',
}

/** Word used in saved test records, e.g. "5/5 targets, 23 wheel events, notched pattern". */
export const PATTERN_WORD: Record<WheelPattern, string> = {
  notched: 'notched',
  smooth: 'smooth',
  mixed: 'mixed',
  unknown: 'unclear',
}
