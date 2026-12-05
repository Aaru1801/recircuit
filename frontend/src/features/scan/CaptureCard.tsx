import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Link } from 'react-router'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Button, Callout, Card, Spinner } from '../../components/ui'
import styles from './ScanPage.module.css'

interface Problem {
  title: string
  message: string
}

const NO_CAMERA_API: Problem = {
  title: "The camera isn't available on this page",
  message:
    'Browsers only allow the camera on secure (https) pages or on this computer. Use "Upload a photo" instead: on a phone it opens the camera.',
}

function cameraProblem(err: unknown): Problem {
  const name = typeof err === 'object' && err !== null && 'name' in err ? String(err.name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return {
        title: 'Camera access was blocked',
        message: 'Allow the camera for this site in your browser settings, or use "Upload a photo": on a phone it opens the camera.',
      }
    case 'NotFoundError':
    case 'OverconstrainedError':
      return { title: 'No camera found', message: 'Use "Upload a photo" instead.' }
    case 'NotReadableError':
    case 'AbortError':
      return {
        title: 'The camera is busy',
        message: 'Another app may be using it. Close that app and try again, or use "Upload a photo".',
      }
    default:
      return { title: "The camera didn't start", message: 'Use "Upload a photo" instead: on a phone it opens the camera.' }
  }
}

function stopStream(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop()
}

/** Live rear-camera preview. The stream stops whenever this unmounts. */
function CameraView({
  onCapture,
  onClose,
  onProblem,
}: {
  onCapture: (photo: Blob) => void
  onClose: () => void
  onProblem: (problem: Problem) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const report = useEffectEvent(onProblem)

  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media?.getUserMedia) {
      report(NO_CAMERA_API)
      return
    }
    let cancelled = false
    let stream: MediaStream | null = null
    media
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((s) => {
        if (cancelled) {
          stopStream(s)
          return
        }
        stream = s
        // Ask the same camera for a sharper frame; labels need the detail. Ignored where unsupported.
        s.getVideoTracks()[0]
          ?.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 } })
          .catch(() => undefined)
        const video = videoRef.current
        if (video) {
          video.srcObject = s
          video.play().catch(() => undefined)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) report(cameraProblem(err))
      })
    return () => {
      cancelled = true
      if (stream) stopStream(stream)
    }
  }, [])

  const capture = () => {
    const video = videoRef.current
    if (!video || video.videoWidth === 0) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const context = canvas.getContext('2d')
    if (!context) {
      onProblem({ title: "The photo couldn't be captured", message: 'Use "Upload a photo" instead.' })
      return
    }
    context.drawImage(video, 0, 0)
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(blob)
        else onProblem({ title: "The photo couldn't be captured", message: 'Try again, or use "Upload a photo".' })
      },
      'image/jpeg',
      0.9,
    )
  }

  return (
    <div className={styles.camera}>
      <div className={styles.viewfinder}>
        <video
          ref={videoRef}
          className={styles.video}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={() => setReady(true)}
          aria-label="Live camera view"
        />
        <span className={styles.frameGuide} aria-hidden="true" />
        {!ready && (
          <p className={styles.cameraStatus}>
            <Spinner label="Starting the camera" /> Starting the camera…
          </p>
        )}
      </div>
      <div className={styles.actions}>
        <Button variant="primary" size="lg" onClick={capture} disabled={!ready}>
          Capture
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Close camera
        </Button>
      </div>
    </div>
  )
}

const outcomes = [
  {
    to: '/test',
    icon: 'test',
    title: 'Check what works',
    description: 'Test the scroll wheel and save the working parts.',
  },
  {
    to: '/build',
    icon: 'build',
    title: 'Build something new',
    description: 'Find a project and make a custom mount for your parts.',
  },
  {
    to: '/city',
    icon: 'city',
    title: 'Find a local use',
    description: 'Explore Oakville and see where your build could help.',
  },
] as const

