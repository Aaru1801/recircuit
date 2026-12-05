import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import type { ItemInfo, ScanResult } from '../../api/types'
import { Button, Callout, Card, Spinner } from '../../components/ui'
import styles from './ScanPage.module.css'
import { errorMessage } from './util'

/** "What is it?" picker for when the AI couldn't identify the photo. */
export default function IdentifyPicker({
  scanId,
  onIdentified,
}: {
  scanId: string
  onIdentified: (result: ScanResult) => void
}) {
  const [items, setItems] = useState<ItemInfo[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .catalog()
      .then((catalog) => {
        if (!alive) return
        setItems(catalog.items.filter((i) => i.id !== 'unknown').sort((a, b) => a.label.localeCompare(b.label)))
      })
      .catch((err: unknown) => {
        if (alive) setLoadError(errorMessage(err))
      })
    return () => {
      alive = false
    }
  }, [attempt])

  const identify = async (category: string) => {
    setBusyId(category)
    setError(null)
    try {
      onIdentified(await api.identifyScan(scanId, category))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card className={styles.stack}>
      <h3>What is it?</h3>
      <p className={styles.muted}>Pick the closest match. You'll get the usual parts and checks for that kind of device.</p>
      {loadError ? (
        <Callout tone="danger" title="The list of device types didn't load">
          <p>{loadError}</p>
          <div className={styles.actions}>
            <Button
              size="sm"
              onClick={() => {
                setLoadError(null)
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </Button>
          </div>
        </Callout>
      ) : items === null ? (
        <p className={styles.loadingLine}>
          <Spinner label="Loading device types" /> Loading device types…
        </p>
      ) : (
        <ul className={styles.chips} aria-label="Device types">
          {items.map((item) => (
            <li key={item.id}>
              <Button size="sm" onClick={() => identify(item.id)} disabled={busyId !== null}>
                {busyId === item.id && <Spinner label="Identifying" />}
                {item.label}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <Callout tone="danger" title="That didn't work">
          <p>{error} Try again, or use the sample scan.</p>
        </Callout>
      )}
    </Card>
  )
}
