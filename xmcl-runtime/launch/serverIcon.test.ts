import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { materializeServerIcon, pickServerIconSource, seedServerIconFromInstanceIcon } from './serverIcon'

describe('pickServerIconSource', () => {
  it('prefers the picker selection over everything', () => {
    expect(
      pickServerIconSource({ serverIcon: 'sel.png', serverIconFileExists: true }),
    ).toBe('picker')
  })

  it('preserves an existing server-icon.png when nothing is picked', () => {
    expect(pickServerIconSource({ serverIconFileExists: true })).toBe('preserve')
  })

  it('writes nothing when there is no source at all', () => {
    expect(pickServerIconSource({ serverIconFileExists: false })).toBeUndefined()
  })
})

describe('materializeServerIcon', () => {
  let dir = ''
  const noFetch = { fetch: async () => { throw new Error('unexpected fetch') } }

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  it('writes nothing when nothing is picked and no file exists', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'icon.png'), 'INSTANCE-BYTES')
    const written = await materializeServerIcon(noFetch, { path: dir }, gameDir)
    expect(written).toBe(false)
    expect(existsSync(join(gameDir, 'server-icon.png'))).toBe(false)
  })

  it('never overwrites a server-icon.png that already exists', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'icon.png'), 'INSTANCE-BYTES')
    writeFileSync(join(gameDir, 'server-icon.png'), 'BUNDLED-BYTES')
    const written = await materializeServerIcon(noFetch, { path: dir }, gameDir)
    expect(written).toBe(false)
    expect(readFileSync(join(gameDir, 'server-icon.png'), 'utf-8')).toBe('BUNDLED-BYTES')
  })

  it('lets the picker selection overwrite an existing file', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'picked.png'), 'PICKED-BYTES')
    writeFileSync(join(gameDir, 'server-icon.png'), 'OLD-BYTES')
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: 'picked.png' } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(readFileSync(join(gameDir, 'server-icon.png'), 'utf-8')).toBe('PICKED-BYTES')
  })

  it('accepts data URL icons', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    const dataUrl = `data:image/png;base64,${Buffer.from('DATA-BYTES').toString('base64')}`
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: dataUrl } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(readFileSync(join(gameDir, 'server-icon.png'), 'utf-8')).toBe('DATA-BYTES')
  })

  it('does nothing when no source resolves', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    const written = await materializeServerIcon(noFetch, { path: dir }, gameDir)
    expect(written).toBe(false)
    expect(existsSync(join(gameDir, 'server-icon.png'))).toBe(false)
  })
})


describe('seedServerIconFromInstanceIcon', () => {
  let dir = ''
  const noFetch = { fetch: async () => { throw new Error('unexpected fetch') } }

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('copies the instance icon when the pack ships no server icon', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    writeFileSync(join(dir, 'icon.png'), 'instance-bytes')
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.png')
    expect(seeded).toBe(true)
    expect(readFileSync(join(dir, 'server-icon.png'), 'utf8')).toBe('instance-bytes')
  })

  it('keeps a bundled server icon untouched', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    writeFileSync(join(dir, 'server-icon.png'), 'bundled')
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.png')
    expect(seeded).toBe(false)
    expect(readFileSync(join(dir, 'server-icon.png'), 'utf8')).toBe('bundled')
  })

  it('writes nothing when the instance has no icon', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, undefined)
    expect(seeded).toBe(false)
    expect(existsSync(join(dir, 'server-icon.png'))).toBe(false)
  })

  it('writes nothing when the icon cannot be read', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'https://example.com/icon.png')
    expect(seeded).toBe(false)
    expect(existsSync(join(dir, 'server-icon.png'))).toBe(false)
  })
})
