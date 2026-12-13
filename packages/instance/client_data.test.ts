import { describe, expect, it } from 'vitest'
import {
  LocalModpackUpstreamSchema,
  InstanceUpstreamSchema,
  isUpstreamSameOrigin,
  findInstanceForModpack,
  isClientDataPath,
} from './index'

describe('LocalModpackUpstreamSchema', () => {
  it('parses local-modpack upstream with optional fields', () => {
    const parsed = InstanceUpstreamSchema.parse({
      type: 'local-modpack',
      id: 'pack-uuid-123',
      version: '1.2.0',
      name: 'Friends SMP',
    })
    expect(parsed).toEqual({
      type: 'local-modpack',
      id: 'pack-uuid-123',
      version: '1.2.0',
      name: 'Friends SMP',
    })
    expect(LocalModpackUpstreamSchema.parse({ type: 'local-modpack', id: 'abc' })).toEqual({
      type: 'local-modpack',
      id: 'abc',
    })
  })

  it('matches same-origin local-modpack upstreams by id regardless of version or name', () => {
    const v1 = { type: 'local-modpack' as const, id: 'pack-1', version: '1.0.0', name: 'Pack v1' }
    const v2 = { type: 'local-modpack' as const, id: 'pack-1', version: '2.0.0', name: 'Pack v2' }
    const other = { type: 'local-modpack' as const, id: 'pack-2', version: '1.0.0', name: 'Pack v1' }

    expect(isUpstreamSameOrigin(v1, v2)).toBe(true)
    expect(isUpstreamSameOrigin(v1, other)).toBe(false)
    expect(isUpstreamSameOrigin(v1, { type: 'modrinth-modpack', projectId: 'pack-1', versionId: 'v1' })).toBe(false)
  })

  it('finds existing instance by local-modpack upstream even when renamed', () => {
    const instances = [
      {
        path: '/instances/my-custom-name',
        name: 'My Renamed SMP',
        upstream: { type: 'local-modpack' as const, id: 'pack-uuid-1', version: '1.0.0' },
      },
      {
        path: '/instances/other',
        name: 'Other Pack',
      },
    ]

    const matched = findInstanceForModpack(instances, {
      upstream: { type: 'local-modpack', id: 'pack-uuid-1', version: '2.0.0' },
      name: 'Friends SMP v2',
    })
    expect(matched?.path).toBe('/instances/my-custom-name')
  })
})

describe('isClientDataPath', () => {
  it('matches personal client settings and map/world/screenshot directories', () => {
    expect(isClientDataPath('options.txt')).toBe(true)
    expect(isClientDataPath('optionsof.txt')).toBe(true)
    expect(isClientDataPath('optionsshaders.txt')).toBe(true)
    expect(isClientDataPath('servers.dat')).toBe(true)
    expect(isClientDataPath('XaeroWaypoints/server/dim%0/mw$default_1.txt')).toBe(true)
    expect(isClientDataPath('XaeroWorldMap\\server\\region.zip')).toBe(true)
    expect(isClientDataPath('xaero/minimap/config.txt')).toBe(true)
    expect(isClientDataPath('journeymap/data/mp/server/waypoints/home.json')).toBe(true)
    expect(isClientDataPath('voxelmap/server.points')).toBe(true)
    expect(isClientDataPath('saves/MyWorld/level.dat')).toBe(true)
    expect(isClientDataPath('screenshots/2026-01-01.png')).toBe(true)
    expect(isClientDataPath('./OPTIONS.TXT')).toBe(true)
  })

  it('does not match mods, configs, or resourcepacks', () => {
    expect(isClientDataPath('mods/sodium-0.5.8.jar')).toBe(false)
    expect(isClientDataPath('config/sodium-options.json')).toBe(false)
    expect(isClientDataPath('resourcepacks/my-pack.zip')).toBe(false)
    expect(isClientDataPath('')).toBe(false)
  })
})
