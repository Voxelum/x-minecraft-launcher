import { describe, expect, it } from 'vitest'
import { resolveExportLocalUpstream, resolveOpenedModpackUpstream } from './localModpackUpstream'

describe('localModpackUpstream helpers', () => {
  it('generates and persists a stable packId when exporting a custom pack without upstream', () => {
    const first = resolveExportLocalUpstream({
      name: 'Friends SMP',
      version: '1.0.0',
      generateId: () => 'uuid-1',
    })
    expect(first).toEqual({
      upstream: {
        type: 'local-modpack',
        id: 'uuid-1',
        version: '1.0.0',
        name: 'Friends SMP',
      },
      packIdToPersist: 'uuid-1',
    })

    // Re-exporting v2 reuses persisted metadataPackId and does not re-persist
    const second = resolveExportLocalUpstream({
      metadataPackId: 'uuid-1',
      name: 'Friends SMP',
      version: '2.0.0',
      generateId: () => 'uuid-2',
    })
    expect(second).toEqual({
      upstream: {
        type: 'local-modpack',
        id: 'uuid-1',
        version: '2.0.0',
        name: 'Friends SMP',
      },
      packIdToPersist: undefined,
    })
  })

  it('preserves existing market upstream on export', () => {
    const market = { type: 'modrinth-modpack' as const, projectId: 'proj', versionId: 'ver' }
    const result = resolveExportLocalUpstream({
      instanceUpstream: market,
      version: '2.0.0',
    })
    expect(result).toEqual({ upstream: market })
  })

  it('preserves local-modpack upstream from xmcl.json when opening an uncached archive', () => {
    const xmclUpstream = {
      type: 'local-modpack' as const,
      id: 'uuid-1',
      version: '2.0.0',
      name: 'Friends SMP',
    }
    expect(resolveOpenedModpackUpstream(undefined, xmclUpstream)).toEqual(xmclUpstream)

    const cachedMarket = { type: 'modrinth-modpack' as const, projectId: 'proj', versionId: 'ver' }
    expect(resolveOpenedModpackUpstream(cachedMarket, xmclUpstream)).toEqual(cachedMarket)
  })
})
