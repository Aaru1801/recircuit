import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import type { MapLibreMap } from 'maplibre-gl'
import type { CityData, Layer, ReverseResult, Venue } from '../../api/types'
import { Button, Callout, Spinner, Tabs } from '../../components/ui'
import { useSession } from '../../state/store'
import { LAYER_ORDER, isLayer, useCityData } from './cityData'
import ExplorePanel from './ExplorePanel'
import NeedPanel from './NeedPanel'
import OakvilleMap from './map/OakvilleMap'
import { flyToVenue } from './map/mapConfig'
import styles from './CityPage.module.css'

const CITY_MAP_OPTIONS = { cooperativeGestures: true }

type PanelTab = 'explore' | 'need'

const TAB_OPTIONS: Array<{ value: PanelTab; label: string }> = [
  { value: 'explore', label: 'Explore places' },
  { value: 'need', label: 'Community needs' },
]

export default function CityPage() {
  const { state, retry } = useCityData()

  return (
    <main className="rc-page">
      <header className={styles.header}>
        <div>
          <p className={styles.kicker}>City Sustainability</p>
          <h1>Explore Oakville</h1>
          <p className={styles.lede}>
            See where a dial made from an old mouse could serve visitors, where to build it, and where to drop off leftover electronics.
          </p>
        </div>
        <Link to="/demo" className="rc-btn rc-btn--secondary">
          <span aria-hidden="true">↗</span> Open dial demo
        </Link>
      </header>
      {state.status === 'loading' && (
        <p className={styles.loadingRow}>
          <Spinner label="Loading Oakville places" /> Loading places in Oakville…
        </p>
      )}
      {state.status === 'error' && (
        <Callout tone="danger" title="We couldn't load the Oakville places">
          <p>Check that the ReCircuit server is running, then try again.</p>
          <p className={styles.detail}>Details: {state.detail}</p>
          <div className={styles.calloutActions}>
            <Button size="sm" onClick={retry}>
              Try again
            </Button>
          </div>
        </Callout>
      )}
      {state.status === 'ready' && <CityExplorer city={state.city} />}
    </main>
  )
}

function CityExplorer({ city }: { city: CityData }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const demoVenueId = useSession((s) => s.selectedVenueId)
  const selectVenue = useSession((s) => s.selectVenue)
  const mapRef = useRef<MapLibreMap | null>(null)
  const panelRef = useRef<HTMLElement | null>(null)

  const venuesById = useMemo(() => new Map(city.venues.map((venue) => [venue.id, venue])), [city.venues])
  const [tab, setTab] = useState<PanelTab>('explore')
  // ?layer=use|build|leftovers narrows the map to that layer (e.g. the scan page's "route the leftovers" link).
  const [visible, setVisible] = useState<ReadonlySet<Layer>>(() => {
    const layer = searchParams.get('layer')
    return new Set<Layer>(isLayer(layer) ? [layer] : LAYER_ORDER)
  })
  const [activeId, setActiveId] = useState<string | null>(() => {
    const chosen = demoVenueId ? venuesById.get(demoVenueId) : undefined
    return chosen && visible.has(chosen.layer) ? chosen.id : null
  })
  // Where the venue card's back button returns: the list, or the need the venue came from.
  const [cardFrom, setCardFrom] = useState<PanelTab>('explore')
  const [needResult, setNeedResult] = useState<ReverseResult | null>(null)

  const active = activeId ? (venuesById.get(activeId) ?? null) : null

  const highlightIds = useMemo(() => {
    if (!needResult || (tab !== 'need' && cardFrom !== 'need')) return null
    return new Set([...needResult.use_venue_ids, ...needResult.build_venue_ids, ...needResult.leftovers_venue_ids])
  }, [needResult, tab, cardFrom])

  const onMapReady = useCallback((map: MapLibreMap | null) => {
    mapRef.current = map
  }, [])

  const showVenue = useCallback(
    (venue: Venue, from: PanelTab) => {
      setActiveId(venue.id)
      panelRef.current?.scrollTo({ top: 0 })
      setCardFrom(from)
      setTab('explore')
      setVisible((prev) => (prev.has(venue.layer) ? prev : new Set([...prev, venue.layer])))
      flyToVenue(mapRef.current, venue)
    },
    [],
  )

  // A marker click while a need is open keeps the way back to that need.
  const onMarkerSelect = useCallback((id: string) => {
    const venue = venuesById.get(id)
    if (venue) showVenue(venue, activeId ? cardFrom : tab)
  }, [activeId, cardFrom, showVenue, tab, venuesById])

  const closeCard = () => {
    setActiveId(null)
    if (cardFrom === 'need') setTab('need')
    setCardFrom('explore')
  }

  const toggleLayer = (layer: Layer, on: boolean) => {
    setVisible((prev) => {
      const next = new Set(prev)
      if (on) next.add(layer)
      else next.delete(layer)
      return next
    })
    if (!on && active?.layer === layer) setActiveId(null)
  }

  const switchTab = (next: PanelTab) => {
    setTab(next)
    setActiveId(null)
    setCardFrom('explore')
  }

  const useForDemo = (venue: Venue) => {
    selectVenue(venue.id)
    navigate('/demo')
  }

  return (
    <>
      <div className={styles.layout}>
        <div className={styles.mapPane}>
          <OakvilleMap
            center={city.center}
            zoom={city.zoom}
            venues={city.venues}
            visibleLayers={visible}
            selectedId={activeId}
            highlightIds={highlightIds}
            onSelect={onMarkerSelect}
            onMapReady={onMapReady}
            zoomButtons
            options={CITY_MAP_OPTIONS}
            label={`Map of places in ${city.name}`}
            offlineHint="You can still browse every place in the list."
          />
          <div className={styles.mapLabel}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M20 10c0 5.4-8 10-8 10S4 15.4 4 10a8 8 0 1 1 16 0Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            <span><strong>{city.name}</strong><small>{city.region}</small></span>
          </div>
        </div>

        <aside ref={panelRef} className={styles.panel} aria-label="Places and community needs">
          <div className={styles.panelTabs}>
            <Tabs value={tab} onChange={switchTab} options={TAB_OPTIONS} label="How to explore" />
          </div>
          <div role="tabpanel" aria-label="Explore the map" hidden={tab !== 'explore'}>
            <ExplorePanel
              venues={city.venues}
              visible={visible}
              onToggleLayer={toggleLayer}
              active={active}
              activeCloseLabel={cardFrom === 'need' ? 'Back to the need' : 'Back to all places'}
              onFocus={(venue) => showVenue(venue, 'explore')}
              onClose={closeCard}
              demoVenueId={demoVenueId}
              onUseForDemo={useForDemo}
            />
          </div>
          {/* Stays mounted while hidden so the chosen need survives a trip to a venue card. */}
          <div role="tabpanel" aria-label="Start from a need" hidden={tab !== 'need'}>
            <NeedPanel
              needs={city.needs}
              venuesById={venuesById}
              onFocusVenue={(venue) => showVenue(venue, 'need')}
              onResult={setNeedResult}
            />
          </div>
        </aside>
      </div>

      <footer className={styles.footer}>
        <p>{city.disclaimer}</p>
        <p>
          Data checked <span className="rc-mono">{city.data_checked}</span>
        </p>
      </footer>
    </>
  )
}
