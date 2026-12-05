// City data loading plus the layer and venue wording shared by the city map and the demo.
import { useCallback, useEffect, useState } from 'react'
import { ApiError, api } from '../../api/client'
import type { CityData, Layer, PotentialUse, Venue } from '../../api/types'

export const LAYER_ORDER: readonly Layer[] = ['use', 'build', 'leftovers']

/** One-line meanings follow the brief's map-layer table. */
export const LAYER_INFO: Record<Layer, { label: string; meaning: string }> = {
  use: {
    label: 'Potential uses',
    meaning: 'Places where visitors could use your finished dial, and what they would do with it.',
  },
  build: {
    label: 'Build & test',
    meaning: 'Makerspaces, repair cafés and workshops where you can check access to tools, printing or repair help.',
  },
  leftovers: {
    label: 'Drop-offs',
    meaning: "Local drop-offs for the electronics you don't reuse, with what each one accepts.",
  },
}

const CATEGORY_LABEL: Record<string, string> = {
  library: 'Library',
  museum: 'Museum',
  community_centre: 'Community centre',
  school: 'School',
  makerspace: 'Makerspace',
  repair_cafe: 'Repair café',
  college: 'College',
  ewaste_depot: 'E-waste depot',
  retail_takeback: 'Store take-back',
  battery_dropoff: 'Battery drop-off',
  hhw_depot: 'Household hazardous waste depot',
}

export function categoryLabel(category: string): string {
  const known = CATEGORY_LABEL[category]
  if (known) return known
  const words = category.replace(/_/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : 'Place'
}

export function isLayer(value: string | null): value is Layer {
  return value === 'use' || value === 'build' || value === 'leftovers'
}

/** The potential use to feature for a venue: the map dial when listed, else the first one. */
export function featuredUse(venue: Venue): PotentialUse | null {
  return venue.potential_uses.find((u) => u.project_id === 'map_dial') ?? venue.potential_uses[0] ?? null
}

/** Use venues the demo can zoom into: those with at least one potential use. */
export function demoSites(venues: Venue[]): Venue[] {
  return venues.filter((v) => v.layer === 'use' && v.potential_uses.length > 0)
}

/** Demo target: the chosen use venue, else the first site that lists the map dial, else the first site. */
export function pickDemoTarget(venues: Venue[], selectedId: string | null): Venue | null {
  const chosen = venues.find((v) => v.id === selectedId)
  if (chosen && chosen.layer === 'use') return chosen
  const sites = demoSites(venues)
  return sites.find((v) => v.potential_uses.some((u) => u.project_id === 'map_dial')) ?? sites[0] ?? null
}

export function errorDetail(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error && err.message) return err.message
  return 'Unknown error'
}

export type CityState =
  | { status: 'loading' }
  | { status: 'error'; detail: string }
  | { status: 'ready'; city: CityData }

export function useCityData(cityId = 'oakville'): { state: CityState; retry: () => void } {
  const [state, setState] = useState<CityState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    api.city(cityId).then(
      (city) => {
        if (live) setState({ status: 'ready', city })
      },
      (err: unknown) => {
        if (live) setState({ status: 'error', detail: errorDetail(err) })
      },
    )
    return () => {
      live = false
    }
  }, [cityId, attempt])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  return { state, retry }
}
