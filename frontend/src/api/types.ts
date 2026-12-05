// Hand-written mirror of backend/app/models.py. Change both together.

export type Confidence = 'high' | 'medium' | 'low'

// ------------------------------------------------------------------ scan

/** Normalised 0..1 box in image space, origin top-left. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface ItemIdentification {
  category: string
  label: string
  specific_model: string | null
  confidence: Confidence
  evidence: string
  usb_powered_intact: boolean
}

export interface VisibleComponent {
  id: string
  component_type: string
  label: string
  box: Box | null
  confidence: Confidence
  what_it_does: string
  why_useful: string
  how_to_check: string
  test_id: string | null
}

export interface LikelyComponent {
  component_type: string
  label: string
  why_likely: string
  how_to_confirm: string
  confidence: Confidence
}

export interface FollowUp {
  kind: 'photo' | 'test'
  prompt: string
  reason: string
  test_id: string | null
}

export interface Hazard {
  kind: string
  note: string
}

export type ScanSource = 'gemini' | 'sample' | 'manual' | 'unavailable'

export interface ScanResult {
  scan_id: string
  source: ScanSource
  model: string | null
  image_url: string
  image_width: number
  image_height: number
  created_at: string
  item: ItemIdentification
  visible_components: VisibleComponent[]
  likely_inside: LikelyComponent[]
  follow_ups: FollowUp[]
  hazards: Hazard[]
  pathway: 'build' | 'collect'
  pathway_note: string
  warnings: string[]
}

// ------------------------------------------------------------- inventory

export type InventoryStatus = 'untested' | 'working' | 'faulty' | 'partial'

export interface TestRecord {
  test_id: string
  label: string
  passed: boolean
  detail: string
  at: string
}

export interface InventoryItemIn {
  kind: 'component' | 'assembly' | 'device'
  component_type: string
  label: string
  source_scan_id?: string | null
  source_item_label?: string | null
  status?: InventoryStatus
  tests?: TestRecord[]
  notes?: string | null
}

export interface InventoryItem extends Required<Omit<InventoryItemIn, 'notes'>> {
  notes: string | null
  id: string
  created_at: string
  updated_at: string
}

export interface InventoryPatch {
  label?: string
  status?: InventoryStatus
  tests?: TestRecord[]
  notes?: string | null
}

// ------------------------------------------------------- recommendations

export interface Constraints {
  no_soldering: boolean
  no_3d_printer: boolean
  only_owned_parts: boolean
}

export interface PartUse {
  component_type: string
  label: string
  inventory_item_id: string | null
  status: 'working' | 'untested' | 'faulty' | 'missing'
  note: string
}

export interface NeededPart {
  name: string
  how: 'buy' | 'borrow' | 'fabricate' | 'household'
  cost_cad_low: number
  cost_cad_high: number
  note: string
  optional: boolean
}

export interface LocalUse {
  venue_id: string
  venue_name: string
  use: string
}

export interface ScoreBreakdown {
  reuse: number
  missing_parts: number
  local_fit: number
}

export interface CostRange {
  low: number
  high: number
}

export interface ProjectRecommendation {
  project_id: string
  title: string
  tagline: string
  what_it_does: string
  who_uses_it: string
  score: number
  score_breakdown: ScoreBreakdown
  uses_parts: PartUse[]
  still_needed: NeededPart[]
  fabrication: '3d_print' | 'cardboard' | 'none'
  fabricated_part_id: string | null
  tools: string[]
  build_time_minutes: number
  difficulty: 'easy' | 'moderate' | 'hard'
  requires_soldering: boolean
  proof_test: string
  preserves_assembly: string | null
  local_uses: LocalUse[]
  total_cost_cad: CostRange
  upgrade_path: string | null
  has_guide: boolean
}

export interface ExcludedProject {
  project_id: string
  title: string
  reason: string
}

export interface RecommendationResponse {
  projects: ProjectRecommendation[]
  excluded: ExcludedProject[]
  inventory_count: number
}

// --------------------------------------------------------------- geometry

/** All mm. Frame: right-handed, Z up (z=0 table), Y from the mouse's front edge (cable end, y=0)
 *  to its rear, +X to your right when looking at the FRONT of the mouse. */
export interface CradleParams {
  mouse_length: number
  mouse_width: number
  mouse_height: number
  front_height: number
  wheel_offset: number
  wheel_slot_length: number
  wheel_slot_width: number
  cable_diameter: number
  cable_exit_height: number
  cradle_width: number
  wheel_clearance: number
  cable_exit_offset: number
  cable_exit_width: number
  wall: number
  deck: number
  top_gap: number
  end_clearance: number
  snap_depth: number
  snap_height: number
  mount_tabs: boolean
}

