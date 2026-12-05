// Pure helpers for the Build page: labels, money, time, scores and "what changed" notes.
import type { Constraints, NeededPart, ProjectRecommendation } from '../../api/types'

export const CONSTRAINT_OPTIONS: ReadonlyArray<{ key: keyof Constraints; label: string; description: string }> = [
  {
    key: 'no_soldering',
    label: 'No soldering',
    description: 'Skip builds that need a soldering iron.',
  },
  {
    key: 'no_3d_printer',
    label: 'No 3D printer',
    description: "Use cardboard where a template is available.",
  },
  {
    key: 'only_owned_parts',
    label: 'Only use parts I own',
    description: 'Skip builds with a shopping list.',
  },
]

export const NEED_GROUPS: ReadonlyArray<{ how: NeededPart['how']; label: string }> = [
  { how: 'buy', label: 'Buy' },
  { how: 'borrow', label: 'Borrow' },
  { how: 'fabricate', label: 'Make' },
  { how: 'household', label: 'From home' },
]

export const FABRICATION_LABEL: Record<ProjectRecommendation['fabrication'], string> = {
  '3d_print': '3D print',
  cardboard: 'Cardboard template',
  none: 'None needed',
}

export const DIFFICULTY_LABEL: Record<ProjectRecommendation['difficulty'], string> = {
  easy: 'Easy',
  moderate: 'Moderate',
  hard: 'Hard',
}

function money(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

/** "CA$5–10", "CA$5", or "Free" when nothing costs money. */
export function formatCad(low: number, high: number): string {
  const lo = Math.max(0, Math.min(low, high))
  const hi = Math.max(0, low, high)
  if (hi === 0) return 'Free'
  if (lo === hi) return `CA$${money(hi)}`
  return `CA$${money(lo)}–${money(hi)}`
}

/** Compact estimate for a project card, e.g. "2 hr 15 min". */
export function formatBuildTime(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  if (total < 60) return `${total} min`
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return `${hours} hr${rest ? ` ${rest} min` : ''}`
}

/** 0..1 share -> whole percent, clamped. */
export function percent(share: number): number {
  return Math.round(Math.min(1, Math.max(0, share)) * 100)
}

/** Stable fingerprint of an inventory, so a refresh with the same contents doesn't re-rank. */
export function inventoryFingerprint(items: ReadonlyArray<{ id: string; status: string; updated_at: string }>): string {
  return items
    .map((item) => `${item.id}:${item.status}:${item.updated_at}`)
    .sort()
    .join('|')
}

// ------------------------------------------------------------ change notes

export type ChangeMark = 'new' | 'updated'

/** The ranking a set of cards was computed for. */
export interface RankingSnapshot {
  constraints: Constraints
  inventoryKey: string
  projects: ProjectRecommendation[]
}

export interface ChangeSummary {
  /** One short sentence for the live region; empty when nothing worth saying changed. */
  note: string
  /** Per project id: cards that are new to the list or show different details. */
  marks: Record<string, ChangeMark>
}

/** Everything a person can read on a card except the score, which shifts with every re-rank. */
function visibleSignature(p: ProjectRecommendation): string {
  return JSON.stringify([
    p.fabrication,
    p.requires_soldering,
    p.difficulty,
    p.build_time_minutes,
    p.tools,
    p.total_cost_cad,
    p.preserves_assembly,
    p.uses_parts.map((u) => [u.component_type, u.status, u.note]),
    p.still_needed.map((n) => [n.name, n.how, n.optional, n.cost_cad_low, n.cost_cad_high]),
  ])
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function describeCause(before: RankingSnapshot, after: RankingSnapshot): string {
  const flipped = CONSTRAINT_OPTIONS.filter((o) => before.constraints[o.key] !== after.constraints[o.key])
  if (flipped.length === 1) {
    const [option] = flipped
    return `You turned ${after.constraints[option.key] ? 'on' : 'off'} “${option.label}”.`
  }
  if (flipped.length > 1) return `You changed ${flipped.length} settings.`
  if (before.inventoryKey !== after.inventoryKey) return 'Your inventory changed.'
  return ''
}

/** Compares two rankings and says what changed, e.g. "You turned on “No 3D printer”. 1 idea updated." */
export function summarizeChange(before: RankingSnapshot, after: RankingSnapshot): ChangeSummary {
  const previous = new Map(before.projects.map((p) => [p.project_id, p]))
  const nextIds = new Set(after.projects.map((p) => p.project_id))

  const marks: Record<string, ChangeMark> = {}
  for (const project of after.projects) {
    const old = previous.get(project.project_id)
    if (!old) marks[project.project_id] = 'new'
    else if (visibleSignature(old) !== visibleSignature(project)) marks[project.project_id] = 'updated'
  }

  const added = Object.values(marks).filter((m) => m === 'new').length
  const updated = Object.values(marks).length - added
  const removed = before.projects.filter((p) => !nextIds.has(p.project_id)).length
  const reordered =
    before.projects.map((p) => p.project_id).join() !== after.projects.map((p) => p.project_id).join()
  const changed = added + updated + removed

  let effect: string
  if (changed === 0) {
    effect = reordered ? 'Same ideas, new order.' : 'Your ideas stayed the same.'
  } else if (added === changed) {
    effect = `${plural(added, 'new idea', 'new ideas')}.`
  } else if (updated === changed) {
    effect = `${plural(updated, 'idea', 'ideas')} updated.`
  } else if (removed === changed) {
    effect = `${plural(removed, 'idea', 'ideas')} removed.`
  } else {
    const parts = [added && `${added} new`, updated && `${updated} updated`, removed && `${removed} removed`].filter(Boolean)
    effect = `${plural(changed, 'idea', 'ideas')} changed: ${parts.join(', ')}.`
  }

  const cause = describeCause(before, after)
  // A plain refresh that changed nothing is not worth announcing.
  const note = !cause && changed === 0 && !reordered ? '' : [cause, effect].filter(Boolean).join(' ')
  return { note, marks }
}
