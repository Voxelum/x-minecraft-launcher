import { describe, expect, it, vi } from 'vitest'
import { XMCL_API_ENVIRONMENT_FLIGHT } from '@xmcl/runtime-api'

vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherApp: class {},
  LauncherAppKey: Symbol('LauncherAppKey'),
}))

vi.mock('~/service', () => ({
  AbstractService: class {
    app: any
    constructor(app: any) {
      this.app = app
    }
  },
  ExposeServiceKey: () => () => {},
  Singleton: () => () => {},
}))

vi.mock('~/instanceIO', () => ({
  InstanceManifestService: class {},
}))

vi.mock('~/xmclAccount', () => ({
  kXmclSessionAuthorization: Symbol('xmcl-session-authorization'),
  XmclAccountService: class {},
}))

const { kXmclSessionAuthorization } = await import('~/xmclAccount')
const { DedicatedRentalService } = await import('./DedicatedRentalService')

describe('DedicatedRentalService', () => {
  it.each(['saving', 'recovery_required'])('blocks destructive requests during %s', async (saveStatus) => {
    const fetch = vi.fn()
    const svc = new DedicatedRentalService({ fetch } as any, {} as any)
    vi.spyOn(svc, 'getDedicatedRentalService').mockResolvedValue({ service: { status: 'active', saveStatus } } as any)
    await expect(svc.resetDedicatedRentalWorld('id')).rejects.toMatchObject({ status: 409 })
    await expect(svc.uploadDedicatedRentalWorld({ serviceId: 'id', sourcePath: '' })).rejects.toMatchObject({ status: 409 })
    await expect(svc.releaseDedicatedRentalService('id', true)).rejects.toMatchObject({ status: 409 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('routes requests to staging origin with DPoP proof and Idempotency-Key', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const app = {
      fetch: vi.fn(async (input: string | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init })
        return new Response(
          JSON.stringify({
            offers: [
              {
                offerId: 'dedicated-tpe-4g',
                version: 1,
                displayName: 'Dedicated 2 vCPU / 4 GiB (Taipei II)',
                provider: 'lightnode',
                regionCode: 'cn-taiwan-2',
                zoneCode: 'cn-taiwan-2-a',
                packageCode: 'intel-c2m4-bgp-t2000-s50-d100',
                vcpu: 2,
                memoryGiB: 4,
                maxStorageGiB: 10,
                currency: 'USD',
                monthlyBaseMinor: 499,
                hourlyMinor: 25,
                minimumSeconds: 3600,
              },
            ],
          }),
          { status: 200 },
        )
      }),
      getLogger: () => ({ warn: vi.fn(), log: vi.fn(), error: vi.fn() }),
      registry: {
        get: vi.fn().mockResolvedValue({
          [XMCL_API_ENVIRONMENT_FLIGHT]: 'staging',
        }),
      },
    }
    const account = {
      [kXmclSessionAuthorization]: vi.fn(async ({ method, url }) => ({
        accessToken: 'tok-dpop',
        accountId: 'acct_1',
        tokenType: 'DPoP' as const,
        dpopProof: `proof:${method}:${url}`,
      })),
    }

    const svc = new DedicatedRentalService(app as any, account as any)
    const catalog = await svc.getDedicatedRentalCatalog()
    expect(catalog.offers).toHaveLength(1)
    expect(catalog.dnsBaseDomain).toBe('play-staging.xmcl.app')
    expect(calls[0].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/offers')
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('DPoP tok-dpop')
    expect(headers.DPoP).toBe('proof:GET:https://api-staging.xmcl.app/v1/dedicated-rental/offers')

    await svc.startDedicatedRentalService('dsvc_1', 'idem-start-1')
    expect(calls[1].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1/start')
    const startHeaders = calls[1].init?.headers as Record<string, string> | undefined
    expect(startHeaders?.['Idempotency-Key']).toBe('idem-start-1')
    await svc.startDedicatedRentalService('dsvc_1', 'idem-start-1')
    expect(calls[2].url).toBe(calls[1].url)
    expect(calls[2].init?.headers).toMatchObject({ 'Idempotency-Key': 'idem-start-1' })
  })

  it('pins a stop to the displayed generation and only reads back a lost acknowledgement', async () => {
    const run = { serviceId: 's1', generation: 3, desiredState: 'stop', stage: 'stopping' }
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValueOnce(Response.json({ service: { serviceId: 's1', generation: 3 }, activeAllocation: run }))
    const svc = new DedicatedRentalService({
      fetch,
      registry: { get: async () => ({ [XMCL_API_ENVIRONMENT_FLIGHT]: 'staging' }) },
    } as any, { [kXmclSessionAuthorization]: async () => ({ tokenType: 'Bearer', accessToken: 'test' }) } as any)
    await expect(svc.stopDedicatedRentalService('s1', 'stop-s1-g3', 3)).resolves.toEqual(run)
    const url = 'https://api-staging.xmcl.app/v1/dedicated-rental/services/s1'
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenNthCalledWith(1, `${url}/stop?generation=3`, expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ 'Idempotency-Key': 'stop-s1-g3' }),
    }))
    expect(fetch).toHaveBeenNthCalledWith(2, url, expect.objectContaining({ method: 'GET' }))
  })

  it.each([
    { generation: 4, desiredState: 'stop', stage: 'stopping' },
    { generation: 3, desiredState: 'running', stage: 'ready' },
    undefined,
  ])('never treats a different or unconfirmed run as a stop receipt: %o', async (activeAllocation) => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ error: 'internal_error' }, { status: 500 }))
    const svc = new DedicatedRentalService({
      fetch, registry: { get: async () => ({}) },
    } as any, { [kXmclSessionAuthorization]: async () => ({ tokenType: 'Bearer', accessToken: 'test' }) } as any)
    vi.spyOn(svc, 'getDedicatedRentalService').mockResolvedValue({
      service: { serviceId: 's1', generation: 3 },
      activeAllocation: activeAllocation && { serviceId: 's1', ...activeAllocation },
    } as any)
    await expect(svc.stopDedicatedRentalService('s1', 'stop-s1-g3', 3)).rejects.toMatchObject({ status: 500 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid generations before sending a stop and leaves legacy calls unmodified', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ error: 'stale_allocation' }, { status: 409 }))
    const svc = new DedicatedRentalService({ fetch, registry: { get: async () => ({}) } } as any,
      { [kXmclSessionAuthorization]: async () => ({ tokenType: 'Bearer', accessToken: 'test' }) } as any)
    await expect(svc.stopDedicatedRentalService('s1', 'stop', 0)).rejects.toMatchObject({ status: 400 })
    expect(fetch).not.toHaveBeenCalled()
    await expect(svc.stopDedicatedRentalService('s1', 'stop')).rejects.toMatchObject({ status: 409 })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toMatch(/\/s1\/stop$/)
  })

  it('rejects unauthenticated calls cleanly', async () => {
    const app = {
      fetch: vi.fn(),
      getLogger: () => ({ warn: vi.fn() }),
      registry: { get: vi.fn().mockResolvedValue({}) },
    }
    const account = {
      [kXmclSessionAuthorization]: vi.fn().mockResolvedValue(undefined),
    }

    const svc = new DedicatedRentalService(app as any, account as any)
    await expect(svc.listDedicatedRentalServices()).rejects.toThrow('Sign in to manage dedicated servers.')
    expect(app.fetch).not.toHaveBeenCalled()
  })

  it('uses registry.getOrCreate(InstanceManifestService) when deploying an instance', async () => {
    const getInstanceManifest = vi.fn().mockResolvedValue({
      runtime: { minecraft: '1.20.1', fabricLoader: '0.16.10' },
      files: [
        {
          path: 'mods/fabric-api.jar',
          hashes: { sha1: 'aaa', sha256: 'bbb' },
          size: 123,
          downloads: ['https://cdn.modrinth.com/data/P7dR8mSH/versions/yrEIcolH/fabric-api.jar'],
          modrinth: { projectId: 'P7dR8mSH', versionId: 'yrEIcolH' },
        },
      ],
    })
    const getOrCreate = vi.fn().mockResolvedValue({ getInstanceManifest })
    const app = {
      fetch: vi.fn(async () => new Response(JSON.stringify({ serviceId: 'dsvc_1' }), { status: 200 })),
      getLogger: () => ({ warn: vi.fn(), log: vi.fn(), error: vi.fn() }),
      registry: {
        get: vi.fn().mockResolvedValue({
          [XMCL_API_ENVIRONMENT_FLIGHT]: 'staging',
        }),
        getOrCreate,
      },
    }
    const account = {
      [kXmclSessionAuthorization]: vi.fn(async () => ({
        accessToken: 'tok',
        accountId: 'acct_1',
        tokenType: 'Bearer' as const,
      })),
    }

    const svc = new DedicatedRentalService(app as any, account as any)
    vi.spyOn(svc, 'getDedicatedRentalService').mockResolvedValue({ service: { status: 'active' } } as any)
    const res = await svc.deployInstanceToDedicatedRental({
      serviceId: 'dsvc_1',
      instancePath: '/tmp/inst',
    })
    expect(getOrCreate).toHaveBeenCalledTimes(1)
    expect(getInstanceManifest).toHaveBeenCalledWith({
      path: '/tmp/inst',
      hashes: ['sha1', 'sha256'],
    })
    expect(res.remoteModCount).toBe(1)
    expect(res.bundledModCount).toBe(0)
  })

  it('sends PUT /subdomain when updating dedicated rental subdomain and resolves staging dnsBaseDomain', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const app = {
      fetch: vi.fn(async (input: string | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init })
        if (String(input).endsWith('/offers')) {
          return new Response(JSON.stringify({ offers: [] }), { status: 200 })
        }
        return new Response(
          JSON.stringify({
            serviceId: 'dsvc_1',
            subdomain: 'my-smp',
            hostname: 'my-smp.play-staging.xmcl.app',
          }),
          { status: 200 },
        )
      }),
      getLogger: () => ({ warn: vi.fn(), log: vi.fn(), error: vi.fn() }),
      registry: {
        get: vi.fn().mockResolvedValue({
          [XMCL_API_ENVIRONMENT_FLIGHT]: 'staging',
        }),
      },
    }
    const account = {
      [kXmclSessionAuthorization]: vi.fn(async () => ({
        accessToken: 'tok',
        accountId: 'acct_1',
        tokenType: 'Bearer' as const,
      })),
    }

    const svc = new DedicatedRentalService(app as any, account as any)
    const catalog = await svc.getDedicatedRentalCatalog()
    expect(catalog.dnsBaseDomain).toBe('play-staging.xmcl.app')

    const updated = await svc.updateDedicatedRentalSubdomain('dsvc_1', ' my-smp ')
    expect(updated.subdomain).toBe('my-smp')
    expect(updated.hostname).toBe('my-smp.play-staging.xmcl.app')
    expect(calls[1].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1/subdomain')
    expect(calls[1].init?.method).toBe('PUT')
    expect(calls[1].init?.body).toBe(JSON.stringify({ subdomain: 'my-smp' }))
  })

  it('only accepts a recovery download for the explicitly requested revision and never promotes it', async () => {
    const fetch = vi.fn(async (_input: string | URL, _init?: RequestInit) => Response.json({ source: 'recovery', revisionId: 'r2' }))
    const app = { fetch, registry: { get: vi.fn().mockResolvedValue({ [XMCL_API_ENVIRONMENT_FLIGHT]: 'staging' }) } }
    const account = { [kXmclSessionAuthorization]: vi.fn().mockResolvedValue({ accessToken: 'test', accountId: 'acct_1', tokenType: 'Bearer' }) }
    const svc = new DedicatedRentalService(app as any, account as any)
    const request = () => svc.getDedicatedRentalWorldDownload('s1', { source: 'recovery', revisionId: 'r2' })
    await expect(request()).resolves.toMatchObject({ revisionId: 'r2' })
    for (const response of [{ source: 'canonical', revisionId: 'r2' }, { revisionId: 'r2' }, { source: 'recovery', revisionId: 'r1' }]) {
      fetch.mockResolvedValueOnce(Response.json(response))
      await expect(request()).rejects.toMatchObject({ status: 409 })
    }
    expect(fetch).toHaveBeenCalledTimes(4)
    for (const [url, init] of fetch.mock.calls) {
      expect(String(url)).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/services/s1/world/download?source=recovery')
      expect(init?.method).toBe('GET')
    }
  })

  it('supports P1 endpoints: update, cancel, console read/command, world download/reset', async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = []
    const app = {
      fetch: vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push({ url, method: init?.method, body: init?.body as string | undefined })
        if (url.endsWith('/console') && init?.method === 'GET') {
          return new Response(
            JSON.stringify({
              allocationId: 'alloc_1',
              stage: 'ready',
              lines: ['[Server thread/INFO]: Done!'],
              onlinePlayers: 2,
              onlinePlayerNames: ['Steve', 'Alex'],
            }),
            { status: 200 },
          )
        }
        if (url.endsWith('/console') && init?.method === 'POST') {
          return new Response(JSON.stringify({ ok: true, commandId: 'cmd_1' }), { status: 200 })
        }
        if (url.endsWith('/world/download')) {
          return new Response(
            JSON.stringify({
              url: 'https://blob.example/world.tar.zst',
              revisionId: 'rev_1',
              sizeBytes: 1024,
              sha256: 'a'.repeat(64),
              committedAt: '2026-01-01T00:00:00Z',
              expiresAt: '2026-01-01T01:00:00Z',
            }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({ serviceId: 'dsvc_1', status: 'active' }), { status: 200 })
      }),
      getLogger: () => ({ warn: vi.fn(), log: vi.fn(), error: vi.fn() }),
      registry: {
        get: vi.fn().mockResolvedValue({ [XMCL_API_ENVIRONMENT_FLIGHT]: 'staging' }),
      },
    }
    const account = {
      [kXmclSessionAuthorization]: vi.fn(async () => ({
        accessToken: 'tok',
        accountId: 'acct_1',
        tokenType: 'Bearer' as const,
      })),
    }

    const svc = new DedicatedRentalService(app as any, account as any)

    await svc.updateDedicatedRentalService('dsvc_1', {
      name: ' My SMP ',
      idleAutoStopMinutes: 30,
      difficulty: 'hard',
      pvp: true,
    })
    expect(calls[0]).toEqual({
      url: 'https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1',
      method: 'PATCH',
      body: JSON.stringify({ name: 'My SMP', idleAutoStopMinutes: 30, difficulty: 'hard', pvp: true }),
    })

    const consoleSnap = await svc.getDedicatedRentalConsole('dsvc_1')
    expect(consoleSnap.onlinePlayers).toBe(2)
    expect(consoleSnap.lines).toEqual(['[Server thread/INFO]: Done!'])
    expect(calls[1].method).toBe('GET')

    const cmdRes = await svc.sendDedicatedRentalConsoleCommand('dsvc_1', ' op Steve ')
    expect(cmdRes).toEqual({ ok: true, commandId: 'cmd_1' })
    expect(calls[2]).toEqual({
      url: 'https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1/console',
      method: 'POST',
      body: JSON.stringify({ command: 'op Steve' }),
    })

    const dl = await svc.getDedicatedRentalWorldDownload('dsvc_1')
    expect(dl.revisionId).toBe('rev_1')
    expect(calls[3].method).toBe('GET')

    vi.spyOn(svc, 'getDedicatedRentalService').mockResolvedValue({ service: { status: 'active' } } as any)
    await svc.resetDedicatedRentalWorld('dsvc_1')
    expect(calls[4].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1/world/reset')
    expect(calls[4].method).toBe('POST')

    vi.mocked(svc.getDedicatedRentalService).mockResolvedValue({ service: { status: 'past_due', saveStatus: 'recovery_required' } } as any)
    await svc.cancelDedicatedRentalService('dsvc_1')
    expect(svc.getDedicatedRentalService).toHaveBeenCalledTimes(1)
    expect(calls[5].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1/cancel')
    expect(calls[5].method).toBe('POST')
  })
})
