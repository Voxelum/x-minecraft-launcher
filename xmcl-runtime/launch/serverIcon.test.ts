import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { materializeServerIcon, pickServerIconSource, seedServerIconFromInstanceIcon } from './serverIcon'

// Vanilla only decodes PNGs for server-icon.png; every planted payload needs
// the real signature or the server logs `Couldn't load server icon`.
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
const GIF_MAGIC = Buffer.from('GIF89a')
const pngBytes = (payload: string): Buffer => Buffer.concat([PNG_MAGIC, Buffer.from(payload)])
const bytesOf = (path: string): Buffer => readFileSync(path)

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
    writeFileSync(join(dir, 'picked.png'), pngBytes('PICKED-BYTES'))
    writeFileSync(join(gameDir, 'server-icon.png'), 'OLD-BYTES')
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: 'picked.png' } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(pngBytes('PICKED-BYTES'))).toBe(true)
  })

  it('refuses a picker selection that is not a PNG', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'picked.jpg'), Buffer.concat([JPEG_MAGIC, Buffer.from('PICKED-BYTES')]))
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: 'picked.jpg' } },
      gameDir,
    )
    expect(written).toBe(false)
    expect(existsSync(join(gameDir, 'server-icon.png'))).toBe(false)
  })

  it('converts a non-PNG picker pick through the host converter', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'picked.jpg'), Buffer.concat([JPEG_MAGIC, Buffer.from('PICKED-BYTES')]))
    const written = await materializeServerIcon(
      { ...noFetch, toPng: async () => pngBytes('CONVERTED') },
      { path: dir, serverConfig: { serverIcon: 'picked.jpg' } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(pngBytes('CONVERTED'))).toBe(true)
  })

  it('skips a non-PNG pick when the host converter fails', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(dir, 'picked.jpg'), Buffer.concat([JPEG_MAGIC, Buffer.from('PICKED-BYTES')]))
    const written = await materializeServerIcon(
      { ...noFetch, toPng: async () => undefined },
      { path: dir, serverConfig: { serverIcon: 'picked.jpg' } },
      gameDir,
    )
    expect(written).toBe(false)
    expect(existsSync(join(gameDir, 'server-icon.png'))).toBe(false)
  })

  it('accepts data URL icons', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    const dataUrl = `data:image/png;base64,${pngBytes('DATA-BYTES').toString('base64')}`
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: dataUrl } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(pngBytes('DATA-BYTES'))).toBe(true)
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
    writeFileSync(join(dir, 'icon.png'), pngBytes('instance-bytes'))
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.png')
    expect(seeded).toBe(true)
    expect(bytesOf(join(dir, 'server-icon.png')).equals(pngBytes('instance-bytes'))).toBe(true)
  })

  it('skips an instance icon that is not a PNG', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    writeFileSync(join(dir, 'icon.jpg'), Buffer.concat([JPEG_MAGIC, Buffer.from('instance-bytes')]))
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.jpg')
    expect(seeded).toBe(false)
    expect(existsSync(join(dir, 'server-icon.png'))).toBe(false)
  })

  it('converts a GIF instance icon when the host can', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    writeFileSync(join(dir, 'icon.gif'), Buffer.concat([GIF_MAGIC, Buffer.from('instance-bytes')]))
    const seeded = await seedServerIconFromInstanceIcon(
      { ...noFetch, toPng: async () => pngBytes('CONVERTED') },
      dir,
      'icon.gif',
    )
    expect(seeded).toBe(true)
    expect(bytesOf(join(dir, 'server-icon.png')).equals(pngBytes('CONVERTED'))).toBe(true)
  })

  it('skips an empty instance icon file', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    writeFileSync(join(dir, 'icon.png'), '')
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.png')
    expect(seeded).toBe(false)
    expect(existsSync(join(dir, 'server-icon.png'))).toBe(false)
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
