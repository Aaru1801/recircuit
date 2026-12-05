import { useCallback, useEffect, useRef, useState } from 'react'
import type { MapLibreMap, MapOptions } from 'maplibre-gl'
import { Link } from 'react-router'
import { Badge, Button, ProvenanceBadge } from '../../components/ui'
import { useSession } from '../../state/store'
import OakvilleMap from '../city/map/OakvilleMap'
import { OAKVILLE_FALLBACK } from '../city/map/mapConfig'
import { clamp, createWheelNormaliser, DIAL_MAX_ZOOM, dialProgress, notchCount, pathCenter, zoomForNotch } from '../demo/dialMath'
import styles from './DialPage.module.css'

export interface DialSite {
  id: string
  name: string
  address: string
  lng: number
  lat: number
  layer: 'use'
  use: string
  helps: string
}

const SAMPLE_SITES: readonly DialSite[] = [
  {
    id: 'opl_central_branch',
    name: 'Oakville Public Library – Central Branch',
    address: '120 Navy Street, Oakville',
    lng: -79.6709155,
    lat: 43.4439675,
    layer: 'use',
    use: 'Visitors could turn the dial to zoom from the whole town into the downtown streets, then compare them with historical maps from the Oakville Room.',
    helps: 'Residents, students, and newcomers exploring Oakville’s history.',
  },
  {
    id: 'oakville_museum_erchless',
    name: 'Oakville Museum at Erchless Estate',
    address: '8 Navy Street, Oakville',
    lng: -79.6667248,
    lat: 43.4419246,
    layer: 'use',
    use: 'Visitors could zoom into the museum grounds at the mouth of Sixteen Mile Creek and switch between local landmarks.',
    helps: 'School groups and families exploring local history.',
  },
]

const MAP_OPTIONS: Partial<MapOptions> = {
  interactive: false,
  attributionControl: { compact: true },
}

interface DialProps {
  sites?: readonly DialSite[]
  home?: typeof OAKVILLE_FALLBACK
  defaultSiteId?: string | null
  backTo?: string
  backLabel?: string
}