export type CradleNumericKey = Exclude<keyof CradleParams, 'mount_tabs'>

export type PartVariant = 'full' | 'fit_sample'

export interface CradleDerived {
  outer_width: number
  outer_length: number
  outer_height: number
  inner_width: number
  inner_length: number
  front_inner_height: number
  rear_inner_height: number
  step_y: number
  window_length: number
  window_width: number
  window_center_y: number
  cable_notch_width: number
  cable_notch_height: number
  fit_sample_y0: number
  fit_sample_y1: number
  est_print_minutes: number
  filament_grams: number
  filament_cost_cad: number
}

export interface MeshResponse {
  variant: PartVariant
  positions: number[]
  indices: number[]
  triangle_count: number
  bbox_min: number[]
  bbox_max: number[]
  volume_mm3: number
  watertight: boolean
  derived: CradleDerived
  warnings: string[]
  params: CradleParams
}

export interface FieldGuide {
  key: CradleNumericKey
  label: string
  group: 'measured' | 'design' | 'advanced'
  unit: string
  min: number
  max: number
  step: number
  help: string
  how_to_measure: string | null
  view: 'top' | 'side' | 'front' | null
}

export interface CradleDefaults {
  params: CradleParams
  donor_label: string
  donor_note: string
  fields: FieldGuide[]
}

// ------------------------------------------------------------------- city

export type Layer = 'use' | 'build' | 'leftovers'

export interface Verification {
  status: 'verified' | 'unverified'
  source_url: string | null
  source_title: string | null
  checked: string | null
  note: string | null
}

export interface PotentialUse {
  project_id: string
  title: string
  what_visitors_do: string
  who_it_helps: string
  what_needs_to_happen: string[]
}

export interface Venue {
  id: string
  name: string
  address: string
  lng: number
  lat: number
  layer: Layer
  category: string
  summary: string
  potential_uses: PotentialUse[]
  services: string[]
  accepts: string[]
  not_accepted: string[]
  accepting_donations: boolean | null
  requesting_device: boolean | null
  verification: Verification
  website: string | null
}

export interface CommunityNeed {
  id: string
  title: string
  description: string
  requester: string
  is_sample: boolean
  project_ids: string[]
  venue_categories: string[]
}

export interface CityData {
  id: string
  name: string
  region: string
  center: [number, number]
  zoom: number
  venues: Venue[]
  needs: CommunityNeed[]
  data_checked: string
  disclaimer: string
}

export interface CollectItem {
  item_category: string
  label: string
  why: string
  provides: string[]
  priority: 'best' | 'good' | 'backup'
}

export interface ReverseProject {
  project_id: string
  title: string
  tagline: string
  requires_soldering: boolean
  difficulty: 'easy' | 'moderate' | 'hard'
}

export interface ReverseResult {
  need: CommunityNeed
  projects: ReverseProject[]
  collect: CollectItem[]
  build_venue_ids: string[]
  leftovers_venue_ids: string[]
  use_venue_ids: string[]
}

export interface NeedMatch {
  need: CommunityNeed
  score: number
}

// ---------------------------------------------------------------- catalog

export interface ComponentInfo {
  id: string
  label: string
  what_it_does: string
  why_useful: string
  how_to_check: string
  test_id: string | null
  hazard: string | null
  tags: string[]
}

export interface ItemInfo {
  id: string
  label: string
  aliases: string[]
  usb_powered: boolean
  assembly_id: string | null
  visible_components: string[]
  pathway: 'build' | 'collect'
  pathway_note: string
  tests: string[]
  provides: string[]
}

export interface CatalogSummary {
  components: ComponentInfo[]
  items: ItemInfo[]
}

export interface Health {
  ok: boolean
  gemini_configured: boolean
  gemini_model: string
  version: string
}

// ------------------------------------------------ client-side test results

export interface ScrollTestResult {
  passed: boolean
  targetsHit: number
  targetsTotal: number
  wheelEvents: number
  /** How the wheel events looked: discrete notches (a real mouse wheel) or a smooth stream (trackpad). */
  pattern: 'notched' | 'smooth' | 'mixed' | 'unknown'
  userConfirmedDevice: boolean
  at: string
}

export interface ButtonTestResult {
  left: boolean
  right: boolean
  middle: boolean
  at: string
}
