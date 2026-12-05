// Typed wrappers for every backend endpoint. All paths are relative (/api/...):
// Vite proxies them to FastAPI in dev; FastAPI serves the built app in production.
import type {
  CatalogSummary,
  CityData,
  Constraints,
  CradleDefaults,
  CradleParams,
  Health,
  InventoryItem,
  InventoryItemIn,
  InventoryPatch,
  MeshResponse,
  NeedMatch,
  PartVariant,
  RecommendationResponse,
  ReverseResult,
  ScanResult,
} from './types'

export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, message: string, detail: unknown) {
    super(message)
    this.status = status
    this.detail = detail
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) {
    let detail: unknown = null
    try {
      detail = await res.json()
    } catch {
      /* non-JSON error body */
    }
    const message =
      typeof detail === 'object' && detail !== null && 'detail' in detail && typeof detail.detail === 'string'
        ? detail.detail
        : `${res.status} ${res.statusText}`
    throw new ApiError(res.status, message, detail)
  }
  return (await res.json()) as T
}

function json(method: string, body: unknown, signal?: AbortSignal): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
}

/** Fetches a binary/text attachment and returns it with the server-chosen filename. */
async function download(path: string, body: unknown): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(path, json('POST', body))
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`, null)
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const filename = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? 'download'
  return { blob: await res.blob(), filename }
}

/** Triggers a browser download for a blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  health: () => request<Health>('/api/health'),

  // scan
  scanImage: (file: Blob, hint?: string) => {
    const form = new FormData()
    form.append('image', file, file instanceof File ? file.name : 'capture.jpg')
    if (hint) form.append('hint', hint)
    return request<ScanResult>('/api/scan', { method: 'POST', body: form })
  },
  sampleScan: () => request<ScanResult>('/api/scan/sample'),
  getScan: (scanId: string) => request<ScanResult>(`/api/scan/${encodeURIComponent(scanId)}`),
  identifyScan: (scanId: string, category: string) =>
    request<ScanResult>(`/api/scan/${encodeURIComponent(scanId)}/identify`, json('POST', { category })),

  // inventory
  listInventory: () => request<InventoryItem[]>('/api/inventory'),
  addInventory: (item: InventoryItemIn) => request<InventoryItem>('/api/inventory', json('POST', item)),
  /** Upserts by (source_scan_id, component_type). */
  addInventoryBatch: (items: InventoryItemIn[]) =>
    request<InventoryItem[]>('/api/inventory/batch', json('POST', items)),
  patchInventory: (id: string, patch: InventoryPatch) =>
    request<InventoryItem>(`/api/inventory/${encodeURIComponent(id)}`, json('PATCH', patch)),
  deleteInventory: (id: string) =>
    request<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearInventory: () => request<{ ok: boolean; deleted: number }>('/api/inventory', { method: 'DELETE' }),

  // recommendations
  recommend: (constraints: Constraints, city = 'oakville') =>
    request<RecommendationResponse>('/api/recommendations', json('POST', { constraints, city })),

  // parts
  cradleDefaults: () => request<CradleDefaults>('/api/parts/cradle/defaults'),
  cradleMesh: (params: CradleParams, variant: PartVariant = 'full', signal?: AbortSignal) =>
    request<MeshResponse>('/api/parts/cradle/mesh', json('POST', { params, variant }, signal)),
  cradleStl: (params: CradleParams, variant: PartVariant = 'full') =>
    download('/api/parts/cradle/stl', { params, variant }),
  cradleTemplateSvg: (params: CradleParams) => download('/api/parts/cradle/template.svg', params),

  // city
  city: (cityId = 'oakville') => request<CityData>(`/api/city/${cityId}`),
  needCollect: (needId: string, cityId = 'oakville') =>
    request<ReverseResult>(`/api/city/${cityId}/needs/${encodeURIComponent(needId)}/collect`),
  matchNeed: (text: string, cityId = 'oakville') =>
    request<NeedMatch[]>(`/api/city/${cityId}/match-need`, json('POST', { text })),

  // catalog
  catalog: () => request<CatalogSummary>('/api/catalog'),
}
