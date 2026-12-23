import { useService } from '@/composables'
import { ServerStatus, ServerStatusServiceKey } from '@xmcl/runtime-api'
import { ref, Ref, shallowRef } from 'vue'

export interface CatalogServerRating {
  average: number
  count: number
}

export interface CatalogServer {
  slug: string
  name: string
  shortName: string
  ip: string
  host: string
  port: number
  icon: string
  website: string
  url: string
  country: string
  verified: boolean
  danger: boolean
  platforms: string[]
  tags: string[]
  rating: CatalogServerRating | null
  tagline: string
  description: string
  accessMode?: 'license' | 'offline' | 'both'
  onlineHint?: number
  playersOnline?: number
  playersMax?: number
  featured?: boolean
}

export interface CatalogServersResponse {
  schemaVersion: number
  source: string
  updatedAt: string
  total: number
  servers: CatalogServer[]
}

export interface LiveServerPing {
  loading: boolean
  online: boolean
  playersOnline: number
  playersMax: number
  ping: number
  versionName: string
  favicon?: string
  updatedAt?: number
}

export interface ApiHealthInfo {
  status: 'idle' | 'online' | 'cached' | 'error'
  httpStatus: number | null
  latencyMs: number | null
  source: string
  endpoint: string
  updatedAt: string | null
  lastCheckedAt: number | null
  totalServers: number
  licensedCount: number
  offlineCount: number
  schemaVersion: number | null
  errorMessage: string | null
}

export const MEOWLAB_SERVERS_API = 'https://meowlab.fun/api/servers'
const SERVERS_CACHE_KEY = 'xmcl_meowlab_servers_v2'
const PINGS_CACHE_KEY = 'xmcl_meowlab_pings_v3'
const SERVERS_TTL_MS = 10 * 60 * 1000
const PING_ONLINE_TTL_MS = 5 * 60 * 1000
const PING_OFFLINE_TTL_MS = 30 * 1000

const OFFLINE_TAG_RE = /(без\s*ліцензії|no-?license|cracked|offline|піратк|non-?premium)/i
const SUPPORTED_API_LANGS = new Set(['uk', 'en', 'de', 'pl', 'be', 'kk', 'cs', 'ro', 'mo', 'hu', 'fr', 'es', 'tr', 'zh', 'ja'])

export function mapLocaleToApiLang(locale: string): string {
  const short = String(locale || 'en').toLowerCase().split(/[-_]/)[0]
  return SUPPORTED_API_LANGS.has(short) ? short : 'en'
}

export function getServerAccessMode(server: CatalogServer): 'license' | 'offline' {
  if (server.accessMode === 'offline') return 'offline'
  if (server.accessMode === 'license') return 'license'
  const tagsJoined = (server.tags || []).join(' ')
  if (OFFLINE_TAG_RE.test(tagsJoined)) return 'offline'
  return 'license'
}

const SERVER_SOFTWARE_PREFIX_RE = /^(?:velocity|waterfall|bungeecord|flamecord|purplepaper|pufferfish|purpur|paper|spigot|folia|tuinity|xebungee|geyser|minecraft)\s+/i
const DECORATIVE_EDGE_RE = /^[\s★☆⭐✦✧✨❄️🔥👑💎⚡☁️🟪🟦🟩🟨🟧🟥►▸•·|\-–—[\]()]+|[\s★☆⭐✦✧✨❄️🔥👑💎⚡☁️🟪🟦🟩🟨🟧🟥►▸•·|\-–—]+$/gu
const EMOJI_SPAM_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu

export function cleanServerName(name: string): string {
  const cleaned = String(name || '')
    .replace(EMOJI_SPAM_RE, ' ')
    .replace(DECORATIVE_EDGE_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return cleaned || String(name || '').trim()
}

export function cleanServerDescription(server: CatalogServer): string {
  const raw = String(server.tagline || server.description || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(?:^|\s)#{1,6}\s+/g, ' ')
    .replace(/[*_~`]+/g, '')
    .replace(EMOJI_SPAM_RE, ' ')
    .replace(/^ip\s*:\s*\S+\s*/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

  if (!raw || raw.length < 8 || /^[.\s…\-_]+$/.test(raw)) {
    const tags = (server.tags || []).filter((t) => !/^(server|minecraft server|ліцензія|без ліцензії|no-license)$/i.test(t)).slice(0, 4)
    return tags.length > 0 ? `${tags.join(' · ')} — Minecraft Java server` : 'Minecraft Java Edition multiplayer server'
  }
  return raw
}

export function formatSupportedVersions(server: CatalogServer, liveVersion?: string): string {
  const javaPlat = (server.platforms || []).find((p) => /java/i.test(p))
  if (javaPlat) {
    const cleaned = javaPlat
      .replace(/java\s*edition/i, '')
      .replace(SERVER_SOFTWARE_PREFIX_RE, '')
      .replace(EMOJI_SPAM_RE, '')
      .trim()
    if (cleaned && !/^unknown$/i.test(cleaned)) return cleaned
  }
  if (liveVersion) {
    const cleanedLive = liveVersion
      .replace(/§[0-9a-fk-or]/gi, '')
      .replace(EMOJI_SPAM_RE, '')
      .trim()
    if (
      cleanedLive &&
      !/^(?:server\.unknown|unknown|n\/a|none|minecraft)$/i.test(cleanedLive)
    ) {
      const stripped = cleanedLive.replace(SERVER_SOFTWARE_PREFIX_RE, '').trim()
      const candidate = stripped || cleanedLive
      if (candidate && candidate.length <= 28 && !/^(?:server\.unknown|unknown|minecraft)$/i.test(candidate)) {
        return candidate
      }
    }
  }
  return 'Java Edition'
}

export function pickRecommendedMinecraftVersion(
  server: CatalogServer,
  latestRelease: string,
  liveVersion?: string,
): string {
  const text = `${(server.platforms || []).join(' ')} ${liveVersion || ''}`
  const matches = [...text.matchAll(/\b(1\.\d{1,2}(?:\.\d{1,2})?)\b/g)].map((m) => m[1])
  if (matches.length === 0) return latestRelease || '1.21.4'
  if (text.includes('+') && latestRelease) return latestRelease
  const sorted = [...matches].sort((a, b) => {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < 3; i++) {
      const diff = (pb[i] || 0) - (pa[i] || 0)
      if (diff !== 0) return diff
    }
    return 0
  })
  return sorted[0] || latestRelease || '1.21.4'
}

function readServersCache(lang: string): { ts: number; servers: CatalogServer[] } | null {
  try {
    const raw = localStorage.getItem(`${SERVERS_CACHE_KEY}:${lang}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed?.servers)) return parsed
  } catch {}
  return null
}

function writeServersCache(lang: string, servers: CatalogServer[]) {
  try {
    localStorage.setItem(`${SERVERS_CACHE_KEY}:${lang}`, JSON.stringify({ ts: Date.now(), servers }))
  } catch {}
}

function readPingsCache(): Record<string, LiveServerPing> {
  try {
    const raw = localStorage.getItem(PINGS_CACHE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      const clean: Record<string, LiveServerPing> = {}
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === 'object') {
          clean[k] = { ...(v as LiveServerPing), loading: false }
        }
      }
      return clean
    }
  } catch {}
  return {}
}

function writePingsCache(map: Record<string, LiveServerPing>) {
  try {
    // Only persist confirmed online pings (never lock transient offline/timeouts in localStorage)
    const slim: Record<string, Omit<LiveServerPing, 'favicon'>> = {}
    for (const [k, v] of Object.entries(map)) {
      if (!v.loading && v.online && v.updatedAt) {
        const { favicon: _fav, ...rest } = v
        slim[k] = rest
      }
    }
    localStorage.setItem(PINGS_CACHE_KEY, JSON.stringify(slim))
  } catch {}
}