export default function DialPage({
  sites = SAMPLE_SITES,
  home = OAKVILLE_FALLBACK,
  defaultSiteId,
  backTo = '/',
  backLabel = 'Back to ReCircuit',
}: DialProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const camera = useRef({ zoom: home.zoom, center: home.center })
  const [siteId, setSiteId] = useState<string | null>(null)
  const [notch, setNotch] = useState(0)
  const [progress, setProgress] = useState(0)
  const [railOpen, setRailOpen] = useState(() => window.matchMedia('(min-width: 1000px)').matches)
  const idle = useRef<number | undefined>(undefined)

  const maxNotch = notchCount(home.zoom, DIAL_MAX_ZOOM)
  const site = sites.find((candidate) => candidate.id === (siteId ?? defaultSiteId)) ?? sites[0]
  const siteIndex = sites.indexOf(site)
  const { lng, lat } = site

  const setMap = useCallback((instance: MapLibreMap | null) => {
    map.current = instance
    instance?.jumpTo(camera.current)
  }, [])

  const resetIdle = useCallback(() => {
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(() => setNotch(0), 60_000)
  }, [])

  const bump = useCallback((amount: number) => {
    setNotch((previous) => clamp(previous + amount, 0, maxNotch))
    resetIdle()
  }, [maxNotch, resetIdle])

  const selectSite = useCallback((id: string) => {
    setSiteId(id)
    resetIdle()
  }, [resetIdle])

  const nextSite = useCallback(() => {
    if (sites.length > 1) selectSite(sites[(siteIndex + 1) % sites.length].id)
  }, [selectSite, siteIndex, sites])

  useEffect(() => () => window.clearTimeout(idle.current), [])

  useEffect(() => {
    const surface = viewport.current
    if (!surface) return
    const normalizeWheel = createWheelNormaliser()
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const amount = normalizeWheel(event)
      if (amount) bump(amount)
    }
    const onPress = (event: MouseEvent) => {
      if (event.button !== 1) return
      event.preventDefault()
      nextSite()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if ((event.target as HTMLElement | null)?.closest('button, a, input, textarea, select, [contenteditable]')) return
      const amount = ['ArrowUp', '+', '='].includes(event.key) ? 1 : ['ArrowDown', '-'].includes(event.key) ? -1 : 0
      if (amount) {
        event.preventDefault()
        bump(amount)
      } else if (event.key === ' ' || event.key.toLowerCase() === 'n') {
        event.preventDefault()
        nextSite()
      }
    }
    surface.addEventListener('wheel', onWheel, { passive: false })
    surface.addEventListener('mousedown', onPress)
    window.addEventListener('keydown', onKey)
    return () => {
      surface.removeEventListener('wheel', onWheel)
      surface.removeEventListener('mousedown', onPress)
      window.removeEventListener('keydown', onKey)
    }
  }, [bump, nextSite])

  useEffect(() => {
    const start = camera.current
    const targetZoom = zoomForNotch(notch, home.zoom, DIAL_MAX_ZOOM)
    const startTime = performance.now()
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280
    const span = DIAL_MAX_ZOOM - home.zoom
    const startOnPath = pathCenter(home.center, [lng, lat], dialProgress(start.zoom, home.zoom, DIAL_MAX_ZOOM), span)
    let frame: number

    const move = (time: number) => {
      const t = duration ? Math.min(1, (time - startTime) / duration) : 1
      const easing = 1 - (1 - t) ** 3
      const zoom = start.zoom + (targetZoom - start.zoom) * easing
      const position = dialProgress(zoom, home.zoom, DIAL_MAX_ZOOM)
      const onPath = pathCenter(home.center, [lng, lat], position, span)
      const center: [number, number] = [
        onPath[0] + (start.center[0] - startOnPath[0]) * (1 - easing),
        onPath[1] + (start.center[1] - startOnPath[1]) * (1 - easing),
      ]
      camera.current = { zoom, center }
      map.current?.jumpTo(camera.current)
      setProgress(Math.round(position * 100))
      if (t < 1) frame = requestAnimationFrame(move)
    }

    frame = requestAnimationFrame(move)
    return () => cancelAnimationFrame(frame)
  }, [notch, home.center, home.zoom, lng, lat])

  useEffect(() => {
    const surface = viewport.current
    if (!surface) return
    const observer = new ResizeObserver(() => map.current?.resize())
    observer.observe(surface)
    return () => observer.disconnect()
  }, [])

  return (
    <main className={styles.page}>
      <header className={styles.bar}>
        <Link to={backTo} className={styles.back}><span aria-hidden="true">←</span> {backLabel}</Link>
        <div className={styles.title}>
          <span className={styles.pulse} aria-hidden="true" />
          <h1>Oakville map dial</h1>
        </div>
        <button
          type="button"
          className={styles.detailsToggle}
          aria-expanded={railOpen}
          aria-controls="dial-details"
          onClick={() => setRailOpen((open) => !open)}
        >
          {railOpen ? 'Hide details' : 'Build details'}
        </button>
      </header>

      <div className={styles.layout}>
        <div className={styles.stage}>
          <div className={styles.map} ref={viewport}>
            <OakvilleMap
              center={home.center}
              zoom={home.zoom}
              venues={sites}
              selectedId={site.id}
              onSelect={selectSite}
              onMapReady={setMap}
              options={MAP_OPTIONS}
              tone="bench"
              label="Oakville dial map"
              offlineHint="Use the mouse wheel or zoom buttons to try the dial. Choose Next site to see another example."
            />
          </div>

          <section className={styles.siteCard} aria-label="Selected site" aria-live="polite">
            <p className={styles.eyebrow}>Potential use <span>{siteIndex + 1} / {sites.length}</span></p>
            <h2>{site.name}</h2>
            <p className={styles.address}>{site.address}</p>
            <p className={styles.siteStory}>{site.use}</p>
            <p className={styles.siteStory}><strong>Who it could help</strong> {site.helps}</p>
            {sites.length > 1 && (
              <Button size="sm" onClick={nextSite} className={styles.next}>
                Next site <span aria-hidden="true">→</span>
              </Button>
            )}
          </section>

          <section className={styles.hud} aria-label="Dial controls">
            <DialGauge progress={progress} />
            <div className={styles.hudCopy}>
              <h2>Turn to explore</h2>
              <p>Turn the mouse wheel over the map or use + and −.</p>
            </div>
            <div className={styles.zoomControls}>
              <button type="button" aria-label="Zoom out" disabled={notch === 0} onClick={() => bump(-1)}>−</button>
              <button type="button" aria-label="Zoom in" disabled={notch >= maxNotch} onClick={() => bump(1)}>+</button>
            </div>
          </section>
        </div>

        <aside className={styles.rail} id="dial-details" hidden={!railOpen} aria-label="Map dial build details">
          {railOpen && <BuildDetails />}
        </aside>
      </div>
    </main>
  )
}

