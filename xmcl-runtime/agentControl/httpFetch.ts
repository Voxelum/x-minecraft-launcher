import { isIP } from 'node:net'
import { agentError, type AgentControlError } from '@xmcl/runtime-api'

export const ALLOWED_FETCH_HOSTS: ReadonlySet<string> = new Set([
  'api.modrinth.com',
  'api.curseforge.com',
  'launchermeta.mojang.com',
  'piston-meta.mojang.com',
  'piston-data.mojang.com',
  'meta.fabricmc.net',
  'meta.quiltmc.org',
  'maven.neoforged.net',
  'files.minecraftforge.net',
])

export const MAX_FETCH_RESPONSE_BYTES = 512 * 1024
export const MAX_FETCH_REDIRECTS = 3
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000
export const MIN_FETCH_TIMEOUT_MS = 1_000
export const MAX_FETCH_TIMEOUT_MS = 60_000

const STRIPPED_HEADERS = new Set([
  'authorization',
  'x-api-key',
  'cookie',
  'proxy-authorization',
  'host',
  'content-length',
])

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export type HttpFetchMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface HttpFetchInput {
  url: string
  method?: HttpFetchMethod
  headers?: Record<string, string>
  body?: unknown
  timeoutMs?: number
}

export interface HttpFetchResult {
  status: number
  statusText: string
  ok: boolean
  url: string
  contentType: string
  truncated: boolean
  body: unknown
  hint?: string
}

export interface HttpFetchOptions {
  fetchImpl?: typeof globalThis.fetch
  getCurseforgeApiKey?: () => string | undefined
  getModrinthAuthorization?: () => Promise<string | undefined> | string | undefined
  signal?: AbortSignal
  maxResponseBytes?: number
}

export class HttpFetchError extends Error {
  readonly agentError: AgentControlError

  constructor(err: AgentControlError) {
    super(err.message)
    this.name = 'HttpFetchError'
    this.agentError = err
  }
}

export function validateFetchUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new HttpFetchError(
      agentError('validation', `Invalid URL: ${rawUrl}`, { retryable: true }),
    )
  }

  if (parsed.protocol !== 'https:') {
    throw new HttpFetchError(
      agentError('denied', `Only https:// URLs are allowed (got ${parsed.protocol})`, {
        retryable: false,
      }),
    )
  }

  if (parsed.username || parsed.password) {
    throw new HttpFetchError(
      agentError('denied', 'URLs with embedded credentials are not allowed', {
        retryable: false,
      }),
    )
  }

  if (parsed.port && parsed.port !== '443') {
    throw new HttpFetchError(
      agentError('denied', `Non-443 ports are not allowed (got :${parsed.port})`, {
        retryable: false,
      }),
    )
  }

  const host = parsed.hostname.toLowerCase()
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (isIP(bareHost) !== 0) {
    throw new HttpFetchError(
      agentError('denied', 'IP address literals are not allowed', { retryable: false }),
    )
  }

  if (!ALLOWED_FETCH_HOSTS.has(host)) {
    throw new HttpFetchError(
      agentError(
        'denied',
        `Host '${host}' is not in the allowed fetch host list. Allowed hosts: ${[...ALLOWED_FETCH_HOSTS].join(', ')}`,
        {
          retryable: false,
        },
      ),
    )
  }

  return parsed
}

function sanitizeCallerHeaders(raw?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw) return out
  for (const [key, value] of Object.entries(raw)) {
    const lower = key.toLowerCase().trim()
    if (!lower || STRIPPED_HEADERS.has(lower)) continue
    out[key] = value
  }
  return out
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const target = name.toLowerCase()
  return Object.keys(headers).some((key) => key.toLowerCase() === target)
}

function deleteHeader(headers: Record<string, string>, name: string): void {
  const target = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) delete headers[key]
  }
}

async function readBodyCapped(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) {
    const text = await response.text()
    const buf = Buffer.from(text, 'utf8')
    if (buf.byteLength <= maxBytes) {
      return { text, truncated: false }
    }
    return {
      text: buf.subarray(0, maxBytes).toString('utf8'),
      truncated: true,
    }
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining))
          total += remaining
        }
        truncated = true
        await reader.cancel().catch(() => {})
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }

  const merged = Buffer.concat(chunks, total)
  return { text: merged.toString('utf8'), truncated }
}

function clampTimeout(timeoutMs?: number): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) {
    return DEFAULT_FETCH_TIMEOUT_MS
  }
  return Math.max(MIN_FETCH_TIMEOUT_MS, Math.min(MAX_FETCH_TIMEOUT_MS, Math.trunc(timeoutMs)))
}

