import { useId, useRef, useState } from 'react'
import { api } from '../../api/client'
import type { CollectItem, CommunityNeed, NeedMatch, ReverseResult, Venue } from '../../api/types'
import { Badge, Button, Callout, Spinner } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { errorDetail } from './cityData'
import styles from './CityPage.module.css'

export interface NeedPanelProps {
  needs: CommunityNeed[]
  venuesById: ReadonlyMap<string, Venue>
  onFocusVenue: (venue: Venue) => void
  /** Reports the loaded result (or null while none is shown) so the map can highlight its places. */
  onResult: (result: ReverseResult | null) => void
}

type CollectState =
  | { status: 'idle' }
  | { status: 'loading'; needId: string }
  | { status: 'error'; needId: string; detail: string }
  | { status: 'ready'; needId: string; result: ReverseResult }

type MatchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; detail: string }
  | { status: 'ready'; matches: NeedMatch[] }

const PRIORITY: Record<CollectItem['priority'], { tone: BadgeTone; label: string }> = {
  best: { tone: 'ok', label: 'Best pick' },
  good: { tone: 'info', label: 'Good pick' },
  backup: { tone: 'neutral', label: 'Backup' },
}

const DIFFICULTY = { easy: 'Easy build', moderate: 'Moderate build', hard: 'Hard build' } as const

