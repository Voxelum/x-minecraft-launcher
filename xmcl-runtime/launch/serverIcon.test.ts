import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { materializeServerIcon, pickServerIconSource } from './serverIcon'

describe('pickServerIconSource', () => {
  it('prefers the picker selection over everything', () => {
    expect(
      pickServerIconSource({ serverIcon: 'sel.png', instanceIcon: 'icon.png', serverIconFileExists: true }),
    ).toBe('picker')
  })

  it('preserves an existing server-icon.png when nothing is picked', () => {
    expect(pickServerIconSource({ instanceIcon: 'icon.png', serverIconFileExists: true })).toBe('preserve')
  })

  it('falls back to the instance icon', () => {
    expect(pickServerIconSource({ instanceIcon: 'icon.gif', serverIconFileExists: false })).toBe('instance')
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

  it('seeds server-icon.png from the instance icon when missing', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'icon.png'), 'INSTANCE-BYTES')
    const written = await materializeServerIcon(noFetch, { path: dir, icon: 'icon.png' }, gameDir)
    expect(written).toBe(true)
    expect(readFileSync(join(gameDir, 'server-icon.png'), 'utf-8')).toBe('INSTANCE-BYTES')
  })

  it('never overwrites a server-icon.png that already exists', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'icon.png'), 'INSTANCE-BYTES')
    writeFileSync(join(gameDir, 'server-icon.png'), 'BUNDLED-BYTES')
    const written = await materializeServerIcon(noFetch, { path: dir, icon: 'icon.png' }, gameDir)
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
    const written = await materializeServerIcon(noFetch, { path: dir, icon: dataUrl }, gameDir)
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
