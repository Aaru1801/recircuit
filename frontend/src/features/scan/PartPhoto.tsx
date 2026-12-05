import { useEffect, useRef, useState } from 'react'
import type { Box, ScanResult } from '../../api/types'
import styles from './ScanPage.module.css'
import { cx } from './util'

const pct = (value: number) => `${Math.max(0, Math.min(1, value)) * 100}%`

const PIN_GAP = 40
const PIN_INSET = 18
const PIN_DIRECTIONS = [[1, 0], [0, -1], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]

/** Spread nearby markers just enough to leave each target clickable. */
function positionPins(boxes: Box[], width: number, height: number) {
  const placed: Array<{ x: number; y: number }> = []
  const inside = (value: number, size: number) => {
    const inset = Math.min(PIN_INSET, size / 2)
    return Math.max(inset, Math.min(size - inset, value))
  }

  return boxes.map((box) => {
    const anchorX = (box.x + box.w / 2) * width
    const anchorY = (box.y + box.h / 2) * height
    const candidates = [[0, 0], ...[1, 2, 3].flatMap((ring) => PIN_DIRECTIONS.map(([dx, dy]) => [dx * ring, dy * ring]))]
    const positions = candidates.map(([dx, dy]) => ({
      x: inside(anchorX + dx * PIN_GAP, width),
      y: inside(anchorY + dy * PIN_GAP, height),
    }))
    const pin = positions.find(({ x, y }) =>
      placed.every((other) => Math.hypot(x - other.x, y - other.y) >= PIN_GAP)
    ) ?? positions[0]
    placed.push(pin)
    const dx = anchorX - pin.x
    const dy = anchorY - pin.y
    return { ...pin, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) }
  })
}

/** The scanned photo with a numbered pin and box outline for every located part. */
export default function PartPhoto({
  scan,
  selectedId,
  onSelect,
  showMarkers = true,
}: {
  scan: ScanResult
  selectedId: string | null
  onSelect: (id: string | null) => void
  showMarkers?: boolean
}) {
  // The image's own size wins once loaded, so the frame never distorts the photo.
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const photoRef = useRef<HTMLDivElement>(null)
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null)

  useEffect(() => {
    const photo = photoRef.current
    if (!showMarkers || !photo) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setFrame({ width, height })
    })
    observer.observe(photo)
    return () => observer.disconnect()
  }, [showMarkers])

  const w = natural?.w ?? (scan.image_width > 0 ? scan.image_width : 4)
  const h = natural?.h ?? (scan.image_height > 0 ? scan.image_height : 3)

  const markers = showMarkers
    ? scan.visible_components.flatMap((part) => (part.box ? [{ part, box: part.box }] : []))
    : []
  const pins = frame ? positionPins(markers.map(({ box }) => box), frame.width, frame.height) : []
  const hasSelection = markers.some((m) => m.part.id === selectedId)

  return (
    <figure className={styles.photoFigure}>
      <div
        ref={photoRef}
        className={cx(styles.photo, hasSelection && styles.photoHasSelection)}
        style={{ aspectRatio: `${w} / ${h}`, width: `min(100%, calc(68vh * ${w / h}))` }}
        onClick={() => onSelect(null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && selectedId) {
            e.stopPropagation()
            onSelect(null)
          }
        }}
      >
        <img
          src={scan.image_url}
          alt={scan.source === 'sample' ? `Rendered sample of a ${scan.item.label.toLowerCase()}` : scan.item.label}
          onLoad={(e) => {
            const img = e.currentTarget
            if (img.naturalWidth > 0 && img.naturalHeight > 0) setNatural({ w: img.naturalWidth, h: img.naturalHeight })
          }}
        />
        {markers.map(({ part, box }, i) => {
          const selected = part.id === selectedId
          const pin = pins[i]
          return (
            <div key={part.id} className={cx(styles.marker, selected && styles.markerSelected)}>
              {pin && pin.length > 4 && (
                <span
                  className={styles.pinLeader}
                  style={{ left: pin.x, top: pin.y, width: pin.length, transform: `rotate(${pin.angle}rad)` }}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                className={styles.pin}
                style={{ left: pin?.x ?? pct(box.x + box.w / 2), top: pin?.y ?? pct(box.y + box.h / 2) }}
                aria-label={part.label}
                aria-pressed={selected}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(selected ? null : part.id)
                }}
              >
                {i + 1}
              </button>
              <span
                className={styles.outline}
                style={{ left: pct(box.x), top: pct(box.y), width: pct(Math.min(box.w, 1 - box.x)), height: pct(Math.min(box.h, 1 - box.y)) }}
                aria-hidden="true"
              >
                <span className={styles.outlineTag}>{part.label}</span>
              </span>
            </div>
          )
        })}
      </div>
      {scan.source === 'sample' && <figcaption className={styles.photoCaption}>Rendered sample image</figcaption>}
    </figure>
  )
}