export default function NeedPanel({ needs, venuesById, onFocusVenue, onResult }: NeedPanelProps) {
  const listId = useId()
  const inputId = useId()
  const hintId = useId()
  const resultRef = useRef<HTMLElement>(null)
  const collectRequest = useRef(0)
  const matchRequest = useRef(0)
  const [collect, setCollect] = useState<CollectState>({ status: 'idle' })
  const [text, setText] = useState('')
  const [match, setMatch] = useState<MatchState>({ status: 'idle' })

  const selectedId = collect.status === 'idle' ? null : collect.needId
  const query = text.trim()

  const selectNeed = (needId: string) => {
    const request = ++collectRequest.current
    setCollect({ status: 'loading', needId })
    onResult(null)
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: 'nearest' }))
    api.needCollect(needId).then(
      (result) => {
        if (request !== collectRequest.current) return
        setCollect({ status: 'ready', needId, result })
        onResult(result)
      },
      (err: unknown) => {
        if (request === collectRequest.current) setCollect({ status: 'error', needId, detail: errorDetail(err) })
      },
    )
  }

  const findMatches = () => {
    if (query.length < 3) return
    const request = ++matchRequest.current
    setMatch({ status: 'loading' })
    api.matchNeed(query).then(
      (matches) => {
        if (request === matchRequest.current) setMatch({ status: 'ready', matches })
      },
      (err: unknown) => {
        if (request === matchRequest.current) setMatch({ status: 'error', detail: errorDetail(err) })
      },
    )
  }

  return (
    <div className={styles.panelStack}>
      <p className={styles.intro}>
        For eco-clubs and reuse programs with a bin of donated devices: pick a need to see what to collect, what to
        build and where to take it.
      </p>

      {needs.some((need) => need.is_sample) && (
        <Callout tone="sample" title="Some requests are samples">
          Needs marked Sample request are examples for this demo, not real requests from these groups.
        </Callout>
      )}

      <section className={styles.section} aria-labelledby={listId}>
        <h2 id={listId} className={styles.sectionTitle}>
          Pick a need
        </h2>
        {needs.length === 0 ? (
          <p className={styles.muted}>No community needs are listed yet. Describe one below.</p>
        ) : (
          <ul className={styles.needList}>
            {needs.map((need) => (
              <li key={need.id}>
                <NeedButton need={need} selected={need.id === selectedId} onSelect={selectNeed} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <form
        className={styles.section}
        onSubmit={(event) => {
          event.preventDefault()
          findMatches()
        }}
      >
        <label htmlFor={inputId} className={styles.sectionTitle}>
          Describe a need
        </label>
        <textarea
          id={inputId}
          className={styles.textarea}
          rows={3}
          maxLength={300}
          value={text}
          aria-describedby={hintId}
          placeholder="For example: a big, easy control for the library's local-history map screen"
          onChange={(event) => setText(event.target.value)}
        />
        <p id={hintId} className={styles.hint}>
          Use a few words about who needs it and what it should do.
        </p>
        <div>
          <Button type="submit" variant="secondary" disabled={query.length < 3 || match.status === 'loading'}>
            {match.status === 'loading' ? (
              <>
                <Spinner label="Finding matching needs" /> Finding matches…
              </>
            ) : (
              'Find matching needs'
            )}
          </Button>
        </div>
        {match.status === 'error' && (
          <Callout tone="danger" title="We couldn't match that need">
            <p>Check that the ReCircuit server is running, then try again.</p>
            <p className={styles.detail}>Details: {match.detail}</p>
            <div className={styles.calloutActions}>
              <Button size="sm" onClick={findMatches}>
                Try again
              </Button>
            </div>
          </Callout>
        )}
        {match.status === 'ready' &&
          (match.matches.length === 0 ? (
            <p className={styles.muted}>No close matches. Pick a need from the list instead.</p>
          ) : (
            <div>
              <p className={styles.listTitle}>Closest needs</p>
              <ul className={styles.needList}>
                {match.matches.map(({ need }) => (
                  <li key={need.id}>
                    <NeedButton need={need} selected={need.id === selectedId} onSelect={selectNeed} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </form>

      <section ref={resultRef} className={styles.section} aria-live="polite" aria-busy={collect.status === 'loading'}>
        {collect.status === 'loading' && (
          <p className={styles.loadingRow}>
            <Spinner label="Loading what to collect" /> Working out what to collect…
          </p>
        )}
        {collect.status === 'error' && (
          <Callout tone="danger" title="We couldn't load this need">
            <p>Check that the ReCircuit server is running, then try again.</p>
            <p className={styles.detail}>Details: {collect.detail}</p>
            <div className={styles.calloutActions}>
              <Button size="sm" onClick={() => selectNeed(collect.needId)}>
                Try again
              </Button>
            </div>
          </Callout>
        )}
        {collect.status === 'ready' && (
          <NeedResult result={collect.result} venuesById={venuesById} onFocusVenue={onFocusVenue} />
        )}
      </section>
    </div>
  )
}

function NeedButton({
  need,
  selected,
  onSelect,
}: {
  need: CommunityNeed
  selected: boolean
  onSelect: (needId: string) => void
}) {
  return (
    <button type="button" className={styles.needItem} aria-pressed={selected} onClick={() => onSelect(need.id)}>
      <span className={styles.needTop}>
        <span className={styles.venueName}>{need.title}</span>
        {need.is_sample && <Badge tone="sample">Sample request</Badge>}
      </span>
      <span className={styles.venueMeta}>{need.requester}</span>
    </button>
  )
}

function NeedResult({
  result,
  venuesById,
  onFocusVenue,
}: {
  result: ReverseResult
  venuesById: ReadonlyMap<string, Venue>
  onFocusVenue: (venue: Venue) => void
}) {
  const { need } = result
  return (
    <div className={styles.result}>
      <div className={styles.cardHead}>
        <div className={styles.needTop}>
          <h3>{need.title}</h3>
          {need.is_sample && <Badge tone="sample">Sample request</Badge>}
        </div>
        <p>{need.description}</p>
        <p className={styles.muted}>Requested by {need.requester}</p>
      </div>

      <div>
        <h4 className={styles.listTitle}>Projects that meet it</h4>
        {result.projects.length === 0 ? (
          <p className={styles.muted}>No project in the catalogue meets this need yet.</p>
        ) : (
          <ul className={styles.resultList}>
            {result.projects.map((project) => (
              <li key={project.project_id} className={styles.resultItem}>
                <span className={styles.venueName}>{project.title}</span>
                <span>{project.tagline}</span>
                <span className={styles.badgeRow}>
                  {project.requires_soldering ? (
                    <Badge tone="warn">Needs soldering</Badge>
                  ) : (
                    <Badge tone="ok">No soldering</Badge>
                  )}
                  <Badge>{DIFFICULTY[project.difficulty]}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h4 className={styles.listTitle}>Collect these old electronics</h4>
        {result.collect.length === 0 ? (
          <p className={styles.muted}>Nothing to collect is listed for this need.</p>
        ) : (
          <ul className={styles.resultList}>
            {result.collect.map((item) => (
              <li key={item.item_category + item.label} className={styles.resultItem}>
                <span className={styles.needTop}>
                  <span className={styles.venueName}>{item.label}</span>
                  <Badge tone={PRIORITY[item.priority].tone}>{PRIORITY[item.priority].label}</Badge>
                </span>
                <span>{item.why}</span>
                {item.provides.length > 0 && (
                  <span className={styles.muted}>Gives you: {item.provides.join(', ')}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <VenueChips title="Where it could be used" ids={result.use_venue_ids} venuesById={venuesById} onFocus={onFocusVenue} />
      <VenueChips
        title="Where to build or test"
        ids={result.build_venue_ids}
        venuesById={venuesById}
        onFocus={onFocusVenue}
      />
      <VenueChips
        title="Where to route the leftovers"
        ids={result.leftovers_venue_ids}
        venuesById={venuesById}
        onFocus={onFocusVenue}
      />
    </div>
  )
}

function VenueChips({
  title,
  ids,
  venuesById,
  onFocus,
}: {
  title: string
  ids: string[]
  venuesById: ReadonlyMap<string, Venue>
  onFocus: (venue: Venue) => void
}) {
  const venues = ids.map((id) => venuesById.get(id)).filter((venue): venue is Venue => venue !== undefined)
  return (
    <div>
      <h4 className={styles.listTitle}>{title}</h4>
      {venues.length === 0 ? (
        <p className={styles.muted}>No places listed yet.</p>
      ) : (
        <ul className={styles.chips}>
          {venues.map((venue) => (
            <li key={venue.id}>
              <button type="button" className={styles.chip} onClick={() => onFocus(venue)}>
                <span className={styles.swatch} data-layer={venue.layer} aria-hidden="true" />
                {venue.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
