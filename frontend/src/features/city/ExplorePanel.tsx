import { useId, useMemo } from 'react'
import type { Layer, Venue } from '../../api/types'
import { Badge, EmptyState } from '../../components/ui'
import { LAYER_INFO, LAYER_ORDER, categoryLabel } from './cityData'
import VenueCard from './VenueCard'
import styles from './CityPage.module.css'

export interface ExplorePanelProps {
  venues: Venue[]
  visible: ReadonlySet<Layer>
  onToggleLayer: (layer: Layer, on: boolean) => void
  active: Venue | null
  activeCloseLabel: string
  onFocus: (venue: Venue) => void
  onClose: () => void
  demoVenueId: string | null
  onUseForDemo: (venue: Venue) => void
}

export default function ExplorePanel({
  venues,
  visible,
  onToggleLayer,
  active,
  activeCloseLabel,
  onFocus,
  onClose,
  demoVenueId,
  onUseForDemo,
}: ExplorePanelProps) {
  const layersId = useId()
  const placesId = useId()
  const byLayer = useMemo(() => {
    const groups: Record<Layer, Venue[]> = { use: [], build: [], leftovers: [] }
    for (const venue of venues) groups[venue.layer].push(venue)
    return groups
  }, [venues])
  const shownLayers = LAYER_ORDER.filter((layer) => visible.has(layer))
  const placeCount = shownLayers.reduce((count, layer) => count + byLayer[layer].length, 0)

  return (
    <div className={styles.panelStack}>
      <section className={styles.section} aria-labelledby={layersId}>
        <h2 id={layersId} className={styles.sectionTitle}>
          Map layers
        </h2>
        <ul className={styles.layerList}>
          {LAYER_ORDER.map((layer) => (
            <li key={layer}>
              <button
                type="button"
                className={styles.layerButton}
                aria-pressed={visible.has(layer)}
                title={LAYER_INFO[layer].meaning}
                onClick={() => onToggleLayer(layer, !visible.has(layer))}
              >
                <span className={styles.swatch} data-layer={layer} aria-hidden="true" />
                <span>{LAYER_INFO[layer].label}</span>
                <span className={styles.count} aria-hidden="true">{byLayer[layer].length}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {active ? (
        <VenueCard
          venue={active}
          isDemoSite={active.id === demoVenueId}
          closeLabel={activeCloseLabel}
          onClose={onClose}
          onUseForDemo={onUseForDemo}
        />
      ) : (
        <section className={styles.section} aria-labelledby={placesId}>
          <h2 id={placesId} className={styles.sectionTitle}>
            Places <span className={styles.listCount}>{placeCount}</span>
          </h2>
          {shownLayers.length === 0 ? (
            <EmptyState title="No layers are on">
              <p>Turn on a map layer above to see places.</p>
            </EmptyState>
          ) : (
            shownLayers.map((layer) => (
              <div key={layer} className={styles.group}>
                <h3 className={styles.groupTitle}>
                  <span className={styles.swatch} data-layer={layer} aria-hidden="true" />
                  {LAYER_INFO[layer].label}
                </h3>
                {byLayer[layer].length === 0 ? (
                  <p className={styles.muted}>No places in this layer yet.</p>
                ) : (
                  <ul className={styles.venueList}>
                    {byLayer[layer].map((venue) => (
                      <li key={venue.id}>
                        <button type="button" className={styles.venueItem} onClick={() => onFocus(venue)}>
                          <span className={styles.venueIcon} data-layer={layer} aria-hidden="true">
                            <span className={styles.swatch} data-layer={layer} />
                          </span>
                          <span className={styles.venueText}>
                            <span className={styles.venueName}>{venue.name}</span>
                            <span className={styles.venueMeta}>
                              {categoryLabel(venue.category)} · {venue.address}
                            </span>
                          </span>
                          {venue.id === demoVenueId && <Badge tone="signal">Demo site</Badge>}
                          <span className={styles.chevron} aria-hidden="true">›</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </section>
      )}
    </div>
  )
}
