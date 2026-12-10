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
    const offers = await svc.listDedicatedRentalOffers()
    expect(offers).toHaveLength(1)
    expect(calls[0].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/offers')
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('DPoP tok-dpop')
    expect(headers.DPoP).toBe('proof:GET:https://api-staging.xmcl.app/v1/dedicated-rental/offers')

    await svc.startDedicatedRentalService('dsvc_1', 'idem-start-1')
    expect(calls[1].url).toBe('https://api-staging.xmcl.app/v1/dedicated-rental/services/dsvc_1/start')
    const startHeaders = calls[1].init?.headers as Record<string, string> | undefined
    expect(startHeaders?.['Idempotency-Key']).toBe('idem-start-1')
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
})
