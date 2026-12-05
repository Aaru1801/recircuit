import { Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router'
import InventoryDrawer from '../features/inventory/InventoryDrawer'
import { useSession } from '../state/store'
import { InterfaceIcon } from './InterfaceIcon'
import type { InterfaceIconName } from './InterfaceIcon'
import { Spinner } from './ui'
import styles from './AppShell.module.css'

export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" rx="11" fill="var(--rc-pcb)" />
      <path
        d="M10.7 16a7.6 7.6 0 0 1 12.6-3.6l2 1.9m0 0v-4.1m0 4.1h-4.1M25.3 20a7.6 7.6 0 0 1-12.6 3.6l-2-1.9m0 0v4.1m0-4.1h4.1"
        fill="none"
        stroke="#f1faf4"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="18" r="2" fill="#a8e4b9" />
    </svg>
  )
}

const routes = [
  { to: '/', label: 'Scan', icon: 'scan' },
  { to: '/test', label: 'Test', icon: 'test' },
  { to: '/build', label: 'Build', icon: 'build' },
  { to: '/workbench', label: 'Workbench', icon: 'workbench' },
  { to: '/city', label: 'City', icon: 'city' },
  { to: '/demo', label: 'Demo', icon: 'demo' },
] as const satisfies ReadonlyArray<{ to: string; label: string; icon: InterfaceIconName }>

export default function AppShell() {
  const { pathname, hash } = useLocation()
  const navigation = useNavigationType()
  const inventoryCount = useSession((s) => s.inventory.length)
  const refreshInventory = useSession((s) => s.refreshInventory)
  const scanned = useSession((s) => s.scan !== null)
  const tested = useSession((s) => Boolean(s.scrollTest?.passed))
  const projectPicked = useSession((s) => s.selectedProjectId !== null)
  const cradleFit = useSession((s) => s.cradleDerived !== null)
  const venuePicked = useSession((s) => s.selectedVenueId !== null)
  const completed = [scanned, tested, projectPicked, cradleFit, venuePicked, false]
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    if (navigation !== 'POP' && !hash) window.scrollTo(0, 0)
  }, [pathname, hash, navigation])

  useEffect(() => {
    refreshInventory().catch(() => {
      /* People can still navigate when the backend is offline. */
    })
  }, [refreshInventory])

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">Skip to content</a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <NavLink to="/" className={styles.brand} aria-label="ReCircuit home">
            <LogoMark />
            <span className={styles.wordmark}>ReCircuit</span>
          </NavLink>
          <nav className={styles.steps} aria-label="Journey">
            <ol>
              {routes.map(({ to, label, icon }, i) => (
                <li key={to}>
                  <NavLink to={to} end className={styles.step}>
                    <InterfaceIcon name={icon} size={17} />
                    <span>{label}</span>
                    {completed[i] && (
                      <>
                        <span className={styles.complete}><InterfaceIcon name="check" size={11} /></span>
                        <span className="rc-visually-hidden"> (done)</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ol>
          </nav>
          <button
            type="button"
            className={styles.inventoryBtn}
            onClick={() => setDrawerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
          >
            <InterfaceIcon name="inventory" size={18} />
            <span>Inventory</span>
            <span className={styles.count}>{inventoryCount}</span>
          </button>
        </div>
      </header>
      <div id="main" className={styles.main} tabIndex={-1}>
        <Suspense
          fallback={
            <div className={styles.loading} role="status">
              <Spinner /> Loading page…
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </div>
      <InventoryDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  )
}
