import { describe, expect, it } from 'vitest'
import { matchServerMods, resolveInitialServerMods } from './serverMods'

describe('serverMods', () => {
  const clientMods = [
    { path: '/inst/mods/a.jar', fileName: 'a.jar', ino: 101, hash: 'hash-a' },
    { path: '/inst/mods/b.jar', fileName: 'b.jar', ino: 102, hash: 'hash-b' },
    { path: '/inst/mods/c.jar', fileName: 'c.jar', ino: 103, hash: 'hash-c' },
  ]

  it('matches server mods by ino, hash, or fileName fallback', () => {
    const serverMods = [
      { path: '/inst/server/mods/a.jar', fileName: 'a.jar', ino: 101, hash: 'other' }, // ino match
      { path: '/inst/server/mods/b-copy.jar', fileName: 'b-copy.jar', ino: 999, hash: 'hash-b' }, // hash match
      { path: '/inst/server/mods/C.JAR', fileName: 'C.JAR', ino: 888, hash: 'different' }, // fileName match
    ]

    expect(matchServerMods(clientMods, serverMods)).toEqual(clientMods)
  })

  it('prefers saved serverConfig.mods over stale server/mods on disk', () => {
    const staleServerMods = [
      { path: '/inst/server/mods/a.jar', fileName: 'a.jar', ino: 101, hash: 'hash-a' },
    ]
    const result = resolveInitialServerMods(
      clientMods,
      staleServerMods,
      ['/inst/mods/b.jar', '/inst/mods/c.jar'],
      () => [clientMods[0]],
    )

    expect(result.locked).toBe(false)
    expect(result.selected.map(m => m.path)).toEqual(['/inst/mods/b.jar', '/inst/mods/c.jar'])
  })

  it('falls back to disk server/mods locked when no serverConfig.mods exists', () => {
    const diskServerMods = [
      { path: '/inst/server/mods/b.jar', fileName: 'b.jar', ino: 999, hash: 'hash-b' },
    ]
    const result = resolveInitialServerMods(
      clientMods,
      diskServerMods,
      undefined,
      () => clientMods,
    )

    expect(result.locked).toBe(true)
    expect(result.selected.map(m => m.path)).toEqual(['/inst/mods/b.jar'])
  })
})
