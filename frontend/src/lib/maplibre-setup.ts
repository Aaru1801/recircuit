// MapLibre derives its worker URL from import.meta.url, which breaks once Vite pre-bundles the
// library (the worker 404s and the map stays blank). Point it at the real worker file instead.
// Import this module once before creating any map.
import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

setWorkerUrl(workerUrl)