export async function executeAllowedHttpFetch(
  input: HttpFetchInput,
  options: HttpFetchOptions = {},
): Promise<HttpFetchResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const maxBytes = options.maxResponseBytes ?? MAX_FETCH_RESPONSE_BYTES
  let currentUrl = validateFetchUrl(input.url)
  let method: HttpFetchMethod = input.method ?? 'GET'

  if (method === 'GET' && input.body !== undefined) {
    throw new HttpFetchError(
      agentError('validation', 'GET requests cannot include a request body', {
        retryable: true,
      }),
    )
  }

  const baseHeaders = sanitizeCallerHeaders(input.headers)
  let serializedBody: string | undefined
  if (input.body !== undefined) {
    if (typeof input.body === 'string') {
      serializedBody = input.body
    } else {
      serializedBody = JSON.stringify(input.body)
      if (!hasHeader(baseHeaders, 'content-type')) {
        baseHeaders['Content-Type'] = 'application/json'
      }
    }
  }

  const timeoutMs = clampTimeout(input.timeoutMs)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs)
  const onParentAbort = () => controller.abort(options.signal?.reason)
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer)
      throw new HttpFetchError(
        agentError('unavailable', 'Request was aborted', { retryable: false }),
      )
    }
    options.signal.addEventListener('abort', onParentAbort, { once: true })
  }

  try {
    let redirects = 0
    while (true) {
      const host = currentUrl.hostname.toLowerCase()
      const headers: Record<string, string> = { ...baseHeaders }
      deleteHeader(headers, 'user-agent')
      headers['User-Agent'] = 'XMCL/agent'
      if (!hasHeader(headers, 'accept')) {
        headers['Accept'] = 'application/json'
      }

      let hadModrinthAuth = false
      if (host === 'api.curseforge.com') {
        const apiKey = options.getCurseforgeApiKey?.()?.trim()
        if (!apiKey) {
          throw new HttpFetchError(
            agentError('unavailable', 'CurseForge API key is not configured on this launcher host', {
              retryable: false,
            }),
          )
        }
        headers['x-api-key'] = apiKey
      } else if (host === 'api.modrinth.com') {
        const auth = await options.getModrinthAuthorization?.()
        if (auth && auth.trim().length > 0) {
          headers['Authorization'] = auth.trim()
          hadModrinthAuth = true
        }
      }

      let response: Response
      try {
        response = await fetchImpl(currentUrl.toString(), {
          method,
          headers,
          body: serializedBody,
          redirect: 'manual',
          signal: controller.signal,
        })
      } catch (error) {
        if (controller.signal.aborted) {
          throw new HttpFetchError(
            agentError('unavailable', `HTTP request timed out or was aborted after ${timeoutMs}ms`, {
              retryable: true,
            }),
          )
        }
        const message = error instanceof Error ? error.message : String(error)
        const apiKey = options.getCurseforgeApiKey?.()?.trim()
        const sanitized = apiKey ? message.split(apiKey).join('[REDACTED]') : message
        throw new HttpFetchError(
          agentError('unavailable', `HTTP request failed: ${sanitized}`, { retryable: true }),
        )
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location')
        if (location) {
          if (redirects >= MAX_FETCH_REDIRECTS) {
            throw new HttpFetchError(
              agentError('unavailable', `Too many redirects (exceeded ${MAX_FETCH_REDIRECTS})`, {
                retryable: false,
              }),
            )
          }
          redirects += 1
          const nextUrl = new URL(location, currentUrl)
          currentUrl = validateFetchUrl(nextUrl.toString())
          if (response.status === 303) {
            method = 'GET'
            serializedBody = undefined
            deleteHeader(baseHeaders, 'content-type')
          }
          await response.body?.cancel().catch(() => {})
          continue
        }
      }

      const contentType = response.headers.get('content-type') ?? ''
      const { text, truncated } = await readBodyCapped(response, maxBytes)
      let body: unknown = text
      if (!truncated && contentType.toLowerCase().includes('json') && text.trim().length > 0) {
        try {
          body = JSON.parse(text)
        } catch {
          body = text
        }
      }

      const hint =
        response.status === 401 && host === 'api.modrinth.com' && !hadModrinthAuth
          ? 'Sign in to Modrinth in XMCL settings to use authenticated Modrinth endpoints.'
          : undefined

      return {
        status: response.status,
        statusText: response.statusText,
        ok: response.ok,
        url: currentUrl.toString(),
        contentType,
        truncated,
        body,
        ...(hint ? { hint } : {}),
      }
    }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onParentAbort)
  }
}
