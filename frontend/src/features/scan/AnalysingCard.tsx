import { useEffect, useRef, useState } from 'react'
import { Button, Card, Spinner } from '../../components/ui'
import styles from './ScanPage.module.css'

export interface ScanJob {
  id: number
  startedAt: number
  /** e.g. "Looking for parts…" */
  label: string
  /** The photo being scanned, shown while the AI reads it. */
  photo: Blob | null
}

/** Shown while a scan request is in flight; Cancel drops the result when it arrives. */
export default function AnalysingCard({ job, onCancel }: { job: ScanJob; onCancel: () => void }) {
  const [elapsed, setElapsed] = useState(0)
  const previewRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - job.startedAt) / 1000)), 250)
    return () => window.clearInterval(timer)
  }, [job.startedAt])

  useEffect(() => {
    const preview = previewRef.current
    if (!preview || !job.photo) return
    const url = URL.createObjectURL(job.photo)
    preview.src = url
    return () => URL.revokeObjectURL(url)
  }, [job.photo])

  return (
    <section aria-label="Scanning" aria-busy="true">
      <Card className={styles.analysing}>
        {job.photo && (
          <div className={styles.analysingPhoto}>
            <img ref={previewRef} alt="The photo being scanned" />
            <span className={styles.scanLine} aria-hidden="true" />
          </div>
        )}
        <div className={styles.stack}>
          <p className={styles.analysingTitle}>
            <Spinner label="Scanning" /> {job.label}{' '}
            <span className={`rc-mono ${styles.elapsed}`}>{elapsed} s</span>
          </p>
          <p className={styles.muted}>
            {elapsed >= 20
              ? 'This is taking longer than usual. Keep waiting, or cancel and use the sample scan.'
              : job.photo
                ? 'The AI is reading your photo. This usually takes 5 to 20 seconds.'
                : 'This should only take a moment.'}
          </p>
          <div className={styles.actions}>
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </div>
      </Card>
    </section>
  )
}