function SamplePreview({ onSample }: { onSample: () => void }) {
  return (
    <div className={styles.sampleCard}>
      <div className={styles.sampleImage}>
        <img src="/sample-mouse.webp" width="960" height="720" alt="Rendered wired mouse with its scroll wheel highlighted" fetchPriority="high" />
        <span className={styles.previewLabel}><InterfaceIcon name="scan" size={16} /> Sample scan</span>
        <span className={styles.previewMarker} aria-hidden="true">
          <span className={styles.previewDot} />
          <span className={styles.previewTag}>Scroll wheel</span>
        </span>
      </div>
      <button type="button" onClick={onSample} className={styles.sampleButton}>
        <span className={styles.sampleIcon}><InterfaceIcon name="mouse" size={21} /></span>
        <span className={styles.sampleCopy}>
          <strong>Try the sample scan</strong>
          <span>Explore a wired mouse without a camera.</span>
        </span>
        <InterfaceIcon name="arrow" size={20} />
      </button>
    </div>
  )
}

function ProjectPath() {
  return (
    <section className={styles.projectPath} aria-labelledby="project-path-title">
      <h2 id="project-path-title">From wired mouse to city dial</h2>
      <ul className={styles.outcomes}>
        {outcomes.map(({ to, icon, title, description }) => (
          <li key={to}>
            <Link to={to} className={styles.outcomeLink}>
              <span className={styles.outcomeIcon}><InterfaceIcon name={icon} size={20} /></span>
              <span className={styles.outcomeCopy}>
                <strong>{title}</strong>
                <span>{description}</span>
              </span>
              <InterfaceIcon name="arrow" size={17} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function CaptureCard({
  hint,
  onPhoto,
  onSample,
  onCancel,
}: {
  hint: string | null
  onPhoto: (photo: Blob) => void
  onSample: () => void
  onCancel?: () => void
}) {
  const [cameraOpen, setCameraOpen] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pickFile = () => fileRef.current?.click()
  const showIntro = !hint && !onCancel && !cameraOpen

  const captureActions = (
    <div className={styles.actions}>
      <Button
        variant="primary"
        size="lg"
        onClick={() => {
          setProblem(null)
          setCameraOpen(true)
        }}
      >
        <InterfaceIcon name="camera" /> Use camera
      </Button>
      <Button size="lg" onClick={pickFile}>
        <InterfaceIcon name="upload" /> Upload a photo
      </Button>
    </div>
  )

  return (
    <>
      {problem && (
        <Callout tone="warn" title={problem.title}>
          <p>{problem.message}</p>
          <div className={styles.actions}>
            <Button size="sm" onClick={pickFile}>Upload a photo</Button>
          </div>
        </Callout>
      )}
      {showIntro ? (
        <>
          <section className={styles.hero} aria-labelledby="capture-title">
            <div className={styles.heroCopy}>
              <p className={styles.location}><InterfaceIcon name="pin" size={16} /> Oakville, Ontario</p>
              <h1 id="capture-title">Old electronics.<br /><em>New purpose.</em></h1>
              <p className={styles.heroLede}>Keep working electronics in use. Scan an old device, test what still works, and build something Oakville can use.</p>
              {captureActions}
              <p className={styles.captureTip}>Use a clear, well-lit photo of the whole device.</p>
            </div>
            <SamplePreview onSample={onSample} />
          </section>
          <ProjectPath />
        </>
      ) : (
        <section className={styles.capturePanel} aria-labelledby="capture-title">
          <header className={styles.cardHead}>
            <h1 id="capture-title">{hint ? 'Take a close-up' : 'Scan a device'}</h1>
            {onCancel && (
              <Button variant="ghost" onClick={onCancel}>
                Back to scan result
              </Button>
            )}
          </header>
          <Card className={styles.stack}>
            <p className={styles.muted}>
              {hint
                ? 'Fill the frame with the label or connector and make sure any text is sharp.'
                : 'Put the device on a plain, well-lit surface and get all of it in the frame.'}
            </p>
            {cameraOpen ? (
              <CameraView
                onCapture={onPhoto}
                onClose={() => setCameraOpen(false)}
                onProblem={(p) => {
                  setCameraOpen(false)
                  setProblem(p)
                }}
              />
            ) : (
              <>
                {captureActions}
                {!hint && (
                  <div>
                    <Button variant="ghost" onClick={onSample}>
                      <InterfaceIcon name="mouse" /> Try the sample scan
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        </section>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="rc-visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          if (file.type && !file.type.startsWith('image/')) {
            setProblem({ title: "That file isn't a photo", message: 'Choose a JPEG or PNG image.' })
            return
          }
          setProblem(null)
          onPhoto(file)
        }}
      />


    </>
  )
}
