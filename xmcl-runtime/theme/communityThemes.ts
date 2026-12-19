import type { CommunityTheme } from '@xmcl/runtime-api'
import { createHash } from 'crypto'

const repository = 'https://raw.githubusercontent.com/Voxelum/theme-xmcl/main'
const downloadsApi = 'https://xmcl.app/api/theme-downloads'
const maxPackageSize = 50 * 1024 * 1024
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const version = /^(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}$/

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function isCommunityTheme(item: CommunityTheme): boolean {
  if (item?.ui !== 'keystone' || item.formatVersion !== 1
    || typeof item.id !== 'string' || item.id.length > 128 || !slug.test(item.id)
    || typeof item.version !== 'string' || !version.test(item.version)
    || typeof item.name !== 'string' || typeof item.author !== 'string' || typeof item.description !== 'string'
    || !isStringList(item.tags) || (item.mediaTypes !== undefined && !isStringList(item.mediaTypes))
    || typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(item.sha256)
    || !Number.isSafeInteger(item.bytes) || item.bytes <= 0 || item.bytes > maxPackageSize) return false

  const base = `${repository}/themes/${item.id}@${item.version}`
  const previews = item.previewUrls ?? [item.previewUrl]
  return item.packageUrl === `${base}/theme.xtheme` && item.previewUrl === `${base}/preview.png`
    && isStringList(previews) && previews.length <= 5
    && previews.every(url => url.startsWith(`${base}/`) && /^preview(?:-[2-5])?\.png$/.test(url.slice(base.length + 1)))
}

async function download(fetch: typeof globalThis.fetch, url: string, limit: number) {
  const options = { redirect: 'error' as const, signal: AbortSignal.timeout(120_000), headers: { 'cache-control': 'no-cache' } }
  const response = await fetch(url, options).catch(error => {
    // Some networks cannot reach raw.githubusercontent.com. Stay on the same repository and branch.
    if (!url.startsWith(`${repository}/`)) throw error
    const path = url.slice(repository.length + 1)
    return fetch(`https://api.github.com/repos/Voxelum/theme-xmcl/contents/${path}?ref=main`, {
      ...options, headers: { ...options.headers, accept: 'application/vnd.github.raw+json' },
    })
  })
  if (!response.ok || !response.body) throw new Error(`Theme download failed: ${response.status}`)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > limit) {
      await reader.cancel()
      throw new Error('Theme download exceeds size limit')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, length)
}

export async function fetchCatalog(fetch: typeof globalThis.fetch): Promise<Map<string, CommunityTheme>> {
  const raw = await download(fetch, `${repository}/themes.json`, 4 * 1024 * 1024)
  const registry = JSON.parse(raw.toString())
  if (registry?.schemaVersion !== 1 || !Array.isArray(registry.themes)) throw new Error('Invalid theme registry')
  const catalog = new Map<string, CommunityTheme>()
  for (const item of registry.themes) {
    if (isCommunityTheme(item)) catalog.set(`${item.id}@${item.version}`, item)
  }
  return catalog
}

export async function downloadPackage(fetch: typeof globalThis.fetch, theme: CommunityTheme, stored?: Buffer) {
  const bytes = stored ?? await download(fetch, theme.packageUrl, theme.bytes)
  if (bytes.length !== theme.bytes || createHash('sha256').update(bytes).digest('hex') !== theme.sha256.toLowerCase()) {
    throw new Error('Theme package verification failed')
  }
  return bytes
}

export async function fetchCounts(fetch: typeof globalThis.fetch, keys: string[]) {
  const counts: Record<string, number> = {}
  for (let start = 0; start < keys.length; start += 40) {
    const batch = keys.slice(start, start + 40)
    const url = `${downloadsApi}?ids=${encodeURIComponent(batch.join(','))}`
    try {
      const data = JSON.parse((await download(fetch, url, 64 * 1024)).toString())
      for (const id of batch) {
        const count = data?.counts?.[id]
        if (Number.isSafeInteger(count) && count >= 0) counts[id] = count
      }
    } catch {
      // Counts are optional; keep the browser usable when the API is offline.
      break
    }
  }
  return counts
}

export async function recordDownload(fetch: typeof globalThis.fetch, id: string) {
  const response = await fetch(downloadsApi, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }),
  })
  await response.body?.cancel()
}
