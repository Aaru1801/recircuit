import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../api/client'
import type { InventoryItem } from '../../api/types'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Button, Callout, Spinner, StatusBadge } from '../../components/ui'
import { useSession } from '../../state/store'
import { errorMessage, formatTime } from '../scan/util'
import styles from './InventoryDrawer.module.css'

const GROUPS = [
  { kind: 'assembly', label: 'Assemblies', icon: 'build' },
  { kind: 'component', label: 'Components', icon: 'workbench' },
  { kind: 'device', label: 'Devices', icon: 'mouse' },
] as const

type Removal = InventoryItem | 'all'

export default function InventoryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const inventory = useSession((s) => s.inventory)
  const refreshInventory = useSession((s) => s.refreshInventory)
  const [loadResult, setLoadResult] = useState<{ error: string | null } | null>(null)
  const [mutationError, setMutationError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<Removal | null>(null)
  const [removing, setRemoving] = useState(false)
  const [retry, setRetry] = useState(0)
  const loading = loadResult === null
  const loadError = loadResult?.error

  useEffect(() => {
    const element = dialog.current
    if (open && element && !element.open) element.showModal()
    if (!open && element?.open) element.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    let active = true
    refreshInventory().then(
      () => { if (active) setLoadResult({ error: null }) },
      (err: unknown) => { if (active) setLoadResult({ error: errorMessage(err) }) },
    )
    return () => { active = false }
  }, [open, refreshInventory, retry])

  const close = () => {
    setConfirmation(null)
    setMutationError(null)
    setLoadResult(null)
    onClose()
  }

  const reload = () => {
    setLoadResult(null)
    setRetry((n) => n + 1)
  }

  const askToRemove = (target: Removal) => {
    setConfirmation(target)
    setMutationError(null)
  }

  const remove = async () => {
    if (!confirmation || removing || loading) return
    setRemoving(true)
    setMutationError(null)
    try {
      if (confirmation === 'all') {
        await api.clearInventory()
        useSession.setState({ inventory: [] })
      } else {
        await api.deleteInventory(confirmation.id)
        useSession.setState((s) => ({ inventory: s.inventory.filter((item) => item.id !== confirmation.id) }))
      }
      setConfirmation(null)
      dialog.current?.querySelector<HTMLButtonElement>('[data-close-drawer]')?.focus()
    } catch (err) {
      setMutationError(errorMessage(err))
    } finally {
      setRemoving(false)
    }
  }

  const workingCount = inventory.filter((item) => item.status === 'working').length

  return (
    <dialog
      ref={dialog}
      className={styles.drawer}
      aria-labelledby="inventory-title"
      onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.mark}><InterfaceIcon name="inventory" size={24} /></div>
          <div>
            <h2 id="inventory-title">Inventory</h2>
            <p>
              {inventory.length > 0
                ? `${inventory.length} saved · ${workingCount} working`
                : 'Recovered devices and parts'}
            </p>
          </div>
          <button type="button" className={styles.iconButton} aria-label="Close inventory" data-close-drawer onClick={close}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div className={styles.content}>
          {loadError && (
            <Callout tone="warn" title="Inventory couldn't be refreshed">
              <p>{loadError}</p>
              <Button size="sm" onClick={reload} className={styles.retry}>Retry</Button>
            </Callout>
          )}

          {inventory.length === 0 && (loading ? (
            <div className={styles.loading} aria-live="polite">
              <Spinner label="Loading inventory" /> Loading inventory…
            </div>
          ) : !loadError ? (
            <div className={styles.empty}>
              <div className={styles.mark}><InterfaceIcon name="inventory" size={28} /></div>
              <h3>No saved parts yet</h3>
              <p>Scan and test a wired mouse to save the assembly and its parts here.</p>
              <Link to="/" className="rc-btn rc-btn--primary" onClick={close}>
                Open Scan <InterfaceIcon name="arrow" size={16} />
              </Link>
            </div>
          ) : null)}

          {GROUPS.map(({ kind, label, icon }) => {
            const items = inventory.filter((item) => item.kind === kind)
            if (!items.length) return null
            return (
              <section key={kind} className={styles.group} aria-labelledby={`inventory-${kind}`}>
                <h3 id={`inventory-${kind}`}>
                  <InterfaceIcon name={icon} size={17} /> {label}
                  <span className={styles.groupCount}>{items.length}</span>
                </h3>
                <ul className={styles.items}>
                  {items.map((item) => (
                    <InventoryRow
                      key={item.id}
                      item={item}
                      disabled={removing || loading}
                      onRemove={() => askToRemove(item)}
                    />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>

        {(inventory.length > 0 || confirmation || mutationError) && (
          <footer className={styles.footer}>
            {confirmation && (
              <section className={styles.confirmation} aria-labelledby="inventory-confirmation-title">
                <h3 id="inventory-confirmation-title">
                  {confirmation === 'all' ? 'Clear inventory?' : `Remove ${confirmation.label}?`}
                </h3>
                <p>{confirmation === 'all' ? 'All saved parts and their test records will be removed.' : 'This item and its test records will be removed.'}</p>
                {mutationError && <p className={styles.error} role="alert">{mutationError}</p>}
                <div className={styles.footerActions}>
                  <Button variant="ghost" onClick={() => setConfirmation(null)} disabled={removing}>Cancel</Button>
                  <Button variant="danger" onClick={remove} disabled={removing || loading}>
                    {removing && <Spinner label="Removing" />}
                    {confirmation === 'all' ? 'Clear inventory' : 'Remove item'}
                  </Button>
                </div>
              </section>
            )}
            {!confirmation && (
              <>
                {mutationError && <p className={styles.error} role="alert">{mutationError}</p>}
                <div className={styles.footerActions}>
                  <Button variant="ghost" onClick={() => askToRemove('all')} disabled={removing || loading || inventory.length === 0}>Clear inventory</Button>
                  <Link to="/build" className="rc-btn rc-btn--primary" onClick={close}>
                    See build ideas <InterfaceIcon name="arrow" size={16} />
                  </Link>
                </div>
              </>
            )}
          </footer>
        )}
      </div>
    </dialog>
  )
}

function InventoryRow({ item, onRemove, disabled }: { item: InventoryItem; onRemove: () => void; disabled: boolean }) {
  const hasDetails = item.tests.length > 0 || Boolean(item.notes)
  return (
    <li className={styles.row}>
      <div className={styles.rowTop}>
        <div>
          <h4>{item.label}</h4>
          {item.source_item_label && <p className={styles.source}>From {item.source_item_label}</p>}
        </div>
        <button
          type="button"
          className={styles.iconButton}
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Remove ${item.label}`}
          title="Remove item"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18m-2 0-1 14H6L5 6m4 0V4h6v2m-5 4v6m4-6v6" />
          </svg>
        </button>
      </div>
      <StatusBadge status={item.status} />
      {hasDetails && (
        <details className={styles.details}>
          <summary>{item.tests.length > 0 ? `Test details (${item.tests.length})` : 'Notes'}</summary>
          {item.tests.length > 0 && (
            <ul className={styles.records}>
              {item.tests.map((test, index) => (
                <li key={`${test.test_id}-${test.at}-${index}`}>
                  <div>
                    <strong>{test.label}</strong>
                    <span className={test.passed ? styles.passed : styles.error}>{test.passed ? 'Passed' : 'Did not pass'}</span>
                  </div>
                  <p>{test.detail}</p>
                  <time dateTime={test.at}>{formatTime(test.at)}</time>
                </li>
              ))}
            </ul>
          )}
          {item.notes && <p className={styles.note}>{item.notes}</p>}
        </details>
      )}
    </li>
  )
}
