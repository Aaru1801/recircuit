// Small helpers shared by the scan, test and inventory features.
import { ApiError } from '../../api/client'
import type { Confidence, ScanResult } from '../../api/types'
import type { BadgeTone } from '../../components/ui'

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

/** Plain-language reason for a failed request (callers add what to do next). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 413) return 'That file is too large for the server.'
    if (err.status >= 500) return `The server hit a problem or isn't running (error ${err.status}).`
    // FastAPI validation errors carry no readable sentence; client.ts then falls back to "422 Unprocessable…".
    return /^\d{3}\b/.test(err.message) ? `The server turned the request down (error ${err.status}).` : err.message
  }
  if (err instanceof TypeError) return "The ReCircuit server isn't responding. Check that the backend is running."
  if (err instanceof Error && err.message) return err.message
  return 'Something went wrong.'
}

export function formatTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export const CONFIDENCE: Record<Confidence, { tone: BadgeTone; label: string }> = {
  high: { tone: 'ok', label: 'High confidence' },
  medium: { tone: 'info', label: 'Medium confidence' },
  low: { tone: 'warn', label: 'Low confidence' },
}

/** In-app tests a scanned part can link to. */
export const TEST_LINKS: Record<string, { to: string; label: string }> = {
  scroll_test: { to: '/test', label: 'Run the scroll test' },
  button_test: { to: '/test#buttons', label: 'Run the click test' },
}

export function testLink(testId: string | null): { to: string; label: string } {
  return (testId && TEST_LINKS[testId]) || { to: '/test', label: 'Open the tests' }
}

const HAZARD_LABELS: Record<string, string> = {
  lithium_battery: 'Lithium battery',
  mains_voltage: 'Mains voltage',
  crt: 'Picture tube (CRT)',
  high_voltage: 'High voltage',
  capacitor: 'Charged capacitors',
  mercury: 'Mercury',
}

export function hazardLabel(kind: string): string {
  const known = HAZARD_LABELS[kind]
  if (known) return known
  const words = kind.replaceAll('_', ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Where a scan result came from, as shown on its badge. */
export function scanSource(scan: ScanResult): { tone: BadgeTone; label: string } {
  switch (scan.source) {
    case 'gemini':
      return { tone: 'info', label: `Gemini ${scan.model?.replace(/^gemini-/i, '') ?? ''}`.trim() }
    case 'sample':
      return { tone: 'sample', label: 'Sample scan' }
    case 'manual':
      return { tone: 'neutral', label: 'You chose the type' }
    default:
      return { tone: 'warn', label: 'Not identified' }
  }
}
