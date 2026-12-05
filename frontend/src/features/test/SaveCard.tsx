import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../api/client'
import type { ScanResult } from '../../api/types'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Button, Callout, Spinner, StatusBadge } from '../../components/ui'
import { useSession } from '../../state/store'
import { errorMessage } from '../scan/util'
import { buildMouseBatch, isBatchSaved, scrollStatus } from './inventoryBatch'
import styles from './TestPage.module.css'

const SAVED_AS = { working: 'working', partial: 'partly working', faulty: 'failed', untested: 'untested' } as const

export default function SaveCard({
  scan,
  confirmed,
  onConfirmedChange,
}: {
  scan: ScanResult
  confirmed: boolean
  onConfirmedChange: (confirmed: boolean) => void
}) {
  const scrollTest = useSession((s) => s.scrollTest)
  const buttonTest = useSession((s) => s.buttonTest)
  const inventory = useSession((s) => s.inventory)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const batch = useMemo(
    () => (scrollTest ? buildMouseBatch(scan, scrollTest, buttonTest) : null),
    [scan, scrollTest, buttonTest],
  )
  const saved = batch !== null && isBatchSaved(batch, inventory)

  const save = async () => {
    if (!batch) return
    setSaving(true)
    setError(null)
    try {
      const savedItems = await api.addInventoryBatch(batch)
      const savedIds = new Set(savedItems.map((item) => item.id))
      useSession.setState((s) => ({ inventory: [...savedItems, ...s.inventory.filter((item) => !savedIds.has(item.id))] }))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className={styles.section} aria-labelledby="save-title">
      <div className={styles.sectionHead}>
        <span className={styles.iconSlot}><InterfaceIcon name="inventory" /></span>
        <h2 id="save-title">Save to inventory</h2>
      </div>
      {!scrollTest || !batch ? (
        <p className={styles.muted}>Complete the scroll test to save your device and the status of its parts.</p>
      ) : saved ? (
        <div className={styles.stack}>
          <Callout tone="ok" title="Added to inventory">
            <p>Your scroll input was saved as {SAVED_AS[scrollStatus(scrollTest)]}.</p>
          </Callout>
          <Link to="/build" className="rc-btn rc-btn--primary rc-btn--block">
            See what you can build <InterfaceIcon name="arrow" size={16} />
          </Link>
        </div>
      ) : (
        <div className={styles.stack}>
          <ul className={styles.saveList} aria-label="Items to save">
            {batch.map((item) => (
              <li key={item.component_type} className={styles.saveRow}>
                <span>{item.kind === 'assembly' ? scan.item.label : item.label}</span>
                <StatusBadge status={item.status ?? 'untested'} />
              </li>
            ))}
          </ul>
          {(scrollTest.pattern === 'smooth' || scrollTest.pattern === 'mixed') && (
            <Callout tone="warn" title="Possible trackpad input">
              <p>If you used the trackpad, run the test again with the wired mouse.</p>
            </Callout>
          )}
          <label className={styles.check}>
            <input type="checkbox" checked={confirmed} onChange={(e) => onConfirmedChange(e.target.checked)} disabled={saving} />
            <span>I used the old mouse's wheel</span>
          </label>
          {error && (
            <Callout tone="danger" title="Your parts weren't saved">
              <p>{error} Check the connection, then try again.</p>
            </Callout>
          )}
          <Button variant="primary" block onClick={save} disabled={!confirmed || saving}>
            {saving && <Spinner label="Saving" />}
            Save to inventory
          </Button>
        </div>
      )}
    </section>
  )
}
