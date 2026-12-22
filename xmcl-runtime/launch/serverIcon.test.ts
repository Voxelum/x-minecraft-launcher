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
// A real PNG header so the IHDR size is parseable: magic, IHDR length, chunk
// type, then width/height as big-endian uint32s.
const pngWithSize = (width: number, height: number, payload: string): Buffer => {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(13, 0)
  header.write('IHDR', 4, 'ascii')
  const size = Buffer.alloc(8)
  size.writeUInt32BE(width, 0)
  size.writeUInt32BE(height, 4)
  return Buffer.concat([PNG_MAGIC, header, size, Buffer.from(payload)])
}
const png64 = (payload: string): Buffer => pngWithSize(64, 64, payload)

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
    writeFileSync(join(dir, 'picked.png'), png64('PICKED-BYTES'))
    writeFileSync(join(gameDir, 'server-icon.png'), 'OLD-BYTES')
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: 'picked.png' } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(png64('PICKED-BYTES'))).toBe(true)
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
      { ...noFetch, toPng: async () => png64('CONVERTED') },
      { path: dir, serverConfig: { serverIcon: 'picked.jpg' } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(png64('CONVERTED'))).toBe(true)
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
    const dataUrl = `data:image/png;base64,${png64('DATA-BYTES').toString('base64')}`
    const written = await materializeServerIcon(
      noFetch,
      { path: dir, serverConfig: { serverIcon: dataUrl } },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(png64('DATA-BYTES'))).toBe(true)
  })

  it('keeps an existing 64x64 png untouched', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(gameDir, 'server-icon.png'), png64('BUNDLED'))
    const written = await materializeServerIcon(noFetch, { path: dir }, gameDir)
    expect(written).toBe(false)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(png64('BUNDLED'))).toBe(true)
  })

  it('repairs a wrong-sized existing png through the converter', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-srvicon-'))
    const gameDir = join(dir, 'game')
    mkdirSync(gameDir)
    writeFileSync(join(gameDir, 'server-icon.png'), pngWithSize(256, 256, 'BUNDLED'))
    const written = await materializeServerIcon(
      { ...noFetch, toPng: async () => png64('REPAIRED') },
      { path: dir },
      gameDir,
    )
    expect(written).toBe(true)
    expect(bytesOf(join(gameDir, 'server-icon.png')).equals(png64('REPAIRED'))).toBe(true)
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
    writeFileSync(join(dir, 'icon.png'), png64('instance-bytes'))
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.png')
    expect(seeded).toBe(true)
    expect(bytesOf(join(dir, 'server-icon.png')).equals(png64('instance-bytes'))).toBe(true)
  })

  it('skips a wrong-sized instance icon when the host cannot convert', async () => {
    dir = mkdtempSync(join(tmpdir(), 'xmcl-server-icon-'))
    writeFileSync(join(dir, 'icon.png'), pngWithSize(256, 256, 'instance-bytes'))
    const seeded = await seedServerIconFromInstanceIcon(noFetch, dir, 'icon.png')
    expect(seeded).toBe(false)
    expect(existsSync(join(dir, 'server-icon.png'))).toBe(false)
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
      { ...noFetch, toPng: async () => png64('CONVERTED') },
      dir,
      'icon.gif',
    )
    expect(seeded).toBe(true)
    expect(bytesOf(join(dir, 'server-icon.png')).equals(png64('CONVERTED'))).toBe(true)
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
