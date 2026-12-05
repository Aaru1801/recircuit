import { memo, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MapLibreMap, Marker, NavigationControl } from 'maplibre-gl'
import type { MapOptions } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import '../../../lib/maplibre-setup'
import type { Layer, Venue } from '../../../api/types'
import { Button, Callout, Spinner } from '../../../components/ui'
import { LAYER_INFO } from '../cityData'
import { MAP_STYLE_URL } from './mapConfig'
import styles from './OakvilleMap.module.css'

type MapVenue = Pick<Venue, 'id' | 'name' | 'lng' | 'lat' | 'layer'>

type MapStatus = 'loading' | 'ready' | 'offline' | 'unsupported'
type ExtraOptions = Partial<Omit<MapOptions, 'container' | 'style' | 'center' | 'zoom'>>

/** How long the basemap style may take before we tell the user the map is unreachable. */
const STYLE_TIMEOUT_MS = 15000

export interface OakvilleMapProps {
  /** Initial camera. Later moves go through the map instance from `onMapReady`. */
  center: [number, number]
  zoom: number
  venues: readonly MapVenue[]
  /** Layers whose markers are shown (all when omitted). */
  visibleLayers?: ReadonlySet<Layer>
  selectedId?: string | null
  /** When set, these venues are emphasised and every other marker is dimmed. */
  highlightIds?: ReadonlySet<string> | null
  onSelect?: (venueId: string) => void
  /** Receives the map once it exists, and null when it is removed. */
  onMapReady?: (map: MapLibreMap | null) => void
  /** Extra maplibre options, read once when the map is created. */
  options?: ExtraOptions
  zoomButtons?: boolean
  tone?: 'paper' | 'bench'
  /** Accessible name for the map canvas. */
  label: string
  /** Second line of the notice shown when the basemap can't load. */
  offlineHint: ReactNode
}

interface MarkerEntry {
  marker: Marker
  el: HTMLButtonElement
  venue: MapVenue
}

function OakvilleMap({
  center,
  zoom,
  venues,
  visibleLayers,
  selectedId = null,
  highlightIds = null,
  onSelect,
  onMapReady,
  options,
  zoomButtons = false,
  tone = 'paper',
  label,
  offlineHint,
}: OakvilleMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  // Effects run in order, so the marker effects below always see the map made by the first one.
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<MarkerEntry[]>([])
  // The map is created once per attempt, so it reads its creation-time props from a ref.
  const initialRef = useRef({ center, zoom, options, zoomButtons, label })
  const onSelectRef = useRef(onSelect)
  const onMapReadyRef = useRef(onMapReady)
  const [status, setStatus] = useState<MapStatus>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    onSelectRef.current = onSelect
    onMapReadyRef.current = onMapReady
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const init = initialRef.current
    let instance: MapLibreMap
    try {
      instance = new MapLibreMap({
        container,
        style: MAP_STYLE_URL,
        center: init.center,
        zoom: init.zoom,
        locale: { 'Map.Title': init.label },
        ...init.options,
      })
    } catch {
      // No WebGL. Reported like the map's other (async) failures; the rest of the page keeps working.
      let cancelled = false
      queueMicrotask(() => {
        if (!cancelled) setStatus('unsupported')
      })
      return () => {
        cancelled = true
      }
    }

    let loaded = false
    instance.on('load', () => {
      loaded = true
      setStatus('ready')
    })
    // Before the first load any error means the style never arrived; after it, only an offline browser counts.
    instance.on('error', () => {
      if (!loaded || !navigator.onLine) setStatus('offline')
    })
    const timer = window.setTimeout(() => {
      if (!loaded) setStatus('offline')
    }, STYLE_TIMEOUT_MS)
    const onOnline = () => {
      if (loaded) {
        setStatus('ready')
        instance.triggerRepaint()
      } else {
        setStatus('loading')
        setAttempt((n) => n + 1)
      }
    }
    const onOffline = () => setStatus('offline')
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    if (init.zoomButtons) instance.addControl(new NavigationControl({ showCompass: false }), 'top-right')

    mapRef.current = instance
    onMapReadyRef.current?.(instance)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      onMapReadyRef.current?.(null)
      mapRef.current = null
      instance.remove()
    }
  }, [attempt])

  // Markers are real <button>s so they are focusable and announced with the venue name.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const entries: MarkerEntry[] = venues.map((venue) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = styles.marker
      el.dataset.layer = venue.layer
      el.setAttribute('aria-label', `${venue.name}, ${LAYER_INFO[venue.layer].label}`)
      const pin = document.createElement('span')
      pin.className = styles.pin
      pin.setAttribute('aria-hidden', 'true')
      el.append(pin)
      el.addEventListener('click', (event) => {
        event.stopPropagation()
        onSelectRef.current?.(venue.id)
      })
      const marker = new Marker({ element: el }).setLngLat([venue.lng, venue.lat]).addTo(map)
      return { marker, el, venue }
    })
    markersRef.current = entries
    return () => {
      for (const entry of entries) entry.marker.remove()
      markersRef.current = []
    }
  }, [attempt, venues])

  useEffect(() => {
    for (const { el, venue } of markersRef.current) {
      paintMarker(el, {
        hidden: visibleLayers ? !visibleLayers.has(venue.layer) : false,
        emphasis: highlightIds ? (highlightIds.has(venue.id) ? 'on' : 'off') : 'none',
        selected: venue.id === selectedId,
      })
    }
  }, [attempt, venues, visibleLayers, selectedId, highlightIds])

  const retry = () => {
    setStatus('loading')
    setAttempt((n) => n + 1)
  }

  return (
    <div className={tone === 'bench' ? `${styles.root} ${styles.bench}` : styles.root}>
      <div ref={containerRef} className={styles.canvas} />
      {status === 'loading' && (
        <p className={styles.loading}>
          <Spinner label="Loading the map" /> Loading the map…
        </p>
      )}
      {(status === 'offline' || status === 'unsupported') && (
        <div className={styles.notice}>
          <Callout
            tone="warn"
            title={status === 'offline' ? 'The map needs an internet connection' : "Your browser can't draw the map"}
          >
            <p>{offlineHint}</p>
            {status === 'offline' && (
              <div className={styles.noticeActions}>
                <Button size="sm" onClick={retry}>
                  Try again
                </Button>
              </div>
            )}
          </Callout>
        </div>
      )}
    </div>
  )
}

/** Marker state lives in data attributes; the CSS module turns them into size, ring and dimming. */
function paintMarker(
  el: HTMLButtonElement,
  state: { hidden: boolean; emphasis: 'on' | 'off' | 'none'; selected: boolean },
): void {
  el.dataset.hidden = String(state.hidden)
  el.dataset.emphasis = state.emphasis
  el.setAttribute('aria-pressed', String(state.selected))
}

export default memo(OakvilleMap)
