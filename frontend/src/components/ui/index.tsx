// Shared UI primitives. Styling lives in src/styles/ui.css (.rc-* classes).
// Features compose these; they do not restyle them.
import { useId, useState } from 'react'
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEvent, ReactNode } from 'react'
import type { InventoryStatus, Verification } from '../../api/types'

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

// ------------------------------------------------------------------ Button

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'signal' | 'danger'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md' | 'lg'
  block?: boolean
}

export function Button({ variant = 'secondary', size = 'md', block, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx('rc-btn', `rc-btn--${variant}`, size !== 'md' && `rc-btn--${size}`, block && 'rc-btn--block', className)}
      {...rest}
    />
  )
}

// ------------------------------------------------------------------- Badge

export type BadgeTone =
  | 'neutral'
  | 'ok'
  | 'warn'
  | 'bad'
  | 'verified'
  | 'unverified'
  | 'measured'
  | 'approx'
  | 'sample'
  | 'potential'
  | 'signal'
  | 'info'

export function Badge({
  tone = 'neutral',
  dot,
  children,
  title,
}: {
  tone?: BadgeTone
  dot?: boolean
  children: ReactNode
  title?: string
}) {
  return (
    <span className={cx('rc-badge', `rc-badge--${tone}`)} title={title}>
      {dot && <span className="rc-badge__dot" aria-hidden="true" />}
      {children}
    </span>
  )
}

/** Measured by the user vs approximate donor geometry. */
export function ProvenanceBadge({ kind }: { kind: 'measured' | 'approximate' }) {
  return kind === 'measured' ? (
    <Badge tone="measured" dot title="You measured this on your own device">
      Measured
    </Badge>
  ) : (
    <Badge tone="approx" title="Typical value for this kind of device. Measure yours to replace it.">
      Approximate
    </Badge>
  )
}

/** Source verification for a venue fact. Links to the source when there is one. */
export function SourceBadge({ verification }: { verification: Verification }) {
  if (verification.status === 'verified' && verification.source_url) {
    return (
      <a href={verification.source_url} target="_blank" rel="noreferrer" title={verification.source_title ?? undefined}>
        <Badge tone="verified" dot>
          Source checked{verification.checked ? ` ${verification.checked}` : ''}
        </Badge>
      </a>
    )
  }
  return (
    <Badge tone="unverified" title={verification.note ?? 'Not confirmed by a source. Call ahead.'}>
      Unverified: call ahead
    </Badge>
  )
}

const STATUS_LABEL: Record<InventoryStatus | 'missing', string> = {
  working: 'Tested: works',
  untested: 'Not tested yet',
  faulty: 'Failed test',
  partial: 'Partly works',
  missing: 'Not in inventory',
}
const STATUS_TONE: Record<InventoryStatus | 'missing', BadgeTone> = {
  working: 'ok',
  untested: 'neutral',
  faulty: 'bad',
  partial: 'warn',
  missing: 'warn',
}

export function StatusBadge({ status }: { status: InventoryStatus | 'missing' }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Badge>
  )
}

// -------------------------------------------------------------------- Card

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  pad?: boolean
  selected?: boolean
  bench?: boolean
}

export function Card({ pad = true, selected, bench, className, ...rest }: CardProps) {
  return (
    <div
      className={cx('rc-card', pad && 'rc-card--pad', selected && 'rc-card--selected', bench && 'rc-card--bench', className)}
      {...rest}
    />
  )
}

// -------------------------------------------------------------- PageHeader

