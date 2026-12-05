import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, saveBlob } from '../../api/client'
import type { CradleDefaults, CradleDerived, CradleNumericKey, CradleParams, FieldGuide } from '../../api/types'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Badge, Button, Callout, Card, NumberField, PageHeader, Spinner, Tabs, Toggle } from '../../components/ui'
import { useSession } from '../../state/store'
import { formatCad } from '../build/format'
import { MeasureDiagram } from './MeasureDiagram'
import { WorkbenchCanvas } from './WorkbenchCanvas'
import {
  PART_IDS,
  PART_INFO,
  STEPS,
  SUGGESTED_EXTRA_WIDTH,
  estimateDims,
  fitSampleMinutes,
  followsSuggestedWidth,
  formatMinutes,
  mm,
  sceneLayout,
} from './model'
import type { PartId, SceneDims, ViewMode } from './model'
import { describeError, useCradleMesh } from './useCradleMesh'
import styles from './Workbench.module.css'

type Panel = 'assemble' | 'measure' | 'export'
type File = 'fit_sample' | 'full' | 'cardboard'

const PANELS: Array<{ value: Panel; label: string }> = [
  { value: 'assemble', label: 'Assemble' },
  { value: 'measure', label: 'Make the cradle' },
  { value: 'export', label: 'Export' },
]

interface AssemblyProps {
  step: number | null
  onStep: (step: number | null) => void
  visibleParts: PartId[]
  selected: PartId | null
  onSelect: (part: PartId | null) => void
  passedScrollTest: boolean
  mountTabs: boolean
}

