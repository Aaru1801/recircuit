// One session store for the whole journey (scan -> test -> build -> workbench -> city -> demo).
// Persisted to localStorage so a presenter can reload any page without losing progress.
// Feature-local UI state belongs inside the feature, not here.
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { api } from '../api/client'
import type {
  ButtonTestResult,
  Constraints,
  CradleDerived,
  CradleNumericKey,
  CradleParams,
  InventoryItem,
  ScanResult,
  ScrollTestResult,
} from '../api/types'

export type Housing = 'printed' | 'cardboard'

interface SessionState {
  scan: ScanResult | null
  scrollTest: ScrollTestResult | null
  buttonTest: ButtonTestResult | null
  inventory: InventoryItem[]
  constraints: Constraints
  selectedProjectId: string | null
  /** null until the workbench loads the backend defaults. */
  cradleParams: CradleParams | null
  /** Fields the user has typed a measurement into (everything else is approximate donor geometry). */
  measuredFields: CradleNumericKey[]
  cradleDerived: CradleDerived | null
  fitSampleChecked: boolean
  housing: Housing | null
  /** Target "use" venue for the final demo. */
  selectedVenueId: string | null

  setScan: (scan: ScanResult | null) => void
  setScrollTest: (result: ScrollTestResult | null) => void
  setButtonTest: (result: ButtonTestResult | null) => void
  refreshInventory: () => Promise<InventoryItem[]>
  setConstraints: (patch: Partial<Constraints>) => void
  selectProject: (projectId: string | null) => void
  /** Replace params; pass `measuredKey` when the user typed a measured value. */
  setCradleParams: (params: CradleParams, measuredKey?: CradleNumericKey) => void
  setCradleDerived: (derived: CradleDerived | null) => void
  setFitSampleChecked: (checked: boolean) => void
  setHousing: (housing: Housing | null) => void
  selectVenue: (venueId: string | null) => void
  /** Clears the journey (not the backend inventory). */
  resetJourney: () => void
}

const initialJourney = {
  scan: null,
  scrollTest: null,
  buttonTest: null,
  constraints: { no_soldering: false, no_3d_printer: false, only_owned_parts: false },
  selectedProjectId: null,
  cradleParams: null,
  measuredFields: [] as CradleNumericKey[],
  cradleDerived: null,
  fitSampleChecked: false,
  housing: null,
  selectedVenueId: null,
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      ...initialJourney,
      inventory: [],

      setScan: (scan) => set({ scan }),
      setScrollTest: (scrollTest) => set({ scrollTest }),
      setButtonTest: (buttonTest) => set({ buttonTest }),
      refreshInventory: async () => {
        const inventory = await api.listInventory()
        set({ inventory })
        return inventory
      },
      setConstraints: (patch) => set((s) => ({ constraints: { ...s.constraints, ...patch } })),
      selectProject: (selectedProjectId) => set({ selectedProjectId }),
      setCradleParams: (cradleParams, measuredKey) =>
        set((s) => ({
          cradleParams,
          measuredFields:
            measuredKey && !s.measuredFields.includes(measuredKey)
              ? [...s.measuredFields, measuredKey]
              : s.measuredFields,
        })),
      setCradleDerived: (cradleDerived) => set({ cradleDerived }),
      setFitSampleChecked: (fitSampleChecked) => set({ fitSampleChecked }),
      setHousing: (housing) => set({ housing }),
      selectVenue: (selectedVenueId) => set({ selectedVenueId }),
      resetJourney: () => set({ ...initialJourney }),
    }),
    {
      name: 'recircuit-session-v1',
      storage: createJSONStorage(() => localStorage),
      partialize: ({ inventory: _inventory, ...rest }) => rest,
    },
  ),
)
