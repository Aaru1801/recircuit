import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, api } from '../../api/client'
import type { Constraints, ProjectRecommendation, RecommendationResponse } from '../../api/types'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Button, Callout, Card, EmptyState, PageHeader, Spinner, Toggle } from '../../components/ui'
import { useSession } from '../../state/store'
import ProjectCard from './ProjectCard'
import { CONSTRAINT_OPTIONS, inventoryFingerprint, summarizeChange } from './format'
import type { ChangeMark } from './format'
import styles from './BuildPage.module.css'

/** The ranking on screen, the inputs it was computed for, and what changed since the one before. */
interface Shown {
  data: RecommendationResponse
  constraints: Constraints
  inventoryKey: string
  marks: Record<string, ChangeMark>
  note: string
}

/** The last request that finished, identified by its inputs. */
interface Settled {
  key: string
  error: string | null
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return `The server answered “${err.message}”.`
  return "We couldn't reach the ReCircuit server."
}

function Skeleton() {
  return (
    <div className={styles.cards} aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className={styles.skeleton}>
          <span className={`${styles.bone} ${styles.boneTitle}`} />
          <span className={`${styles.bone} ${styles.boneShort}`} />
          <span className={`${styles.bone} ${styles.boneBlock}`} />
          <span className={styles.bone} />
          <span className={`${styles.bone} ${styles.boneShort}`} />
        </div>
      ))}
    </div>
  )
}

