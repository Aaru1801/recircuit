import { useRef, useState } from 'react'
import { Link } from 'react-router'
import type { Confidence, ScanResult, VisibleComponent } from '../../api/types'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Badge, Button, Callout, Card, Tabs } from '../../components/ui'
import IdentifyPicker from './IdentifyPicker'
import PartPhoto from './PartPhoto'
import styles from './ScanPage.module.css'
import { CONFIDENCE, cx, formatTime, hazardLabel, scanSource, testLink } from './util'

type PartsTab = 'visible' | 'likely'

function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  const { tone, label } = CONFIDENCE[confidence]
  return <Badge tone={tone}>{label}</Badge>
}

function SourceBadge({ scan }: { scan: ScanResult }) {
  const { tone, label } = scanSource(scan)
  return <Badge tone={tone}>{label}</Badge>
}

export default function ScanResultView({
  scan,
  onCloseUp,
  onNewScan,
  onUseSample,
  onIdentified,
}: {
  scan: ScanResult
  onCloseUp: () => void
  onNewScan: () => void
  onUseSample: () => void
  onIdentified: (result: ScanResult) => void
}) {
  if (scan.source === 'unavailable') {
    return <UnavailableView scan={scan} onNewScan={onNewScan} onUseSample={onUseSample} onIdentified={onIdentified} />
  }
  return <IdentifiedView scan={scan} onCloseUp={onCloseUp} onNewScan={onNewScan} />
}

