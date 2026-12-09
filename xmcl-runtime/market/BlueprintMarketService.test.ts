import { NetworkException } from '@xmcl/runtime-api'
import { describe, expect, it, vi } from 'vitest'
import { BlueprintMarketService } from './BlueprintMarketService'

vi.mock('~/app', () => ({
  Inject: () => () => undefined,
  LauncherAppKey: Symbol('LauncherAppKey'),
}))

describe('BlueprintMarketService CMS search', () => {
  it.each([403, 503])('returns a typed HTTP %i error without surfacing the HTML body', async (status) => {
    const fetch = vi.fn().mockResolvedValue(new Response('<html>Cloudflare</html>', { status }))
    const service = new BlueprintMarketService({ fetch, getLogger: () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() }) } as any, {} as any)
    const search = service.search({ provider: 'cms', keyword: 'castle' })
    await expect(search).rejects.toBeInstanceOf(NetworkException)
    await expect(search).rejects.toMatchObject({
      message: `Failed to search creativemechanicserver.com: ${status}`,
      exception: { type: 'httpException', method: 'POST', statusCode: status, body: '' },
    })
  })
})
