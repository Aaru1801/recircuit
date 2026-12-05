import { useRef, useState } from 'react'
import { api } from '../../api/client'
import type { ScanResult } from '../../api/types'
import { Button, Callout } from '../../components/ui'
import { useSession } from '../../state/store'
import AnalysingCard from './AnalysingCard'
import type { ScanJob } from './AnalysingCard'
import CaptureCard from './CaptureCard'
import ScanResultView from './ScanResultView'
import styles from './ScanPage.module.css'
import { errorMessage } from './util'

const CLOSE_UP_HINT = 'close-up of the label'

interface Failure {
  title: string
  message: string
  retry: (() => void) | null
}

export default function ScanPage() {
  const scan = useSession((s) => s.scan)
  // A stored scan shows its result; "New scan" or "Take a close-up" reopen capture.
  const [capturing, setCapturing] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const [job, setJob] = useState<ScanJob | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const latestJob = useRef(0)

  const adopt = (result: ScanResult) => {
    const session = useSession.getState()
    if (session.scan?.scan_id !== result.scan_id) {
      // Test results belong to the device that was scanned; a new scan starts them over.
      session.setScrollTest(null)
      session.setButtonTest(null)
    }
    session.setScan(result)
    setCapturing(false)
    setHint(null)
    setFailure(null)
  }

  const run = async (
    label: string,
    photo: Blob | null,
    request: () => Promise<ScanResult>,
    failTitle: string,
    retry: () => void,
  ) => {
    const id = latestJob.current + 1
    latestJob.current = id
    window.scrollTo(0, 0)
    setFailure(null)
    setJob({ id, startedAt: Date.now(), label, photo })
    try {
      const result = await request()
      if (latestJob.current === id) adopt(result)
    } catch (err) {
      if (latestJob.current === id) setFailure({ title: failTitle, message: errorMessage(err), retry })
    } finally {
      if (latestJob.current === id) setJob(null)
    }
  }

  const scanPhoto = (photo: Blob, photoHint: string | null) =>
    run(
      'Looking for parts…',
      photo,
      () => api.scanImage(photo, photoHint ?? undefined),
      "We couldn't scan that photo",
      () => scanPhoto(photo, photoHint),
    )

  const loadSample = () =>
    run('Loading the sample scan…', null, () => api.sampleScan(), "The sample scan didn't load", loadSample)

  const cancel = () => {
    latestJob.current += 1
    setJob(null)
  }

  const showResult = scan !== null && !capturing

  return (
    <main className="rc-page">
      <div className={styles.page}>
        {failure && !job && (
          <Callout tone="danger" title={failure.title}>
            <p>{failure.message} Try again, choose another photo, or use the sample scan.</p>
            <div className={styles.actions}>
              {failure.retry && (
                <Button size="sm" onClick={failure.retry}>
                  Try again
                </Button>
              )}
              <Button size="sm" onClick={loadSample}>
                Try the sample scan
              </Button>
            </div>
          </Callout>
        )}

        {job ? (
          <section className={styles.capturePanel} aria-labelledby="scanning-title">
            <h1 id="scanning-title">Scan a device</h1>
            <AnalysingCard key={job.id} job={job} onCancel={cancel} />
          </section>
        ) : showResult ? (
          <ScanResultView
            key={scan.scan_id}
            scan={scan}
            onCloseUp={() => {
              window.scrollTo(0, 0)
              setFailure(null)
              setHint(CLOSE_UP_HINT)
              setCapturing(true)
            }}
            onNewScan={() => {
              setHint(null)
              setFailure(null)
              setCapturing(true)
            }}
            onUseSample={loadSample}
            onIdentified={adopt}
          />
        ) : (
          <CaptureCard
            hint={hint}
            onPhoto={(photo) => scanPhoto(photo, hint)}
            onSample={loadSample}
            onCancel={
              scan
                ? () => {
                    setHint(null)
                    setFailure(null)
                    setCapturing(false)
                  }
                : undefined
            }
          />
        )}
      </div>
    </main>
  )
}
