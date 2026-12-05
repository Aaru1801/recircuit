import type { MouseEvent, PointerEvent } from 'react'
import type { ButtonTestResult } from '../../api/types'
import { Badge, Button } from '../../components/ui'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { useSession } from '../../state/store'
import { cx } from '../scan/util'
import MouseButtonIcon from './MouseButtonIcon'
import styles from './TestPage.module.css'

type ButtonKey = 'left' | 'right' | 'middle'

const NONE: ButtonTestResult = { left: false, right: false, middle: false, at: '' }

const PADS: Array<{ key: ButtonKey; title: string; how: string }> = [
  { key: 'left', title: 'Left click', how: 'Click with the left button.' },
  { key: 'right', title: 'Right click', how: 'Click with the right button.' },
  { key: 'middle', title: 'Wheel press', how: 'Press the wheel down.' },
]

/** Optional click test: one pad per mouse button. Only real mouse presses count. */
export default function ButtonTest() {
  const result = useSession((s) => s.buttonTest)
  const setButtonTest = useSession((s) => s.setButtonTest)
  const state = result ?? NONE
  const working = PADS.filter((pad) => state[pad.key]).length

  const mark = (key: ButtonKey) => {
    const current = useSession.getState().buttonTest ?? NONE
    if (current[key]) return
    setButtonTest({ ...current, [key]: true, at: new Date().toISOString() })
  }

  // Keyboard activation fires click but never pointerdown/mousedown, so it can't fake a pass.
  const handlers = (key: ButtonKey) => {
    switch (key) {
      case 'left':
        return {
          onPointerDown: (e: PointerEvent) => {
            if (e.pointerType === 'mouse' && e.button === 0 && !e.ctrlKey) mark('left')
          },
        }
      case 'right':
        return {
          onPointerDown: (e: PointerEvent) => {
            if (e.pointerType === 'mouse' && e.button === 2) mark('right')
          },
          onContextMenu: (e: MouseEvent) => e.preventDefault(),
        }
      case 'middle':
        // Middle presses start autoscroll (Windows) or paste (Linux) unless cancelled.
        return {
          onMouseDown: (e: MouseEvent) => {
            if (e.button !== 1) return
            e.preventDefault()
            mark('middle')
          },
          onAuxClick: (e: MouseEvent) => {
            if (e.button !== 1) return
            e.preventDefault()
            mark('middle')
          },
        }
    }
  }

  return (
    <section id="buttons" className={cx(styles.section, styles.anchor)} aria-labelledby="buttons-title">
      <div className={styles.sectionHead}>
        <span className={styles.iconSlot}><InterfaceIcon name="test" /></span>
        <div>
          <h2 id="buttons-title">Click test</h2>
          <p className={styles.muted}>Use the matching mouse button on each pad.</p>
        </div>
        <Badge>Optional</Badge>
      </div>
      <div className={styles.pads}>
        {PADS.map((pad) => (
          <button
            key={pad.key}
            type="button"
            className={cx(styles.pad, state[pad.key] && styles.padOk)}
            aria-describedby="buttons-status"
            {...handlers(pad.key)}
          >
            <span className={styles.padIcon}>
              {state[pad.key] ? <InterfaceIcon name="check" /> : <MouseButtonIcon button={pad.key} />}
            </span>
            <span className={styles.padTitle}>{pad.title}</span>
            <span className={styles.padState}>{state[pad.key] ? 'Registered' : pad.how}</span>
          </button>
        ))}
      </div>
      <div className={styles.actions}>
        <p id="buttons-status" className={styles.padCount} aria-live="polite">
          {working === 3 ? 'All three buttons work' : <><span className="rc-mono">{working} / 3</span> buttons registered</>}
        </p>
        {result && (
          <Button variant="ghost" size="sm" onClick={() => setButtonTest(null)}>
            Reset
          </Button>
        )}
      </div>
    </section>
  )
}