function AssemblyPanel({ step, onStep, visibleParts, selected, onSelect, passedScrollTest, mountTabs }: AssemblyProps) {
  const current = step === null ? null : STEPS[step - 1]
  const needsTest = current?.n === 1 && !passedScrollTest
  return (
    <div className={styles.stack}>
      <div className={styles.panelIntro}>
        <h2>Assembly guide</h2>
        <p>Follow the model as the cradle fits over the mouse you recovered.</p>
      </div>
      <div className={styles.stepCard}>
        {current ? (
          <>
            <p className={styles.label}>Step {current.n} of {STEPS.length}</p>
            <h3>{current.title}</h3>
            {needsTest ? (
              <p>Use the <Link to="/test">scroll test</Link> to check the wheel. Once it works, unplug the mouse and wipe its shell.</p>
            ) : (
              <p>{current.instruction(mountTabs)}</p>
            )}
            {current.fits && (
              <p className={styles.fit}><InterfaceIcon name="check" size={15} /><span>{current.fits}</span></p>
            )}
            <label className={styles.slider}>
              <span className="rc-visually-hidden">Assembly step</span>
              <input type="range" min="1" max={STEPS.length} value={current.n} onChange={(e) => onStep(Number(e.target.value))} aria-valuetext={current.title} />
            </label>
            <div className={styles.stepActions}>
              <Button size="sm" onClick={() => onStep(current.n === 1 ? null : current.n - 1)}>
                {current.n === 1 ? 'Overview' : 'Back'}
              </Button>
              <Button size="sm" variant="primary" onClick={() => onStep(current.n === STEPS.length ? null : current.n + 1)}>
                {current.n === STEPS.length ? 'Finish' : 'Next step'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <h3>From mouse to dial</h3>
            <p>{STEPS.length} steps, from testing the mouse to trying the finished dial on the city map.</p>
            <Button size="sm" variant="primary" onClick={() => onStep(1)}>
              Start assembly <InterfaceIcon name="arrow" size={15} />
            </Button>
          </>
        )}
      </div>
      <section className={styles.parts} aria-labelledby="workbench-parts-title">
        <h3 id="workbench-parts-title">Parts in this view</h3>
        <ul>
          {visibleParts.map((id) => (
            <li key={id}>
              <button type="button" aria-pressed={selected === id} onClick={() => onSelect(selected === id ? null : id)}>
                <span className={styles.partGlyph}><InterfaceIcon name={id === 'mouse' ? 'mouse' : 'build'} size={16} /></span>
                <span>{PART_INFO[id].name}</span>
                <span className={styles.partIndicator} aria-hidden="true" />
              </button>
              {selected === id && <p>{PART_INFO[id].detail}</p>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

interface MeasureProps {
  defaults: CradleDefaults
  params: CradleParams
  dims: SceneDims
  field: FieldGuide | null
  measured: CradleNumericKey[]
  onField: (field: FieldGuide) => void
  onNumber: (field: FieldGuide, value: number) => void
  onTabs: (mountTabs: boolean) => void
}

function MeasurePanel({ defaults, params, dims, field, measured, onField, onNumber, onTabs }: MeasureProps) {
  const donorFields = defaults.fields.filter((item) => item.group === 'measured')
  const renderFields = (fields: FieldGuide[]) =>
    fields.map((item) => (
      <NumberField
        key={item.key}
        label={item.label}
        value={params[item.key]}
        onChange={(value) => onNumber(item, value)}
        onFocus={() => onField(item)}
        unit={item.unit}
        min={item.min}
        max={item.max}
        step={item.step}
        help={item.group === 'measured' ? undefined : item.help}
        provenance={item.group === 'measured' ? (measured.includes(item.key) ? 'measured' : 'approximate') : undefined}
      />
    ))

  return (
    <div className={styles.stack}>
      <div className={styles.panelIntro}>
        <h2>Fit the cradle</h2>
        <p>Replace the approximate values with measurements from your mouse.</p>
      </div>
      <figure className={styles.measureFigure}>
        <MeasureDiagram params={params} dims={dims} field={field} />
        <figcaption>{field ? (field.how_to_measure ?? field.help) : 'Select a measurement to see where to take it.'}</figcaption>
      </figure>
      <section className={styles.stack} aria-labelledby="workbench-measurements-title">
        <div className={styles.measureHead}>
          <h3 id="workbench-measurements-title">Mouse measurements</h3>
          <Badge tone={measured.length === donorFields.length ? 'measured' : 'approx'}>
            {measured.length}/{donorFields.length} measured
          </Badge>
        </div>
        <div className={styles.fields}>{renderFields(donorFields)}</div>
      </section>
      <details className={styles.adjustments}>
        <summary>Cradle design</summary>
        <div className={styles.fields}>
          {renderFields(defaults.fields.filter((item) => item.group === 'design'))}
        </div>
      </details>
      <details className={styles.adjustments}>
        <summary>Advanced settings</summary>
        <div className={styles.fields}>
          {renderFields(defaults.fields.filter((item) => item.group === 'advanced'))}
          <Toggle label="Include screw tabs" checked={params.mount_tabs} onChange={onTabs} />
        </div>
      </details>
    </div>
  )
}

const FILES: Array<{ id: File; name: string; format: string; detail: string }> = [
  { id: 'fit_sample', name: 'Fit sample', format: 'STL', detail: 'Print the front slice to check the wheel and cable clearances.' },
  { id: 'full', name: 'Full cradle', format: 'STL', detail: 'Print the complete cradle deck-down, with no supports.' },
  { id: 'cardboard', name: 'Cardboard template', format: 'SVG', detail: 'Print the template at 100% scale, then cut and fold a spare cereal box along the marked lines.' },
]

function ExportPanel({
  params,
  derived,
  approximateCount,
}: {
  params: CradleParams
  derived: CradleDerived | null
  approximateCount: number
}) {
  const fitSampleChecked = useSession((s) => s.fitSampleChecked)
  const setFitSampleChecked = useSession((s) => s.setFitSampleChecked)
  const housing = useSession((s) => s.housing)
  const setHousing = useSession((s) => s.setHousing)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function download(id: File) {
    setFile(id)
    setError(null)
    try {
      const attachment = id === 'cardboard'
        ? await api.cradleTemplateSvg(params)
        : await api.cradleStl(params, id)
      saveBlob(attachment.blob, attachment.filename)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setFile(null)
    }
  }

  return (
    <div className={styles.stack}>
      <div className={styles.panelIntro}>
        <h2>Make your housing</h2>
        <p>Download the cradle sized to the measurements on this workbench.</p>
      </div>
      {approximateCount > 0 && <Callout tone="warn">Check the approximate measurements against your mouse before making the housing.</Callout>}
      {error && <Callout tone="danger" title="Couldn’t download the file">{error}</Callout>}
      <ul className={styles.exportList}>
        {FILES.map((item) => (
          <li key={item.id}>
            <div className={styles.downloadHead}>
              <h3>{item.name}</h3>
              <Badge>{item.format}</Badge>
            </div>
            <p>{item.detail}</p>
            {derived && item.id === 'fit_sample' && <p className={styles.estimate}>About {formatMinutes(fitSampleMinutes(derived))} to print</p>}
            {derived && item.id === 'full' && (
              <p className={styles.estimate}>
                About {formatMinutes(derived.est_print_minutes)} to print · {derived.filament_grams} g of filament
                {' '}({formatCad(derived.filament_cost_cad, derived.filament_cost_cad)} estimated)
              </p>
            )}
            {item.id === 'cardboard' && (
              <p className={styles.estimate}>CA$0 in added housing materials if you have a box and glue or tape on hand.</p>
            )}
            <Button size="sm" variant={item.id === 'fit_sample' ? 'primary' : 'secondary'} disabled={!derived || file !== null} onClick={() => void download(item.id)}>
              {file === item.id ? 'Preparing…' : `Download ${item.format}`}
              <span className="rc-visually-hidden"> for {item.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Toggle label="My fit sample passed" checked={fitSampleChecked} onChange={setFitSampleChecked} />
      <fieldset className={styles.housing}>
        <legend>Housing I’m using</legend>
        <label><input type="radio" name="workbench-housing" checked={housing === 'printed'} onChange={() => setHousing('printed')} />3D printed</label>
        <label><input type="radio" name="workbench-housing" checked={housing === 'cardboard'} onChange={() => setHousing('cardboard')} />Cardboard</label>
      </fieldset>
      <Link className="rc-btn rc-btn--secondary" to="/city">Explore the city map <InterfaceIcon name="arrow" size={17} /></Link>
    </div>
  )
}

function Workbench({ defaults, params }: { defaults: CradleDefaults; params: CradleParams }) {
  const setParams = useSession((s) => s.setCradleParams)
  const setDerived = useSession((s) => s.setCradleDerived)
  const setFitSampleChecked = useSession((s) => s.setFitSampleChecked)
  const measured = useSession((s) => s.measuredFields)
  const passedScrollTest = useSession((s) => Boolean(s.scrollTest?.passed))
  const [panel, setPanel] = useState<Panel>('assemble')
  const [view, setView] = useState<ViewMode>('finished')
  const [exploded, setExploded] = useState(false)
  const [explodeAmount, setExplodeAmount] = useState(0.5)
  const [step, setStep] = useState<number | null>(null)
  const [selected, setSelected] = useState<PartId | null>(null)
  const [field, setField] = useState<FieldGuide | null>(null)

  const { mesh, geometry, loading, error, retry } = useCradleMesh(params, 'full', setDerived)
  const derived = loading || error ? null : mesh?.derived ?? null
  const dims = derived ?? estimateDims(params)
  const sceneStep = panel === 'assemble' ? step : null
  const scene = sceneLayout({ view, step: sceneStep, explode: 0, params, dims })
  const visibleParts = PART_IDS.filter((id) => scene.parts[id].pose.visible)
  const activeField = panel === 'measure' ? field : null
  const partNotes: Record<PartId, string> = {
    mouse: 'Recovered assembly',
    wheel: passedScrollTest ? 'Scroll test passed' : 'Scroll test pending',
    cable: 'Recovered',
    plug: 'Recovered',
    cradle: 'Custom housing',
    feet: 'Added grip',
  }

  function changeView(next: ViewMode) {
    setView(next)
    setStep(null)
    setSelected(null)
  }

  function showStep(next: number | null) {
    setStep(next)
    setView('finished')
    setExploded(false)
    setSelected(null)
  }

  function changePanel(next: Panel) {
    setPanel(next)
    setSelected(null)
    if (next === 'measure') setView('finished')
  }

  function updateParams(next: CradleParams, measuredKey?: CradleNumericKey) {
    if (JSON.stringify(next) !== JSON.stringify(params)) {
      setDerived(null)
      setFitSampleChecked(false)
    }
    setParams(next, measuredKey)
  }

  function setNumber(item: FieldGuide, value: number) {
    const next = { ...params, [item.key]: value }
    if (item.key === 'mouse_width' && followsSuggestedWidth(params)) {
      next.cradle_width = Math.round((value + SUGGESTED_EXTRA_WIDTH) * 100) / 100
    }
    updateParams(next, item.group === 'measured' ? item.key : undefined)
  }

  return (
    <div className={styles.layout}>
      <div className={styles.preview}>
        <WorkbenchCanvas
          params={params}
          dims={dims}
          cradle={geometry}
          view={view}
          step={sceneStep}
          selected={selected}
          onSelect={setSelected}
          focusField={activeField?.key ?? null}
          focusLabel={activeField ? `${activeField.label} · ${mm(params[activeField.key])}` : null}
          cradleSeeThrough={activeField?.group === 'measured'}
          partNotes={partNotes}
          onViewChange={changeView}
          exploded={exploded}
          onExplodedChange={setExploded}
          explodeAmount={explodeAmount}
          onExplodeAmountChange={setExplodeAmount}
          busy={loading ? geometry ? 'updating' : 'building' : null}
        />
        {!loading && error && (
          <Callout tone="danger" title="Couldn’t update the cradle">
            <p>{error}</p>
            <Button size="sm" onClick={retry}>Try again</Button>
          </Callout>
        )}
        {derived && (
          <Card className={styles.dimensions}>
            <div><span>Cradle length</span><strong>{mm(derived.outer_length)}</strong></div>
            <div><span>Cradle width</span><strong>{mm(derived.outer_width)}</strong></div>
            <div><span>Cradle height</span><strong>{mm(derived.outer_height)}</strong></div>
          </Card>
        )}
        {derived && mesh?.warnings.map((warning) => <Callout key={warning} tone="warn">{warning}</Callout>)}
      </div>
      <Card pad={false} className={styles.panel}>
        <div className={styles.panelNav}>
          <Tabs label="Workbench tools" value={panel} onChange={changePanel} options={PANELS} />
        </div>
        <div className={styles.panelBody}>
          {panel === 'assemble' && (
            <AssemblyPanel
              step={step}
              onStep={showStep}
              visibleParts={visibleParts}
              selected={selected}
              onSelect={setSelected}
              passedScrollTest={passedScrollTest}
              mountTabs={params.mount_tabs}
            />
          )}
          {panel === 'measure' && (
            <MeasurePanel
              defaults={defaults}
              params={params}
              dims={dims}
              field={field}
              measured={measured}
              onField={setField}
              onNumber={setNumber}
              onTabs={(mount_tabs) => updateParams({ ...params, mount_tabs })}
            />
          )}
          {panel === 'export' && <ExportPanel params={params} derived={derived} approximateCount={defaults.fields.filter((item) => item.group === 'measured').length - measured.length} />}
        </div>
      </Card>
    </div>
  )
}

export default function WorkbenchPage() {
  const params = useSession((s) => s.cradleParams)
  const [attempt, setAttempt] = useState(0)
  const [defaults, setDefaults] = useState<CradleDefaults | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    api.cradleDefaults().then(
      (data) => {
        if (!active) return
        const state = useSession.getState()
        if (!state.cradleParams) state.setCradleParams(data.params)
        setDefaults(data)
      },
      (err: unknown) => {
        if (active) setError(describeError(err))
      },
    )
    return () => { active = false }
  }, [attempt])

  return (
    <main className="rc-page">
      <PageHeader
        eyebrow="Workbench"
        title="Build a city-map dial."
        lede="Turn one intact wired mouse into a dial for the Oakville map. The cradle fits over the shell without soldering or device programming."
      />
      {defaults && params ? (
        <Workbench defaults={defaults} params={params} />
      ) : error ? (
        <Callout tone="danger" title="Couldn’t open the workbench">
          <p>{error}</p>
          <Button size="sm" onClick={() => {
            setError(null)
            setAttempt((n) => n + 1)
          }}>Try again</Button>
        </Callout>
      ) : (
        <Card className={styles.loading} role="status"><Spinner label="Loading the workbench" /> Opening the workbench…</Card>
      )}
    </main>
  )
}
