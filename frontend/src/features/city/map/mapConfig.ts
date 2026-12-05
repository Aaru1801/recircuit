import type { MapLibreMap } from 'maplibre-gl'
import type { Venue } from '../../../api/types'

/** Free vector basemap, no key needed. Its sources carry the OpenStreetMap attribution. */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'

/** Only used when the city data can't be loaded, so the demo map still opens on Oakville. */
export const OAKVILLE_FALLBACK: { center: [number, number]; zoom: number } = {
  center: [-79.6877, 43.4675],
  zoom: 11.3,
}

/** Glides to a venue without zooming the user back out. */
export function flyToVenue(map: MapLibreMap | null, venue: Venue, minZoom = 14): void {
  if (!map) return
  map.flyTo({ center: [venue.lng, venue.lat], zoom: Math.max(map.getZoom(), minZoom), speed: 1.4 })
}
