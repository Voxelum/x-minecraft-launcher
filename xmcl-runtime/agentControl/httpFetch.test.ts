import { describe, expect, it, vi } from 'vitest'
import {
  ALLOWED_FETCH_HOSTS,
  executeAllowedHttpFetch,
  HttpFetchError,
  validateFetchUrl,
} from './httpFetch'

describe('httpFetch', () => {
  it('validates allowed HTTPS URLs and rejects disallowed schemes, ports, credentials, IPs, and hosts', () => {
    expect(validateFetchUrl('https://api.modrinth.com/v2/project/sodium').hostname).toBe('api.modrinth.com')
    expect(validateFetchUrl('https://api.curseforge.com:443/v1/mods/123').hostname).toBe('api.curseforge.com')
    expect(ALLOWED_FETCH_HOSTS.has('launchermeta.mojang.com')).toBe(true)

    expect(() => validateFetchUrl('not a url')).toThrow(HttpFetchError)
    expect(() => validateFetchUrl('http://api.modrinth.com/v2/project/sodium')).toThrow(/https:\/\//)
    expect(() => validateFetchUrl('https://user:pass@api.modrinth.com/v2/project/sodium')).toThrow(/credentials/)
    expect(() => validateFetchUrl('https://api.modrinth.com:8443/v2/project/sodium')).toThrow(/Non-443/)
    expect(() => validateFetchUrl('https://127.0.0.1/test')).toThrow(/IP address/)
    expect(() => validateFetchUrl('https://[::1]/test')).toThrow(/IP address/)
    expect(() => validateFetchUrl('https://example.com/test')).toThrow(/not in the allowed fetch host list/)
  })

  it('strips caller auth headers and injects CurseForge API key or errors when missing', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>
      expect(headers['x-api-key']).toBe('cf-secret-key')
      expect(headers['Authorization']).toBeUndefined()
      expect(headers['Cookie']).toBeUndefined()
      expect(headers['User-Agent']).toBe('XMCL/agent')
      expect(headers['Accept']).toBe('application/json')
      expect(headers['X-Custom']).toBe('ok')
      return new Response(JSON.stringify({ data: { id: 123 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    const result = await executeAllowedHttpFetch(
      {
        url: 'https://api.curseforge.com/v1/mods/123',
        headers: {
          Authorization: 'Bearer attacker',
          'x-api-key': 'attacker-key',
          Cookie: 'a=b',
          'X-Custom': 'ok',
        },
      },
      {
        fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
        getCurseforgeApiKey: () => 'cf-secret-key',
      },
    )

    expect(result.ok).toBe(true)
    expect(result.body).toEqual({ data: { id: 123 } })
    expect(result.truncated).toBe(false)

    await expect(
      executeAllowedHttpFetch(
        { url: 'https://api.curseforge.com/v1/mods/123' },
        {
          fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
          getCurseforgeApiKey: () => undefined,
        },
      ),
    ).rejects.toThrow(/CurseForge API key is not configured/)
  })

  it('injects Modrinth Authorization when signed in and adds hint on 401 when unsigned', async () => {
    const fetchAuth = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>
      expect(headers['Authorization']).toBe('Bearer mrp_token')
      return new Response(JSON.stringify({ id: 'u1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    const authed = await executeAllowedHttpFetch(
      { url: 'https://api.modrinth.com/v2/user' },
      {
        fetchImpl: fetchAuth as unknown as typeof globalThis.fetch,
        getModrinthAuthorization: async () => 'Bearer mrp_token',
      },
    )
    expect(authed.ok).toBe(true)
    expect(authed.hint).toBeUndefined()

    const fetch401 = vi.fn(async () =>
      new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const unauthed = await executeAllowedHttpFetch(
      { url: 'https://api.modrinth.com/v2/user' },
      {
        fetchImpl: fetch401 as unknown as typeof globalThis.fetch,
        getModrinthAuthorization: async () => undefined,
      },
    )
    expect(unauthed.status).toBe(401)
    expect(unauthed.hint).toMatch(/Sign in to Modrinth/)
  })

  it('validates redirects, strips cross-host credentials, and handles 303 method switch', async () => {
    const seenHeaders: Array<Record<string, string>> = []
    const seenMethods: string[] = []
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      seenHeaders.push({ ...(init?.headers as Record<string, string>) })
      seenMethods.push(init?.method ?? 'GET')
      if (String(url).includes('api.curseforge.com')) {
        return new Response(null, {
          status: 303,
          headers: { location: 'https://api.modrinth.com/v2/project/sodium' },
        })
      }
      return new Response(JSON.stringify({ slug: 'sodium' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    const result = await executeAllowedHttpFetch(
      {
        url: 'https://api.curseforge.com/v1/mods',
        method: 'POST',
        body: { modIds: [1] },
      },
      {
        fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
        getCurseforgeApiKey: () => 'cf-secret',
        getModrinthAuthorization: async () => undefined,
      },
    )

    expect(result.url).toBe('https://api.modrinth.com/v2/project/sodium')
    expect(seenMethods).toEqual(['POST', 'GET'])
    expect(seenHeaders[0]!['x-api-key']).toBe('cf-secret')
    expect(seenHeaders[1]!['x-api-key']).toBeUndefined()

    const badRedirect = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example.com/leak' },
      }),
    )
    await expect(
      executeAllowedHttpFetch(
        { url: 'https://api.modrinth.com/v2/project/sodium' },
        { fetchImpl: badRedirect as unknown as typeof globalThis.fetch },
      ),
    ).rejects.toThrow(/not in the allowed fetch host list/)
  })

  it('caps response bytes cleanly and rejects body on GET', async () => {
    await expect(
      executeAllowedHttpFetch({
        url: 'https://api.modrinth.com/v2/project/sodium',
        method: 'GET',
        body: { nope: true },
      }),
    ).rejects.toThrow(/GET requests cannot include a request body/)

    const bigPayload = 'x'.repeat(200)
    const fetchImpl = vi.fn(async () =>
      new Response(bigPayload, {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      }),
    )
    const result = await executeAllowedHttpFetch(
      { url: 'https://api.modrinth.com/v2/project/sodium' },
      {
        fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
        maxResponseBytes: 64,
      },
    )
    expect(result.truncated).toBe(true)
    expect(typeof result.body).toBe('string')
    expect((result.body as string).length).toBe(64)
  })
})