export function useServerCatalog(locale: Ref<string>) {
  const { pingServer } = useService(ServerStatusServiceKey)
  const servers = shallowRef<CatalogServer[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const liveMap = shallowRef<Record<string, LiveServerPing>>(readPingsCache())
  const apiInfo = ref<ApiHealthInfo>({
    status: 'idle',
    httpStatus: null,
    latencyMs: null,
    source: 'https://meowlab.fun',
    endpoint: MEOWLAB_SERVERS_API,
    updatedAt: null,
    lastCheckedAt: null,
    totalServers: 0,
    licensedCount: 0,
    offlineCount: 0,
    schemaVersion: null,
    errorMessage: null,
  })

  function countAccessModes(list: CatalogServer[]) {
    let licensedCount = 0
    let offlineCount = 0
    for (const s of list) {
      if (getServerAccessMode(s) === 'offline') offlineCount++
      else licensedCount++
    }
    return { licensedCount, offlineCount }
  }

  let fetchController: AbortController | null = null
  const inFlightPings = new Set<string>()
  const pendingUpdates = new Map<string, LiveServerPing>()
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let pingPersistTimer: ReturnType<typeof setTimeout> | null = null
  let pingGeneration = 0
  let bgScanGeneration = 0
  const bgScanning = ref(false)
  const bgScanDone = ref(0)
  const bgScanTotal = ref(0)

  function schedulePingPersist() {
    if (pingPersistTimer) clearTimeout(pingPersistTimer)
    pingPersistTimer = setTimeout(() => writePingsCache(liveMap.value), 1200)
  }

  function flushPendingPings() {
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    if (pendingUpdates.size === 0) return
    const next = { ...liveMap.value }
    for (const [k, v] of pendingUpdates) {
      next[k] = v
    }
    pendingUpdates.clear()
    liveMap.value = next
    schedulePingPersist()
  }

  function queueLiveUpdate(key: string, entry: LiveServerPing, immediate = false, batchMs = 220) {
    pendingUpdates.set(key, entry)
    if (immediate) {
      flushPendingPings()
      return
    }
    if (!flushTimer) {
      flushTimer = setTimeout(flushPendingPings, batchMs)
    }
  }

  function stopBackgroundScan() {
    bgScanGeneration++
    bgScanning.value = false
  }

  function cancelPings() {
    pingGeneration++
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    pendingUpdates.clear()
  }

  function isPingFresh(entry?: LiveServerPing): boolean {
    if (!entry?.updatedAt) return false
    const ttl = entry.online ? PING_ONLINE_TTL_MS : PING_OFFLINE_TTL_MS
    return Date.now() - entry.updatedAt < ttl
  }

  async function queryStatusWithRetry(host: string, port: number): Promise<ServerStatus> {
    try {
      const first = await pingServer({ host, port })
      const ok =
        (typeof first.players?.online === 'number' && first.players.online >= 0) ||
        (typeof first.ping === 'number' && first.ping >= 0) ||
        (typeof first.version?.name === 'string' && first.version.name.length > 0 && first.version.name !== 'server.unknown')
      if (ok) return first
    } catch {}
    await new Promise((r) => setTimeout(r, 350))
    return await pingServer({ host, port })
  }

  async function pingOne(server: CatalogServer, force = false, showLoading = true) {
    const key = server.slug
    if (inFlightPings.has(key)) return
    const existing = liveMap.value[key]
    if (!force && isPingFresh(existing)) {
      return
    }
    const gen = pingGeneration
    inFlightPings.add(key)
    if (showLoading) {
      queueLiveUpdate(
        key,
        {
          loading: true,
          online: existing?.online ?? false,
          playersOnline: existing?.playersOnline ?? -1,
          playersMax: existing?.playersMax ?? -1,
          ping: existing?.ping ?? -1,
          versionName: existing?.versionName ?? '',
          favicon: existing?.favicon,
          updatedAt: existing?.updatedAt,
        },
        true,
      )
    }
    try {
      const status: ServerStatus = await queryStatusWithRetry(server.host, server.port || 25565)
      if (gen !== pingGeneration) return
      const playersOnline = typeof status.players?.online === 'number' ? status.players.online : -1
      const playersMax = typeof status.players?.max === 'number' ? status.players.max : -1
      const pingMs = typeof status.ping === 'number' && status.ping >= 0 ? status.ping : -1
      const hasValidVersion = typeof status.version?.name === 'string' && status.version.name.length > 0 && status.version.name !== 'server.unknown'
      const isOnline = playersOnline >= 0 || pingMs >= 0 || hasValidVersion
      queueLiveUpdate(
        key,
        {
          loading: false,
          online: isOnline,
          playersOnline: isOnline ? Math.max(0, playersOnline) : -1,
          playersMax: isOnline ? playersMax : -1,
          ping: pingMs,
          versionName: hasValidVersion ? status.version.name : '',
          favicon: status.favicon || existing?.favicon,
          updatedAt: Date.now(),
        },
        showLoading,
      )
    } catch {
      if (gen !== pingGeneration) return
      queueLiveUpdate(
        key,
        {
          loading: false,
          online: false,
          playersOnline: -1,
          playersMax: -1,
          ping: -1,
          versionName: existing?.versionName ?? '',
          favicon: existing?.favicon,
          updatedAt: Date.now(),
        },
        showLoading,
      )
    } finally {
      inFlightPings.delete(key)
    }
  }

  async function pingVisible(list: CatalogServer[], force = false) {
    const gen = pingGeneration
    const queue = list.filter((s) => {
      if (inFlightPings.has(s.slug)) return false
      if (force) return true
      return !isPingFresh(liveMap.value[s.slug])
    })
    if (queue.length === 0) return
    const concurrency = 4
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length > 0 && gen === pingGeneration) {
        const next = queue.shift()
        if (next) await pingOne(next, force, false)
      }
    })
    await Promise.all(workers)
    if (gen === pingGeneration) flushPendingPings()
  }

  async function startBackgroundScan(list: CatalogServer[]) {
    const unpinged = list.filter((s) => {
      if (inFlightPings.has(s.slug)) return false
      return !isPingFresh(liveMap.value[s.slug])
    })
    if (unpinged.length === 0) {
      bgScanning.value = false
      bgScanTotal.value = list.length
      bgScanDone.value = list.length
      return
    }
    const scanGen = ++bgScanGeneration
    bgScanning.value = true
    bgScanTotal.value = list.length
    bgScanDone.value = list.length - unpinged.length

    const queue = [...unpinged].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)))
    const concurrency = 4
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length > 0 && scanGen === bgScanGeneration) {
        const srv = queue.shift()
        if (!srv) break
        const key = srv.slug
        if (inFlightPings.has(key)) continue
        inFlightPings.add(key)
        try {
          const status: ServerStatus = await queryStatusWithRetry(srv.host, srv.port || 25565)
          if (scanGen !== bgScanGeneration) break
          const playersOnline = typeof status.players?.online === 'number' ? status.players.online : -1
          const playersMax = typeof status.players?.max === 'number' ? status.players.max : -1
          const pingMs = typeof status.ping === 'number' && status.ping >= 0 ? status.ping : -1
          const hasValidVersion = typeof status.version?.name === 'string' && status.version.name.length > 0 && status.version.name !== 'server.unknown'
          const isOnline = playersOnline >= 0 || pingMs >= 0 || hasValidVersion
          queueLiveUpdate(
            key,
            {
              loading: false,
              online: isOnline,
              playersOnline: isOnline ? Math.max(0, playersOnline) : -1,
              playersMax: isOnline ? playersMax : -1,
              ping: pingMs,
              versionName: hasValidVersion ? status.version.name : '',
              favicon: status.favicon || liveMap.value[key]?.favicon,
              updatedAt: Date.now(),
            },
            false,
            700,
          )
        } catch {
          if (scanGen !== bgScanGeneration) break
          queueLiveUpdate(
            key,
            {
              loading: false,
              online: false,
              playersOnline: -1,
              playersMax: -1,
              ping: -1,
              versionName: liveMap.value[key]?.versionName ?? '',
              favicon: liveMap.value[key]?.favicon,
              updatedAt: Date.now(),
            },
            false,
            700,
          )
        } finally {
          inFlightPings.delete(key)
          if (scanGen === bgScanGeneration) {
            bgScanDone.value = Math.min(bgScanTotal.value, bgScanDone.value + 1)
          }
        }
      }
    })
    await Promise.all(workers)
    if (scanGen === bgScanGeneration) {
      flushPendingPings()
      bgScanning.value = false
    }
  }

  async function refresh(force = false) {
    const apiLang = mapLocaleToApiLang(locale.value)
    const cached = readServersCache(apiLang)
    if (cached && servers.value.length === 0) {
      servers.value = cached.servers
      const counts = countAccessModes(cached.servers)
      apiInfo.value = {
        ...apiInfo.value,
        status: 'cached',
        totalServers: cached.servers.length,
        licensedCount: counts.licensedCount,
        offlineCount: counts.offlineCount,
        lastCheckedAt: cached.ts,
      }
    }
    if (!force && cached && Date.now() - cached.ts < SERVERS_TTL_MS && servers.value.length > 0) {
      return
    }

    if (fetchController) fetchController.abort()
    fetchController = new AbortController()
    loading.value = true
    error.value = null
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    let lastHttpStatus: number | null = null
    try {
      const res = await fetch(`${MEOWLAB_SERVERS_API}?lang=${encodeURIComponent(apiLang)}&compact=1`, {
        signal: fetchController.signal,
      })
      lastHttpStatus = res.status
      const latencyMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as CatalogServersResponse
      const nextList = Array.isArray(data.servers) ? data.servers.map((s) => Object.freeze(s)) : []
      servers.value = nextList
      setTimeout(() => writeServersCache(apiLang, nextList), 500)
      const counts = countAccessModes(nextList)
      apiInfo.value = {
        status: 'online',
        httpStatus: res.status,
        latencyMs,
        source: data.source || 'https://meowlab.fun',
        endpoint: MEOWLAB_SERVERS_API,
        updatedAt: data.updatedAt || null,
        lastCheckedAt: Date.now(),
        totalServers: nextList.length,
        licensedCount: counts.licensedCount,
        offlineCount: counts.offlineCount,
        schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : null,
        errorMessage: null,
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return
      const msg = e instanceof Error ? e.message : String(e)
      error.value = msg
      apiInfo.value = {
        ...apiInfo.value,
        status: 'error',
        httpStatus: lastHttpStatus,
        lastCheckedAt: Date.now(),
        errorMessage: msg,
      }
    } finally {
      loading.value = false
    }
  }

  return {
    servers,
    loading,
    error,
    liveMap,
    apiInfo,
    bgScanning,
    bgScanDone,
    bgScanTotal,
    refresh,
    pingOne,
    pingVisible,
    startBackgroundScan,
    stopBackgroundScan,
    cancelPings,
  }
}
