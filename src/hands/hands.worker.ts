import { HandLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import type { HandFrame, HandTrackingMessage } from "./handTracking"

interface HandWorker {
  onmessage: ((event: MessageEvent<HandFrame>) => void) | null
  postMessage: (response: HandTrackingMessage) => void
  location: Location
}

const worker = self as unknown as HandWorker
const modelPath = `${import.meta.env.BASE_URL}models/hand_landmarker.task`

async function initialize() {
  const detector = await HandLandmarker.createFromOptions(
    {
      wasmLoaderPath: new URL(wasmLoaderPath, worker.location.href).href,
      wasmBinaryPath: new URL(wasmBinaryPath, worker.location.href).href,
    },
    {
      baseOptions: {
        modelAssetPath: new URL(modelPath, worker.location.href).href,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    },
  )

  worker.onmessage = ({ data: { frame, timestamp } }) => {
    try {
      const result = detector.detectForVideo(frame, timestamp)
      worker.postMessage({ type: 'landmarks', hands: result.landmarks, timestamp })
    } catch {
      worker.postMessage({ type: 'error' })
    } finally {
      frame.close()
    }
  }
  worker.postMessage({ type: 'ready' })
}

initialize().catch(() => worker.postMessage({ type: 'error' }))