export default function BuildPage() {
  const navigate = useNavigate()
  const constraints = useSession((s) => s.constraints)
  const setConstraints = useSession((s) => s.setConstraints)
  const inventory = useSession((s) => s.inventory)
  const refreshInventory = useSession((s) => s.refreshInventory)
  const selectedProjectId = useSession((s) => s.selectedProjectId)
  const selectProject = useSession((s) => s.selectProject)

  const [attempt, setAttempt] = useState(0)
  const [inventoryState, setInventoryState] = useState<'loading' | 'ok' | 'failed'>('loading')
  const [shown, setShown] = useState<Shown | null>(null)
  const [settled, setSettled] = useState<Settled | null>(null)

  const inventoryKey = useMemo(() => inventoryFingerprint(inventory), [inventory])
  const requestKey = `${JSON.stringify(constraints)}|${inventoryKey}|${attempt}`
  const inventoryEmpty = inventoryState === 'ok' && inventory.length === 0
  const canRequest = inventoryState !== 'loading' && !inventoryEmpty

  // Sync the inventory first so the ranking matches what the inventory drawer shows.
  useEffect(() => {
    let active = true
    refreshInventory().then(
      () => {
        if (active) setInventoryState('ok')
      },
      () => {
        if (active) setInventoryState('failed')
      },
    )
    return () => {
      active = false
    }
  }, [refreshInventory, attempt])

  // Re-rank whenever the settings or the inventory change. api.recommend takes no AbortSignal,
  // so a newer request marks the older one stale and its answer is dropped.
  useEffect(() => {
    if (!canRequest) return
    let stale = false
    api.recommend(constraints).then(
      (data) => {
        if (stale) return
        setShown((prev) => {
          const next = { constraints, inventoryKey, projects: data.projects }
          const change = prev
            ? summarizeChange(
                { constraints: prev.constraints, inventoryKey: prev.inventoryKey, projects: prev.data.projects },
                next,
              )
            : { note: '', marks: {} }
          return { data, constraints, inventoryKey, ...change }
        })
        setSettled({ key: requestKey, error: null })
      },
      (err: unknown) => {
        if (!stale) setSettled({ key: requestKey, error: errorMessage(err) })
      },
    )
    return () => {
      stale = true
    }
  }, [canRequest, constraints, inventoryKey, requestKey])

  const loading = inventoryState === 'loading' || (canRequest && settled?.key !== requestKey)
  const error = !loading && canRequest && settled?.key === requestKey ? settled.error : null
  const showEmpty = inventoryEmpty || (!loading && !error && shown?.data.inventory_count === 0)

  const projects = shown?.data.projects ?? []
  const pickInList = projects.some((p) => p.project_id === selectedProjectId)
  const primaryId = pickInList ? selectedProjectId : projects[0]?.project_id
  const hiddenPick =
    selectedProjectId && !pickInList ? shown?.data.excluded.find((e) => e.project_id === selectedProjectId) : undefined

  let statusText = ''
  if (loading) statusText = shown ? 'Updating your ideas…' : 'Finding ideas that fit your parts…'
  else if (!error && shown) statusText = shown.note

  const toggle = (key: keyof Constraints, checked: boolean) => {
    const patch: Partial<Constraints> = {}
    patch[key] = checked
    setConstraints(patch)
  }

  const retry = () => {
    setInventoryState('loading')
    setAttempt((n) => n + 1)
  }

  const build = (project: ProjectRecommendation) => {
    selectProject(project.project_id)
    if (project.has_guide) void navigate('/workbench')
  }

  return (
    <main className="rc-page">
      <PageHeader
        eyebrow="Build"
        title="Find your next build."
        lede="See what you can make with your recovered parts, what you still need, and where it could be useful in Oakville."
      />

      {showEmpty ? (
        <section className={styles.inventoryEmpty} aria-labelledby="empty-build-title">
          <div>
            <p className={styles.label}>Your inventory is empty</p>
            <h2 id="empty-build-title">Start with a wired mouse.</h2>
            <p>Scan a mouse, then test its scroll wheel to add working parts to your inventory.</p>
          </div>
          <Link to="/" className="rc-btn rc-btn--primary">Scan a device <InterfaceIcon name="arrow" size={17} /></Link>
        </section>
      ) : (
        <div className={styles.layout}>
          <section aria-labelledby="build-setup-title">
            <Card className={styles.setup}>
              <h2 id="build-setup-title">Build preferences</h2>
              <ul className={styles.toggles}>
                {CONSTRAINT_OPTIONS.map((option) => (
                  <li key={option.key}>
                    <Toggle
                      label={option.label}
                      description={option.description}
                      checked={constraints[option.key]}
                      onChange={(checked) => toggle(option.key, checked)}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          </section>

          <section
            aria-labelledby="build-ideas-title"
            aria-busy={loading}
            className={`${styles.section} ${loading && shown ? styles.busy : ''}`}
          >
            <div className={styles.sectionHead}>
              <h2 id="build-ideas-title">Recommended projects</h2>
              {shown && !error && (
                <p className={styles.meta}>
                  {shown.data.inventory_count} {shown.data.inventory_count === 1 ? 'item' : 'items'} in inventory
                </p>
              )}
            </div>
            <div className={statusText ? styles.statusRow : 'rc-visually-hidden'} role="status">
              {loading && <span aria-hidden="true"><Spinner /></span>}
              {statusText}
            </div>

            {error ? (
              <Callout tone="danger" title="We couldn't load your ideas">
                <p>{error} Check that the server is running, then try again.</p>
                <div className={styles.calloutAction}>
                  <Button onClick={retry}>Try again</Button>
                </div>
              </Callout>
            ) : shown ? (
              <>
                {hiddenPick && (
                  <Callout tone="warn" title={`${hiddenPick.title} isn't in your top ideas now`}>
                    {hiddenPick.reason}
                  </Callout>
                )}
                {projects.length === 0 ? (
                  <EmptyState title="No ideas fit these settings">
                    <p>Turn off one of the settings above to see more. The list below says what ruled each idea out.</p>
                  </EmptyState>
                ) : (
                  <ol className={styles.cards}>
                    {projects.map((project, i) => (
                      <li key={project.project_id} className={styles.cardItem}>
                        <ProjectCard
                          project={project}
                          rank={i + 1}
                          selected={project.project_id === selectedProjectId}
                          primary={project.project_id === primaryId}
                          mark={shown.marks[project.project_id]}
                          onBuild={build}
                        />
                      </li>
                    ))}
                  </ol>
                )}
              </>
            ) : (
              <Skeleton />
            )}
          </section>

          {shown && !error && shown.data.excluded.length > 0 && (
            <details className={`${styles.excluded} ${loading ? styles.busy : ''}`}>
              <summary>Excluded projects <span>{shown.data.excluded.length}</span></summary>
              <ul className={styles.excludedList}>
                {shown.data.excluded.map((item) => (
                  <li key={item.project_id} className={styles.excludedItem}>
                    <span className={styles.excludedTitle}>{item.title}</span>
                    <span>{item.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </main>
  )
}
