import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import { Button } from '../../components/ui'
import { drawHandLandmarks, isTwoHandActive, updateHandGesture } from './handTracking'
import type { HandFrame, HandGesture, HandTrackingMessage } from './handTracking'
import styles from './HandControls.module.css'

const TRACKING_TIMEOUT_MS = 20_000
const FRAME_INTERVAL_MS = 1000 / 27
const TRACKING_ERROR = 'Hand tracking couldn’t start. Try the camera again or drag to rotate the model.'

const STATUS_LABELS = {
  permission: 'Waiting for camera permission',
  loading: 'Loading hand tracking',
  searching: 'Show one or two hands',
  'open-hand': 'Open your hand',
  'open-hands': 'Open both hands',
  ready: 'Pinch to rotate',
  rotating: 'Rotating',
  'two-ready': 'Pinch both hands',
  'two-active': 'Two hands engaged',
  zooming: 'Zooming',
  panning: 'Panning',
} as const

type Status = 'off' | keyof typeof STATUS_LABELS

function cameraError(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return 'Camera access was denied. Allow camera access in your browser and try again.'
      case 'NotFoundError':
      case 'OverconstrainedError':
        return 'No camera was found. Connect a camera and try again.'
      case 'NotReadableError':
      case 'AbortError':
        return 'This camera is unavailable. Close other apps using it and try again.'
    }
  }
  return 'The camera couldn’t start. You can still drag to rotate the model.'
}

export default function HandControls({
  onRotate,
  onZoom,
  onPan,
  previewContainer,
}: {
  onRotate: (yaw: number, pitch: number) => void
  onZoom: (logDistanceDelta: number) => void
  onPan: (horizontalDelta: number, verticalDelta: number) => void
  previewContainer?: HTMLElement | null
}) {
  const id = useId()
  const preview = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<Status>('off')
  const [error, setError] = useState<string | null>(null)
  const enabled = status !== 'off'

  const applyGesture = useEffectEvent((motion: ReturnType<typeof updateHandGesture>) => {
    if (motion.yaw || motion.pitch) onRotate(motion.yaw, motion.pitch)
    if (motion.zoom) onZoom(motion.zoom)
    if (motion.pan) onPan(motion.pan.x, motion.pan.y)
  })

  useEffect(() => {
    if (!enabled) return
    const video = preview.current
    const canvas = overlay.current
    if (!video || !canvas) return

    let disposed = false
    let camera: MediaStream | undefined
    let worker: Worker | undefined
    let frameRequest = 0
    let timeout: number | undefined
    let busy = false
    let lastFrameAt = -Infinity
    let lastVideoTime = -1
    let gesture: HandGesture = { status: 'searching' }

    const dispose = () => {
      if (disposed) return
      disposed = true
      window.cancelAnimationFrame(frameRequest)
      window.clearTimeout(timeout)
      worker?.terminate()
      for (const track of camera?.getTracks() ?? []) {
        track.removeEventListener('ended', cameraEnded)
        track.stop()
      }
      video.srcObject = null
    }

    const fail = (message: string) => {
      if (disposed) return
      dispose()
      setError(message)
      setStatus('off')
    }

    const cameraEnded = () => fail('The camera stopped. Turn it back on to resume hand tracking.')

    const processFrame = (timestamp: number) => {
      if (disposed) return
      frameRequest = window.requestAnimationFrame(processFrame)
      if (busy || timestamp - lastFrameAt < FRAME_INTERVAL_MS || video.readyState < 2 || video.currentTime === lastVideoTime) return

      busy = true
      lastFrameAt = timestamp
      lastVideoTime = video.currentTime
      void createImageBitmap(video).then((frame) => {
        if (disposed || !worker) {
          frame.close()
          return
        }
        const message: HandFrame = { frame, timestamp }
        try {
          worker.postMessage(message, [frame])
        } catch {
          frame.close()
          fail(TRACKING_ERROR)
        }
      }, () => fail(TRACKING_ERROR))
    }

    const start = async () => {
      try {
        camera = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        })
        if (disposed) {
          for (const track of camera.getTracks()) track.stop()
          return
        }
        for (const track of camera.getVideoTracks()) track.addEventListener('ended', cameraEnded)
        video.srcObject = camera
        setStatus('loading')
        await video.play()
      } catch (err) {
        fail(cameraError(err))
        return
      }
      if (disposed) return

      try {
        worker = new Worker(new URL('./handTracking.worker.ts', import.meta.url), { type: 'module' })
        timeout = window.setTimeout(() => fail(TRACKING_ERROR), TRACKING_TIMEOUT_MS)
        worker.onerror = (event) => {
          event.preventDefault()
          fail(TRACKING_ERROR)
        }
        worker.onmessageerror = () => fail(TRACKING_ERROR)
        worker.onmessage = ({ data }: MessageEvent<HandTrackingMessage>) => {
          if (data.type === 'error') {
            fail(TRACKING_ERROR)
            return
          }
          if (data.type === 'ready') {
            window.clearTimeout(timeout)
            setStatus('searching')
            frameRequest = window.requestAnimationFrame(processFrame)
            return
          }

          if (!busy || data.timestamp !== lastFrameAt) return
          busy = false
          const { videoWidth, videoHeight } = video
          if (!videoHeight || !videoWidth) return
          const next = updateHandGesture(gesture, data.hands, videoWidth / videoHeight, data.timestamp)
          if (next.gesture.status !== gesture.status) setStatus(next.gesture.status)
          gesture = next.gesture
          drawHandLandmarks(canvas, videoWidth, videoHeight, data.hands, gesture.status === 'rotating' || isTwoHandActive(gesture))
          applyGesture(next)
        }
      } catch {
        fail(TRACKING_ERROR)
      }
    }

    void start()
    return dispose
  }, [enabled, previewContainer])

  const enable = () => {
    if (!window.isSecureContext) {
      setError('Open ReCircuit on HTTPS or localhost to use the camera.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.Worker || !window.createImageBitmap || !window.WebAssembly) {
      setError('Hand tracking is unavailable in this browser. Drag the model to rotate it.')
      return
    }
    setError(null)
    setStatus('permission')
  }

  const activePreview = enabled && (
    <div className={previewContainer ? styles.floating : styles.active}>
      <div className={styles.preview} data-engaged={status === 'rotating' || status === 'two-active' || status === 'zooming' || status === 'panning'}>
        <video ref={preview} autoPlay muted playsInline aria-hidden="true" />
        <canvas ref={overlay} aria-hidden="true" />
        <span className={styles.status} role="status">{STATUS_LABELS[status]}</span>
      </div>
      <p className={styles.privacy}>Camera frames stay on this device.</p>
    </div>
  )

  return (
    <section className={styles.controls} aria-labelledby={id}>
      <div className={styles.header}>
        <span className={styles.icon}><InterfaceIcon name="camera" size={18} /></span>
        <div className={styles.copy}>
          <h3 id={id}>Hand controls</h3>
          <p>Pinch with <strong>one hand</strong> and move it to rotate. Pinch with <strong>both hands</strong> and spread or bring them together to zoom. Move both in the same direction to pan.</p>
        </div>
        {enabled ? (
          <Button size="sm" onClick={() => setStatus('off')}>
            {status === 'permission' ? 'Cancel' : 'Stop camera'}
          </Button>
        ) : (
          <Button size="sm" onClick={enable}>Enable camera</Button>
        )}
      </div>
      {previewContainer ? createPortal(activePreview, previewContainer) : activePreview}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  )
}