function DialGauge({ progress }: { progress: number }) {
  const arcLength = 2 * Math.PI * 28 * 0.75
  return (
    <svg className={styles.gauge} width="72" height="72" viewBox="0 0 72 72" role="img" aria-label={`${progress}% zoom`}>
      <circle cx="36" cy="36" r="28" className={styles.track} strokeDasharray={`${arcLength} 999`} transform="rotate(135 36 36)" />
      {progress > 0 && (
        <circle cx="36" cy="36" r="28" className={styles.fill} strokeDasharray={`${arcLength * progress / 100} 999`} transform="rotate(135 36 36)" />
      )}
      <text x="36" y="40" textAnchor="middle" className={styles.gaugeText}>{progress}%</text>
    </svg>
  )
}

function BuildDetails() {
  const scan = useSession((s) => s.scan)
  const inventory = useSession((s) => s.inventory)
  const scrollTest = useSession((s) => s.scrollTest)
  const params = useSession((s) => s.cradleParams)
  const derived = useSession((s) => s.cradleDerived)
  const measured = useSession((s) => s.measuredFields)
  const housing = useSession((s) => s.housing)
  const refreshInventory = useSession((s) => s.refreshInventory)

  useEffect(() => {
    refreshInventory().catch(() => { /* The saved journey still works when the API is offline. */ })
  }, [refreshInventory])

  const assembly = inventory.find((item) =>
    item.component_type === 'wired_mouse_assembly' && (!scan || item.source_scan_id === scan.scan_id),
  )
  const wheel = scan?.visible_components.find((component) => component.component_type === 'scroll_wheel' && component.box)
  const provenance = (key: Parameters<typeof measured.includes>[0]) => (measured.includes(key) ? 'measured' : 'approximate')

  return (
    <>
      <div className={styles.railHead}>
        <h2>From mouse to map dial</h2>
        <p>A snap-on housing turns an old wired mouse into a control for an Oakville map.</p>
      </div>

      <section className={styles.railSection}>
        <h3>Original scan</h3>
        {scan ? (
          <figure className={styles.thumb}>
            <div className={styles.image}>
              <img src={scan.image_url} alt={scan.item.label} />
              {wheel?.box && (
                <span
                  className={styles.box}
                  aria-hidden="true"
                  style={{
                    left: `${wheel.box.x * 100}%`,
                    top: `${wheel.box.y * 100}%`,
                    width: `${wheel.box.w * 100}%`,
                    height: `${wheel.box.h * 100}%`,
                  }}
                />
              )}
            </div>
            <figcaption>
              {scan.source === 'sample' ? 'Sample scan · ' : ''}
              {scan.item.label}
              {wheel ? ' · Scroll wheel marked' : ''}
            </figcaption>
          </figure>
        ) : <Link to="/">Scan your mouse <span aria-hidden="true">→</span></Link>}
      </section>

      <section className={styles.railSection}>
        <h3>Reused assembly</h3>
        <p className={styles.muted}>The design keeps the original circuit board, scroll wheel and USB cable together.</p>
        {assembly ? (
          <>
            <p><strong>{assembly.label}</strong></p>
            {assembly.tests.length > 0 && (
              <ul className={styles.testList}>
                {assembly.tests.map((test) => <li key={test.test_id}>{test.detail}</li>)}
              </ul>
            )}
          </>
        ) : scrollTest?.passed ? (
          <Badge tone="ok">Scroll test passed · {scrollTest.targetsHit}/{scrollTest.targetsTotal}</Badge>
        ) : <Link to="/test">Run the scroll test <span aria-hidden="true">→</span></Link>}
      </section>

      <section className={styles.railSection}>
        <h3>Housing fit</h3>
        {params ? (
          <dl className={styles.dims}>
            <div>
              <dt>Mouse width <ProvenanceBadge kind={provenance('mouse_width')} /></dt>
              <dd>{params.mouse_width.toFixed(1)} mm</dd>
            </div>
            <div>
              <dt>Cradle inner width</dt>
              <dd>{params.cradle_width.toFixed(1)} mm</dd>
            </div>
            <div>
              <dt>Front height <ProvenanceBadge kind={provenance('front_height')} /></dt>
              <dd>{params.front_height.toFixed(1)} mm</dd>
            </div>
            {derived && (
              <div>
                <dt>Wheel window</dt>
                <dd>{derived.window_length.toFixed(1)} × {derived.window_width.toFixed(1)} mm</dd>
              </div>
            )}
            <div>
              <dt>Cable exit<br /><span className={styles.muted}>Offset × width</span></dt>
              <dd>{params.cable_exit_offset.toFixed(1)} × {params.cable_exit_width.toFixed(1)} mm</dd>
            </div>
          </dl>
        ) : <Link to="/workbench">Make the cradle <span aria-hidden="true">→</span></Link>}
        {housing && <p className={styles.muted}>Housing: {housing === 'printed' ? '3D printed' : 'cardboard'}</p>}
      </section>
    </>
  )
}
