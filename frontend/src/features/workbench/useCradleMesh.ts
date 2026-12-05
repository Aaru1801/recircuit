import { useCallback, useEffect, useRef, useState } from 'react'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { ApiError, api } from '../../api/client'
import type { CradleDerived, CradleParams, MeshResponse, PartVariant } from '../../api/types'

const DEBOUNCE_MS = 150
// Faces meeting at more than this angle keep a hard edge; flatter joins are smoothed.
const CREASE_ANGLE = Math.PI / 6

export interface CradleMeshState {
  mesh: MeshResponse | null
  geometry: BufferGeometry | null
  /** A request (or its debounce) for the current params is pending. */
  loading: boolean
  error: string | null
  retry: () => void
}

/** Plain-language message for a failed request. */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 422) return 'The server rejected these numbers. Check the values you changed.'
    if (err.status >= 500) return 'The server hit a problem building the part. Try again in a moment.'
    return `The server answered ${err.message}.`
  }
  return 'Can’t reach the ReCircuit server. Check that the backend is running.'
}

function toGeometry(mesh: MeshResponse): BufferGeometry {
  const indexed = new BufferGeometry()
  indexed.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3))
  indexed.setIndex(mesh.indices)
  // Vertex normals with hard edges where faces meet at an angle, so the printed part reads crisply.
  const geometry = toCreasedNormals(indexed, CREASE_ANGLE)
  if (geometry !== indexed) indexed.dispose()
  geometry.computeBoundingSphere()
  return geometry
}

/**
 * Regenerates the cradle mesh whenever params or variant change (debounced, aborting stale requests).
 * Keeps showing the previous mesh until the new one arrives and disposes replaced geometries.
 */
export function useCradleMesh(
  params: CradleParams | null,
  variant: PartVariant,
  onFullDerived: (derived: CradleDerived) => void,
): CradleMeshState {
  const key = params ? JSON.stringify(params) : null
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState<{
    mesh: MeshResponse | null
    geometry: BufferGeometry | null
    error: string | null
    settled: string | null
  }>({ mesh: null, geometry: null, error: null, settled: null })
  const onDerived = useRef(onFullDerived)
  useEffect(() => {
    onDerived.current = onFullDerived
  }, [onFullDerived])

  const wanted = key ? `${variant}|${nonce}|${key}` : null

  useEffect(() => {
    if (!key || !wanted) return
    const requestParams = JSON.parse(key) as CradleParams
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      api.cradleMesh(requestParams, variant, controller.signal).then(
        (mesh) => {
          if (controller.signal.aborted) return
          setResult({ mesh, geometry: toGeometry(mesh), error: null, settled: wanted })
          if (mesh.variant === 'full') onDerived.current(mesh.derived)
        },
        (err: unknown) => {
          if (controller.signal.aborted) return
          setResult((prev) => ({ ...prev, error: describeError(err), settled: wanted }))
        },
      )
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key, variant, wanted])

  // Free GPU buffers of a replaced (or unmounted) cradle geometry.
  useEffect(() => {
    const geometry = result.geometry
    return () => geometry?.dispose()
  }, [result.geometry])

  const retry = useCallback(() => setNonce((n) => n + 1), [])

  return {
    mesh: result.mesh,
    geometry: result.geometry,
    loading: wanted !== null && result.settled !== wanted,
    error: result.error,
    retry,
  }
}