export function PageHeader({
  eyebrow,
  title,
  lede,
  actions,
}: {
  eyebrow?: string
  title: ReactNode
  lede?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="rc-pagehead">
      {eyebrow && <p className="rc-pagehead__eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {lede && <p className="rc-pagehead__lede">{lede}</p>}
      {actions && <div className="rc-pagehead__actions">{actions}</div>}
    </header>
  )
}

// ----------------------------------------------------------------- Callout

const CALLOUT_ICON = { info: 'i', ok: '✓', warn: '!', danger: '!!', sample: 'S' } as const

export function Callout({
  tone = 'info',
  title,
  children,
}: {
  tone?: keyof typeof CALLOUT_ICON
  title?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className={cx('rc-callout', `rc-callout--${tone}`)} role={tone === 'danger' ? 'alert' : undefined}>
      <span className="rc-callout__icon" aria-hidden="true">
        {CALLOUT_ICON[tone]}
      </span>
      <div>
        {title && <p className="rc-callout__title">{title}</p>}
        {children}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Toggle

export function Toggle({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode
  description?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="rc-toggle">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="rc-toggle__label">{label}</span>
      {description && <span className="rc-toggle__desc">{description}</span>}
    </label>
  )
}

// -------------------------------------------------------------------- Tabs

export function Tabs<T extends string>({
  value,
  onChange,
  options,
  label,
  bench,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: ReactNode }>
  label: string
  bench?: boolean
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const i = options.findIndex((o) => o.value === value)
    const next = options[(i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length]
    onChange(next.value)
    e.preventDefault()
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[options.indexOf(next)]?.focus()
  }
  return (
    <div className={cx('rc-tabs', bench && 'rc-tabs--bench')} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          className="rc-tabs__tab"
          aria-selected={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------- NumberField

/** Numeric input that lets people type freely and only reports valid, in-range values. */
export function NumberField({
  label,
  value,
  onChange,
  unit = 'mm',
  min,
  max,
  step = 0.5,
  help,
  provenance,
  onFocus,
}: {
  label: ReactNode
  value: number
  onChange: (value: number) => void
  unit?: string
  min?: number
  max?: number
  step?: number
  help?: ReactNode
  provenance?: 'measured' | 'approximate'
  onFocus?: () => void
}) {
  const id = useId()
  // While editing, show what the user typed; otherwise always show the committed value.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? String(value)

  const parsed = Number(text.replace(',', '.'))
  const valid =
    text.trim() !== '' && Number.isFinite(parsed) && (min === undefined || parsed >= min) && (max === undefined || parsed <= max)

  return (
    <div
      className={cx(
        'rc-field',
        provenance === 'approximate' && 'rc-field--approx',
        provenance === 'measured' && 'rc-field--measured',
        !valid && 'rc-field--invalid',
      )}
    >
      <div className="rc-field__top">
        <label className="rc-field__label" htmlFor={id}>
          {label}
        </label>
        {provenance && <ProvenanceBadge kind={provenance} />}
      </div>
      <div className="rc-field__control">
        <input
          id={id}
          inputMode="decimal"
          value={text}
          aria-invalid={!valid}
          aria-describedby={help ? `${id}-help` : undefined}
          onFocus={() => {
            setDraft(String(value))
            onFocus?.()
          }}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value)
            const n = Number(e.target.value.replace(',', '.'))
            if (e.target.value.trim() !== '' && Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) {
              onChange(n)
            }
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? step * 10 : step)
            const next = Math.round((value + delta) * 100) / 100
            if ((min === undefined || next >= min) && (max === undefined || next <= max)) {
              setDraft(String(next))
              onChange(next)
            }
          }}
        />
        <span className="rc-field__unit">{unit}</span>
      </div>
      {!valid && (
        <p className="rc-field__help" style={{ color: 'var(--rc-bad)' }}>
          Enter a number{min !== undefined && max !== undefined ? ` from ${min} to ${max}` : ''}.
        </p>
      )}
      {help && (
        <p className="rc-field__help" id={`${id}-help`}>
          {help}
        </p>
      )}
    </div>
  )
}

// ----------------------------------------------------------------- Spinner

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="rc-spinner" role="status" aria-label={label} />
}

// -------------------------------------------------------------- EmptyState

export function EmptyState({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rc-empty">
      <h3>{title}</h3>
      {children}
      {action}
    </div>
  )
}

export function TraceDivider() {
  return <div className="rc-trace" aria-hidden="true" />
}