function UnavailableView({
  scan,
  onNewScan,
  onUseSample,
  onIdentified,
}: {
  scan: ScanResult
  onNewScan: () => void
  onUseSample: () => void
  onIdentified: (result: ScanResult) => void
}) {
  return (
    <section className={styles.result} aria-labelledby="scan-unavailable-title">
      <header className={styles.resultHead}>
        <h1 id="scan-unavailable-title">We couldn't identify this photo</h1>
        <Button onClick={onNewScan}><InterfaceIcon name="camera" size={17} /> New scan</Button>
      </header>
      <div className={styles.split}>
        <PartPhoto scan={scan} selectedId={null} onSelect={() => undefined} showMarkers={false} />
        <div className={styles.stack}>
          <Callout tone="warn" title="The AI scan isn't available right now">
            {scan.warnings.length > 0 ? (
              <ul className={styles.plainList}>
                {scan.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : (
              <p>The image service didn't return a result.</p>
            )}
            <p>You can still go on: tell us what the device is, or use the sample scan.</p>
          </Callout>
          <IdentifyPicker scanId={scan.scan_id} onIdentified={onIdentified} />
          <div className={styles.actions}>
            <Button onClick={onUseSample}>Use the sample scan</Button>
          </div>
        </div>
      </div>
    </section>
  )
}

function IdentifiedView({
  scan,
  onCloseUp,
  onNewScan,
}: {
  scan: ScanResult
  onCloseUp: () => void
  onNewScan: () => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tab, setTab] = useState<PartsTab>('visible')
  const detailRef = useRef<HTMLDivElement>(null)

  const { item, visible_components: visible, likely_inside: likely } = scan
  const numbers = new Map(visible.filter((c) => c.box).map((c, i) => [c.id, i + 1]))
  const selected = visible.find((c) => c.id === selectedId) ?? null

  const selectFromList = (id: string) => {
    setSelectedId(id)
    detailRef.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className={styles.result}>
      <header className={styles.resultHead}>
        <div className={styles.resultTitle}>
          <div className={styles.badges}>
            <SourceBadge scan={scan} />
            <ConfidenceBadge confidence={item.confidence} />
          </div>
          <h1>{item.label}</h1>
        </div>
        <Button onClick={onNewScan}><InterfaceIcon name="camera" size={17} /> New scan</Button>
      </header>

      {scan.pathway === 'collect' && <PathwayCard scan={scan} />}
      {scan.warnings.length > 0 && (
        <Callout tone="warn" title="Notes from the scan">
          <ul className={styles.plainList}>
            {scan.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </Callout>
      )}

      <div className={styles.split}>
        <div className={styles.stack}>
          <PartPhoto
            scan={scan}
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id)
              if (id) setTab('visible')
            }}
          />
          {scan.pathway !== 'collect' && <PathwayCard scan={scan} />}
        </div>
        <section className={cx(styles.stack, styles.partsPanel)} aria-labelledby="scan-parts-title">
          <div ref={detailRef} className={styles.detailCol}>
            <PartDetail part={selected} number={selected ? numbers.get(selected.id) : undefined} markerCount={numbers.size} />
            <p className="rc-visually-hidden" aria-live="polite">
              {selected ? `Showing ${selected.label}` : ''}
            </p>
          </div>
          <h2 id="scan-parts-title">Parts</h2>
          <Tabs<PartsTab>
            label="Parts"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'visible', label: `Visible parts (${visible.length})` },
              { value: 'likely', label: `Likely inside (${likely.length})` },
            ]}
          />
          {tab === 'visible' ? (
            <div role="tabpanel" aria-label="Visible parts" className={styles.tabPanel}>
              {visible.length === 0 ? (
                <p className={styles.muted}>No parts were marked on this photo. Try a clearer photo with the whole device in frame.</p>
              ) : (
                <ul className={styles.partList}>
                  {visible.map((part) => {
                    const n = numbers.get(part.id)
                    const isSelected = part.id === selectedId
                    return (
                      <li key={part.id}>
                        <button
                          type="button"
                          className={cx(styles.partRow, isSelected && styles.partRowSelected)}
                          aria-pressed={isSelected}
                          onClick={() => (isSelected ? setSelectedId(null) : selectFromList(part.id))}
                        >
                          <span className={cx(styles.partNum, n === undefined && styles.partNumNone)} aria-hidden="true">
                            {n ?? '·'}
                          </span>
                          <span className={styles.partText}>
                            <span className={styles.partLabel}>{part.label}</span>
                            {!part.box && <span className={styles.partNote}>Not marked on the photo</span>}
                          </span>
                          <ConfidenceBadge confidence={part.confidence} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          ) : (
            <div role="tabpanel" aria-label="Likely inside" className={styles.tabPanel}>
              <p className={styles.inferredNote}>
                <Badge tone="approx">Inferred</Badge>
                <span>
                  Not seen in the photo. Devices of this type usually have these inside, so treat them as likely until you
                  test or open it.
                </span>
              </p>
              {likely.length === 0 ? (
                <p className={styles.muted}>Nothing is listed for this kind of device yet.</p>
              ) : (
                <ul className={styles.likelyList}>
                  {likely.map((part) => (
                    <li key={`${part.component_type}-${part.label}`}>
                      <Card className={styles.likelyCard}>
                        <div className={styles.cardHead}>
                          <h3>{part.label}</h3>
                          <ConfidenceBadge confidence={part.confidence} />
                        </div>
                        <dl className={styles.facts}>
                          <dt>Why it's likely</dt>
                          <dd>{part.why_likely}</dd>
                          <dt>How to confirm</dt>
                          <dd>{part.how_to_confirm}</dd>
                        </dl>
                      </Card>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
      <section className={styles.stack} aria-labelledby="scan-about-title">
        <h2 id="scan-about-title">About this scan</h2>
        <div className={styles.split}>
          <IdentificationCard scan={scan} />
          <FollowUpsCard scan={scan} onCloseUp={onCloseUp} />
        </div>
      </section>
    </div>
  )
}

function PartDetail({
  part,
  number,
  markerCount,
}: {
  part: VisibleComponent | null
  number: number | undefined
  markerCount: number
}) {
  if (!part) {
    return (
      <Card className={styles.detail}>
        <span className={styles.detailIcon}><InterfaceIcon name="scan" size={20} /></span>
        <h3>Inspect a part</h3>
        <p className={styles.muted}>
          {markerCount > 0
            ? 'Choose a marker or a part below to see what it does and how to test it.'
            : 'Choose a part below to see what it does and how to test it.'}
        </p>
      </Card>
    )
  }
  const test = part.test_id ? testLink(part.test_id) : null
  return (
    <Card className={cx(styles.detail, styles.detailActive)}>
      <div className={styles.cardHead}>
        <h3 className={styles.detailTitle}>
          {number !== undefined && (
            <span className={styles.detailNum} aria-hidden="true">
              {number}
            </span>
          )}
          {part.label}
        </h3>
        <ConfidenceBadge confidence={part.confidence} />
      </div>
      {!part.box && <p className={styles.muted}>Not marked on the photo.</p>}
      <dl className={styles.facts}>
        <dt>What it does</dt>
        <dd>{part.what_it_does}</dd>
        <dt>Why you might want it</dt>
        <dd>{part.why_useful}</dd>
        <dt>How to check it works</dt>
        <dd>{part.how_to_check}</dd>
      </dl>
      {test && (
        <div className={styles.actions}>
          <Link to={test.to} className="rc-btn rc-btn--secondary">
            {test.label}
          </Link>
        </div>
      )}
    </Card>
  )
}

function IdentificationCard({ scan }: { scan: ScanResult }) {
  const { item } = scan
  return (
    <Card className={styles.stack}>
      <h3>Identification</h3>
      <dl className={styles.idList}>
        <div>
          <dt>Item</dt>
          <dd>{item.label}</dd>
        </div>
        <div>
          <dt>Model</dt>
          <dd className={item.specific_model ? undefined : styles.muted}>{item.specific_model ?? 'Model not readable'}</dd>
        </div>
        <div>
          <dt>Confidence</dt>
          <dd>
            <ConfidenceBadge confidence={item.confidence} />
          </dd>
        </div>
        <div>
          <dt>Evidence</dt>
          <dd>{item.evidence}</dd>
        </div>
        <div>
          <dt>Result from</dt>
          <dd>
            <SourceBadge scan={scan} />
          </dd>
        </div>
        <div>
          <dt>Scanned</dt>
          <dd>
            <time className="rc-mono" dateTime={scan.created_at}>
              {formatTime(scan.created_at)}
            </time>
          </dd>
        </div>
      </dl>
    </Card>
  )
}

function FollowUpsCard({ scan, onCloseUp }: { scan: ScanResult; onCloseUp: () => void }) {
  if (scan.follow_ups.length === 0) return null
  return (
    <Card className={styles.stack}>
      <h3>Make it more certain</h3>
      <ul className={styles.followList}>
        {scan.follow_ups.map((followUp) => {
          const test = followUp.kind === 'test' ? testLink(followUp.test_id) : null
          return (
            <li key={`${followUp.kind}-${followUp.prompt}`} className={styles.followItem}>
              <p className={styles.followPrompt}>{followUp.prompt}</p>
              <p className={styles.muted}>{followUp.reason}</p>
              <div className={styles.actions}>
                {test ? (
                  <Link to={test.to} className="rc-btn rc-btn--secondary rc-btn--sm">
                    {test.label}
                  </Link>
                ) : (
                  <Button size="sm" onClick={onCloseUp}>
                    Take a close-up
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function PathwayCard({ scan }: { scan: ScanResult }) {
  const hazards = scan.hazards
  const hazardList = hazards.length > 0 && (
    <ul className={styles.plainList}>
      {hazards.map((hazard) => (
        <li key={hazard.kind}>
          <strong>{hazardLabel(hazard.kind)}:</strong> {hazard.note}
        </li>
      ))}
    </ul>
  )

  if (scan.pathway === 'collect') {
    return (
      <Card className={styles.stack}>
        <h3>Next step</h3>
        <Callout tone={hazards.length > 0 ? 'danger' : 'warn'} title="Don't open it">
          <p>{scan.pathway_note}</p>
          {hazardList}
        </Callout>
        <div className={styles.actions}>
          <Link to="/city?layer=leftovers" className="rc-btn rc-btn--primary">
            Find where to drop it off
          </Link>
        </div>
      </Card>
    )
  }

  return (
    <Card className={cx(styles.stack, styles.nextCard)}>
      <h3>Next step</h3>
      <p>{scan.pathway_note}</p>
      {hazardList && (
        <Callout tone="warn" title="Handle with care">
          {hazardList}
        </Callout>
      )}
      <div className={styles.actions}>
        <Link to="/test" className="rc-btn rc-btn--primary rc-btn--lg">
          Test this device <InterfaceIcon name="arrow" size={19} />
        </Link>
      </div>
    </Card>
  )
}
