import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button, Callout } from '../../components/ui'
import { useSession } from '../../state/store'
import { cx } from '../scan/util'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import styles from './TestPage.module.css'
import {
  EMPTY_STATS,
  PATTERN_TEXT,
  TARGET_COUNT,
  TARGET_UNITS,
  TRACK_UNITS,
  addWheelEvent,
  classifyPattern,
  targetsHit,
} from './wheel'
import type { WheelPattern, WheelStats } from './wheel'

type Phase = 'ready' | 'running' | 'done'

/** Legacy WheelEvent.wheelDeltaY is not in the DOM typings; read it defensively. */
function legacyWheelDeltaY(e: WheelEvent): number | undefined {
  const value = (e as WheelEvent & { wheelDeltaY?: unknown }).wheelDeltaY
  return typeof value === 'number' ? value : undefined
}

function isDialogScroll(event: WheelEvent): boolean {
  return event.target instanceof Element && event.target.closest('dialog[open]') !== null
}

/** Five targets light up as real wheel events arrive. */
export default function ScrollTest({ confirmed }: { confirmed: boolean }) {
  const result = useSession((s) => s.scrollTest)
  const setScrollTest = useSession((s) => s.setScrollTest)
  const [phase, setPhase] = useState<Phase>(result ? 'done' : 'ready')
  const [stats, setStats] = useState<WheelStats>(EMPTY_STATS)
  const [stalled, setStalled] = useState(false)
  // Refs mirror what the window listener needs between renders.
  const statsRef = useRef<WheelStats>(EMPTY_STATS)
  const runningRef = useRef(false)
  const trackRef = useRef<HTMLDivElement>(null)

  const record = (final: WheelStats) => {
    runningRef.current = false
    const hits = targetsHit(final.pointer)
    setScrollTest({
      passed: hits >= TARGET_COUNT,
      targetsHit: hits,
      targetsTotal: TARGET_COUNT,
      wheelEvents: final.events,
      pattern: classifyPattern(final),
      userConfirmedDevice: confirmed,
      at: new Date().toISOString(),
    })
    setPhase('done')
  }

  const onWheel = useEffectEvent((e: WheelEvent) => {
    if (e.ctrlKey || isDialogScroll(e)) return
    e.preventDefault()
    if (!runningRef.current) return
    const next = addWheelEvent(statsRef.current, {
      deltaY: e.deltaY,
      deltaMode: e.deltaMode,
      wheelDeltaY: legacyWheelDeltaY(e),
      time: e.timeStamp,
    })
    statsRef.current = next
    setStats(next)
    setStalled(false)
    if (targetsHit(next.pointer) >= TARGET_COUNT) record(next)
  })

  // While the test runs the wheel drives the targets, not the page.
  useEffect(() => {
    if (phase !== 'running') return
    const listener = (e: WheelEvent) => onWheel(e)
    window.addEventListener('wheel', listener, { passive: false })
    return () => {
      window.removeEventListener('wheel', listener)
      // Swallow the tail of a fast spin so the page doesn't jump when the test ends.
      const swallow = (e: WheelEvent) => {
        if (!e.ctrlKey && !isDialogScroll(e)) e.preventDefault()
      }
      window.addEventListener('wheel', swallow, { passive: false })
      window.setTimeout(() => window.removeEventListener('wheel', swallow), 600)
    }
  }, [phase])

  useEffect(() => {
    if (phase !== 'running' || stats.events > 0) return
    const timer = window.setTimeout(() => setStalled(true), 8000)
    return () => window.clearTimeout(timer)
  }, [phase, stats.events])

  const start = () => {
    statsRef.current = EMPTY_STATS
    runningRef.current = true
    setStats(EMPTY_STATS)
    setStalled(false)
    setScrollTest(null)
    setPhase('running')
    trackRef.current?.scrollIntoView({ block: 'nearest' })
  }

  const stop = () => {
    if (runningRef.current) record(statsRef.current)
  }

  const reset = () => {
    runningRef.current = false
    statsRef.current = EMPTY_STATS
    setStats(EMPTY_STATS)
    setStalled(false)
    setScrollTest(null)
    setPhase('ready')
  }

  const shown: Phase = phase === 'done' && !result ? 'ready' : phase
  const finished = shown === 'done' && result !== null
  const hits = finished ? result.targetsHit : targetsHit(stats.pointer)
  const events = finished ? result.wheelEvents : stats.events
  const pattern: WheelPattern = finished ? result.pattern : classifyPattern(stats)
  const pointer = finished ? Math.max(stats.pointer, hits > 0 ? TARGET_UNITS[hits - 1] : 0) : stats.pointer
  const progress = Math.min(1, pointer / TRACK_UNITS)

  const status = shown === 'ready' ? 'Ready' : shown === 'running' ? 'Listening' : result?.passed ? 'Passed' : 'Ended'

  return (
    <section className={styles.section} aria-labelledby="scroll-test-title">
      <div className={styles.sectionHead}>
        <span className={styles.iconSlot}><InterfaceIcon name="mouse" /></span>
        <div>
          <h2 id="scroll-test-title">Scroll test</h2>
          <p className={styles.muted}>Check the wheel without opening the mouse.</p>
        </div>
      </div>
      <div ref={trackRef} className={cx(styles.track, shown === 'running' && styles.trackLive)}>
        <div className={styles.trackTop}>
          <p className={styles.count} aria-live="polite" aria-atomic="true">
            <span className={styles.countNum}>
              {hits}<span> / {TARGET_COUNT}</span>
            </span>
            <span className={styles.countLabel}>targets reached</span>
          </p>
          <span className={cx(styles.trackStatus, (shown === 'running' || result?.passed) && styles.trackStatusOn)}>{status}</span>
        </div>
        <div className={styles.trackInner}>
          <span className={styles.rail} aria-hidden="true">
            <span className={styles.railFill} style={{ width: `${progress * 100}%` }} />
          </span>
          <ol className={styles.targets} aria-label="Scroll targets">
            {TARGET_UNITS.map((units, i) => {
              const lit = i < hits
              return (
                <li
                  key={units}
                  className={cx(styles.target, lit && styles.targetLit)}
                  style={{ left: `${(units / TRACK_UNITS) * 100}%` }}
                >
                  <span className={styles.targetDot} aria-hidden="true">
                    {lit ? <InterfaceIcon name="check" size={17} /> : i + 1}
                  </span>
                  <span className="rc-visually-hidden">{`Target ${i + 1} ${lit ? 'reached' : 'pending'}`}</span>
                </li>
              )
            })}
          </ol>
          <span className={styles.origin} aria-hidden="true" />
          {shown === 'running' && <span className={styles.cursor} style={{ left: `${progress * 100}%` }} aria-hidden="true" />}
        </div>
      </div>

      <div className={styles.readout}>
        {shown === 'ready' && (
          <p className={styles.muted}>Start the test, then turn the mouse wheel down until you reach all five targets.</p>
        )}
        {shown === 'running' && (
          <div className={styles.hints} aria-live="polite">
            <p className={styles.muted}>Roll down. Each target takes about three notches.</p>
            {stalled && <p className={styles.hintWarn}>No input yet. Check that the mouse is plugged in and try rolling again.</p>}
            {stats.upward >= 3 && stats.pointer < 1 && (
              <p className={styles.hintWarn}>The wheel is turning up. Roll the wheel the other way.</p>
            )}
          </div>
        )}

        {shown !== 'ready' && (
          <div className={styles.inputDetails}>
            <p><span className="rc-mono">{events}</span> wheel {events === 1 ? 'event' : 'events'}</p>
            {pattern !== 'unknown' && (
              <p className={cx(styles.pattern, styles[`pattern_${pattern}`])}>
                <span className={styles.patternDot} aria-hidden="true" />
                {PATTERN_TEXT[pattern]}
              </p>
            )}
          </div>
        )}

        {finished && (
          result.passed ? (
            <Callout tone="ok" title="Scroll input works">
              <p>All five targets registered. Confirm which mouse you used before saving.</p>
            </Callout>
          ) : result.targetsHit > 0 ? (
            <Callout tone="warn" title="Partial scroll result">
              <p>{result.targetsHit} of {TARGET_COUNT} targets registered before you stopped. Run it again or save this result.</p>
            </Callout>
          ) : (
            <Callout tone="danger" title="No targets registered">
              <p>Check the USB connection and roll the wheel down. You can retest or save this as a failed test.</p>
            </Callout>
          )
        )}

        <div className={styles.actions}>
          {shown === 'ready' && (
            <Button variant="primary" onClick={start}>
              Start scroll test <InterfaceIcon name="arrow" size={16} />
            </Button>
          )}
          {shown === 'running' && <Button onClick={stop}>Stop test</Button>}
          {shown === 'done' && <Button onClick={start}>Run again</Button>}
          {shown !== 'ready' && <Button variant="ghost" onClick={reset}>Reset</Button>}
        </div>
      </div>
    </section>
  )
}
