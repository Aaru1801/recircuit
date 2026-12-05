import { useMemo } from 'react'
import { useSession } from '../../state/store'
import { demoSites, featuredUse, pickDemoTarget, useCityData } from '../city/cityData'
import DialPage from '../dial/DialPage'
import type { DialSite } from '../dial/DialPage'

export default function DemoPage() {
  const { state } = useCityData()
  const selectedId = useSession((s) => s.selectedVenueId)
  const city = state.status === 'ready' ? state.city : null
  const sites = useMemo(() => city ? demoSites(city.venues).flatMap<DialSite>((venue) => {
    const use = featuredUse(venue)
    if (!use) return []
    return [{
      id: venue.id,
      name: venue.name,
      address: venue.address,
      lng: venue.lng,
      lat: venue.lat,
      layer: 'use',
      use: use.what_visitors_do,
      helps: use.who_it_helps,
    }]
  }) : [], [city])
  const defaultSiteId = city ? pickDemoTarget(city.venues, selectedId)?.id : selectedId

  return (
    <DialPage
      sites={sites.length ? sites : undefined}
      home={city ?? undefined}
      defaultSiteId={defaultSiteId}
      backTo="/city"
      backLabel="Back to City"
    />
  )
}
