import { useId } from 'react'
import type { Venue } from '../../api/types'
import { Badge, Button, Callout, Card, SourceBadge } from '../../components/ui'
import { LAYER_INFO, categoryLabel } from './cityData'
import styles from './CityPage.module.css'

export interface VenueCardProps {
  venue: Venue
  isDemoSite: boolean
  closeLabel: string
  onClose: () => void
  onUseForDemo: (venue: Venue) => void
}

export default function VenueCard({ venue, isDemoSite, closeLabel, onClose, onUseForDemo }: VenueCardProps) {
  const titleId = useId()
  return (
    <Card selected className={styles.venueCard} role="region" aria-labelledby={titleId}>
      <Button variant="ghost" size="sm" className={styles.backButton} onClick={onClose}>
        <span aria-hidden="true">←</span> {closeLabel}
      </Button>

      <div className={styles.cardHead}>
        <p className={styles.kicker}>
          <span className={styles.swatch} data-layer={venue.layer} aria-hidden="true" />
          {LAYER_INFO[venue.layer].label} · {categoryLabel(venue.category)}
        </p>
        <h3 id={titleId}>{venue.name}</h3>
        <p className={styles.muted}>{venue.address}</p>
      </div>

      <div className={styles.badgeRow}>
        <SourceBadge verification={venue.verification} />
        {/* The data only sets these true when a cited source confirms it. */}
        {venue.accepting_donations === true && (
          <Badge tone="ok" dot>
            Accepts donations
          </Badge>
        )}
        {venue.requesting_device === true && (
          <Badge tone="signal" dot>
            Requesting a device
          </Badge>
        )}
        {isDemoSite && <Badge tone="signal">Your demo site</Badge>}
      </div>

      <p>{venue.summary}</p>
      {venue.website && (
        <p>
          <a href={venue.website} target="_blank" rel="noreferrer">
            Visit the website<span className="rc-visually-hidden"> (opens in a new tab)</span>
          </a>
        </p>
      )}

      {venue.layer === 'use' && <UseDetails venue={venue} onUseForDemo={onUseForDemo} />}
      {venue.layer === 'build' && <BuildDetails venue={venue} />}
      {venue.layer === 'leftovers' && <LeftoverDetails venue={venue} />}
    </Card>
  )
}

function UseDetails({ venue, onUseForDemo }: { venue: Venue; onUseForDemo: (venue: Venue) => void }) {
  return (
    <div className={styles.cardStack}>
      {venue.potential_uses.length === 0 ? (
        <p className={styles.muted}>No potential uses are written up for this place yet.</p>
      ) : (
        venue.potential_uses.map((use) => (
          <div key={use.project_id + use.title} className={styles.useBlock}>
            <div className={styles.useHead}>
              <Badge tone="potential">Potential use</Badge>
              <h4>{use.title}</h4>
            </div>
            <dl className={styles.facts}>
              <div>
                <dt>What visitors would do</dt>
                <dd>{use.what_visitors_do}</dd>
              </div>
              <div>
                <dt>Who it helps</dt>
                <dd>{use.who_it_helps}</dd>
              </div>
            </dl>
            {use.what_needs_to_happen.length > 0 && (
              <div>
                <p className={styles.listTitle}>What would need to happen</p>
                <ol className={styles.steps}>
                  {use.what_needs_to_happen.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        ))
      )}
      <Button variant="primary" block onClick={() => onUseForDemo(venue)}>
        Use this site for the demo
      </Button>
    </div>
  )
}

function BuildDetails({ venue }: { venue: Venue }) {
  return (
    <div className={styles.cardStack}>
      <div>
        <h4 className={styles.listTitle}>What you can do here</h4>
        {venue.services.length > 0 ? (
          <ul className={styles.plainList}>
            {venue.services.map((service) => (
              <li key={service}>{service}</li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>Services aren't listed. Ask the venue what they offer.</p>
        )}
      </div>
      <Callout tone="info">Check access and hours before you go.</Callout>
    </div>
  )
}

function LeftoverDetails({ venue }: { venue: Venue }) {
  const { source_url, source_title, checked } = venue.verification
  return (
    <div className={styles.cardStack}>
      <div>
        <h4 className={styles.listTitle}>Accepts</h4>
        {venue.accepts.length > 0 ? (
          <ul className={styles.plainList}>
            {venue.accepts.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>The source doesn't list accepted items. Call ahead.</p>
        )}
      </div>
      <div>
        <h4 className={styles.listTitle}>Doesn't accept</h4>
        {venue.not_accepted.length > 0 ? (
          <ul className={styles.plainList}>
            {venue.not_accepted.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>The source doesn't list anything it refuses.</p>
        )}
      </div>
      {source_url && (
        <p className={styles.muted}>
          Source:{' '}
          <a href={source_url} target="_blank" rel="noreferrer">
            {source_title ?? hostOf(source_url)}
            <span className="rc-visually-hidden"> (opens in a new tab)</span>
          </a>
          {checked && <> · checked <span className="rc-mono">{checked}</span></>}
        </p>
      )}
    </div>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}
