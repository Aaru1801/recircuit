import { useId } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { ProjectRecommendation } from '../../api/types'
import { Badge, Button, Callout, Card, StatusBadge } from '../../components/ui'
import {
  DIFFICULTY_LABEL,
  FABRICATION_LABEL,
  NEED_GROUPS,
  formatBuildTime,
  formatCad,
  percent,
} from './format'
import type { ChangeMark } from './format'
import styles from './BuildPage.module.css'

const MISSING_PIPS = 5

function Meter({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <li className={styles.meter}>
      <span>{label}</span>
      <span className="rc-mono">{value}</span>
      {children}
    </li>
  )
}

function Bar({ share }: { share: number }) {
  return (
    <span className={styles.meterTrack} aria-hidden="true">
      <span className={styles.meterFill} style={{ width: `${percent(share)}%` }} />
    </span>
  )
}

export default function ProjectCard({
  project,
  rank,
  selected,
  primary,
  mark,
  onBuild,
}: {
  project: ProjectRecommendation
  rank: number
  selected: boolean
  /** Only one card per view gets the primary button: the pick, or the best match. */
  primary: boolean
  mark: ChangeMark | undefined
  onBuild: (project: ProjectRecommendation) => void
}) {
  const titleId = useId()
  const { score_breakdown: score, total_cost_cad: total } = project
  const isCityDial = project.project_id === 'map_dial'
  const cardboardDial = isCityDial && project.fabrication === 'cardboard'
  const noNewMaterials = cardboardDial && total.high === 0
  const costNoteId = `${titleId}-cost`
  const needGroups = NEED_GROUPS.map((group) => ({
    ...group,
    items: project.still_needed.filter((part) => part.how === group.how),
  })).filter((group) => group.items.length > 0)

  return (
    <Card selected={selected} className={styles.card} aria-labelledby={titleId}>
      <div className={styles.cardHead}>
        <div className={styles.flags}>
          {rank === 1 && <span className={styles.best}>Best match</span>}
          {selected && <Badge tone="ok" dot>Selected</Badge>}
          {mark === 'new' && <Badge tone="signal">New</Badge>}
          {mark === 'updated' && <Badge tone="info">Updated</Badge>}
        </div>
        <div className={styles.titleBlock}>
          <h3 id={titleId}>
            <span className="rc-visually-hidden">Rank {rank}: </span>
            {project.title}
          </h3>
          <p className={styles.tagline}>
            {isCityDial
              ? 'Reuses one intact wired mouse to control the map without soldering or device programming.'
              : project.tagline}
          </p>
        </div>
      </div>

      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{isCityDial ? 'Est. materials' : 'Total cost'}</dt>
          <dd aria-describedby={noNewMaterials ? costNoteId : undefined}>
            {noNewMaterials ? 'CA$0' : formatCad(total.low, total.high)}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{cardboardDial ? 'Cardboard build' : isCityDial ? 'Printed build' : 'Build time'}</dt>
          <dd>{isCityDial ? `About ${formatBuildTime(project.build_time_minutes)}` : formatBuildTime(project.build_time_minutes)}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Difficulty</dt>
          <dd>{DIFFICULTY_LABEL[project.difficulty]}</dd>
        </div>
      </dl>
      {noNewMaterials && (
        <p id={costNoteId} className={`${styles.small} ${styles.muted}`}>
          Assumes a working mouse, spare cardboard, glue or tape, and a computer with a compatible USB connection.
        </p>
      )}

      <div className={styles.action}>
        <Button variant={primary ? 'primary' : 'secondary'} block onClick={() => onBuild(project)} disabled={selected && !project.has_guide}>
          {project.has_guide ? 'Open workbench' : selected ? 'Project selected' : 'Select project'}
          <span className="rc-visually-hidden">: {project.title}</span>
        </Button>
        {selected && !project.has_guide && (
          <Callout tone="info">
            The step-by-step 3D guide in this demo covers the City-map dial. This card lists what you'd need.
          </Callout>
        )}
      </div>

      <div className={styles.block}>
        <h4 className={styles.label}>Project fit</h4>
        <ul className={styles.meters}>
          <Meter label="Reuse" value={`${percent(score.reuse)}%`}>
            <Bar share={score.reuse} />
          </Meter>
          <Meter label="Missing parts" value={String(score.missing_parts)}>
            <span className={styles.pips} aria-hidden="true">
              {Array.from({ length: MISSING_PIPS }, (_, i) => (
                <span key={i} className={`${styles.pip} ${i < score.missing_parts ? styles.pipOn : ''}`} />
              ))}
            </span>
          </Meter>
          <Meter label="Local fit" value={`${percent(score.local_fit)}%`}>
            <Bar share={score.local_fit} />
          </Meter>
        </ul>
      </div>

      <details className={styles.disclosure}>
        <summary>Project details <span className={styles.chevron} aria-hidden="true" /></summary>
        <div className={styles.details}>
          <dl className={styles.facts}>
            <div className={styles.fact}>
              <dt>Custom part</dt>
              <dd>{FABRICATION_LABEL[project.fabrication]}</dd>
            </div>
            <div className={styles.fact}>
              <dt>Soldering</dt>
              <dd>{project.requires_soldering ? 'Needed' : 'Not needed'}</dd>
            </div>
          </dl>
          <div className={styles.block}>
            <h4 className={styles.label}>What it does</h4>
            <p>{project.what_it_does}</p>
          </div>
          <div className={styles.block}>
            <h4 className={styles.label}>Who would use it</h4>
            <p>{project.who_uses_it}</p>
          </div>

          {project.preserves_assembly && (
            <div>
              <Callout tone="ok" title="Reuses a working assembly">
                {project.preserves_assembly}
              </Callout>
            </div>
          )}

          <div className={styles.block}>
            <h4 className={styles.label}>Recovered parts it uses</h4>
            {project.uses_parts.length === 0 ? (
              <p className={styles.muted}>This build doesn't use any of your recovered parts.</p>
            ) : (
              <ul className={styles.list}>
                {project.uses_parts.map((part, i) => (
                  <li key={`${part.component_type}-${i}`} className={styles.part}>
                    <span className={styles.partName}>{part.label}</span>
                    <StatusBadge status={part.status} />
                    {part.note && <p className={styles.note}>{part.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.block}>
            <h4 className={styles.label}>Still needed</h4>
            {needGroups.length === 0 ? (
              <p className={styles.muted}>Nothing. You already have every part.</p>
            ) : (
              needGroups.map((group) => (
                <div key={group.how} className={styles.needGroup}>
                  <h5 className={styles.groupTitle}>{group.label}</h5>
                  <ul className={styles.list}>
                    {group.items.map((item, i) => (
                      <li key={`${item.name}-${i}`} className={styles.need}>
                        <span className={styles.needName}>
                          {item.name}
                          {item.optional && <Badge>Optional</Badge>}
                        </span>
                        <span className="rc-mono">{formatCad(item.cost_cad_low, item.cost_cad_high)}</span>
                        {item.note && <p className={styles.note}>{item.note}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>

          <div className={styles.block}>
            <h4 className={styles.label}>Tools</h4>
            {project.tools.length === 0 ? (
              <p className={styles.muted}>No tools needed.</p>
            ) : (
              <ul className={styles.chips}>
                {project.tools.map((tool) => (
                  <li key={tool}>{tool}</li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.block}>
            <h4 className={styles.label}>How you'll know it works</h4>
            <p>{project.proof_test}</p>
          </div>

          <div className={styles.block}>
            <h4 className={styles.label}>Where it could help in Oakville</h4>
            {project.local_uses.length === 0 ? (
              <p className={styles.muted}>No local match yet.</p>
            ) : (
              <ul className={styles.list}>
                {project.local_uses.map((use, i) => (
                  <li key={`${use.venue_id}-${i}`} className={styles.use}>
                    <Badge tone="potential">Potential use</Badge>
                    <p>
                      <span className={styles.venue}>{use.venue_name}</span> {use.use}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <Link to="/city" className={styles.small}>
              See places on the city map
            </Link>
          </div>

          {project.upgrade_path && (
            <p className={styles.small}>
              <span className={styles.upgradeLabel}>Upgrade later:</span> {project.upgrade_path}
            </p>
          )}
        </div>
      </details>
    </Card>
  )
}
