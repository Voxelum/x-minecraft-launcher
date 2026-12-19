import { createHash } from 'crypto'
import { ensureDir, mkdtemp, readFile, readJson, rm, writeFile } from 'fs-extra'
import { tmpdir } from 'os'
import { join } from 'path'
import { buffer } from 'stream/consumers'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ZipFile } from 'yazl'

vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherApp: class {},
  LauncherAppKey: Symbol('LauncherAppKey'),
}))
vi.mock('~/service', () => ({
  AbstractService: class {
    constructor(readonly app: { appDataPath: string }) {}
    getAppDataPath(...paths: string[]) { return join(this.app.appDataPath, ...paths) }
    emit = vi.fn()
  },
  ExposeServiceKey: () => () => {},
}))
vi.mock('~/infra/recoverRestore', () => ({ recoverRestore: vi.fn() }))

const { ThemeService } = await import('./ThemeService')
const key = 'forest@1.0.0'
const base = `https://raw.githubusercontent.com/Voxelum/theme-xmcl/main/themes/${key}`
const data = { ui: 'keystone', version: 1, assets: {}, colors: {} }

function pack(theme = data, css = 'body {}') {
  const zip = new ZipFile()
  zip.addBuffer(Buffer.from(JSON.stringify(theme)), 'theme.json')
  zip.addBuffer(Buffer.from(css), 'theme.css')
  zip.addBuffer(Buffer.from('image'), 'assets/forest.png')
  zip.end()
  return buffer(zip.outputStream)
}

function entry(bytes: Buffer) {
  return {
    id: 'forest', version: '1.0.0', name: 'Forest', author: 'A', tags: ['green'], description: '',
    ui: 'keystone', formatVersion: 1, bytes: bytes.length,
    packageUrl: `${base}/theme.xtheme`, previewUrl: `${base}/preview.png`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
}

describe('theme packages', () => {
  let root: string
  const fetch = vi.fn<typeof globalThis.fetch>()
  let service: InstanceType<typeof ThemeService>
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'xmcl-theme-test-'))
    fetch.mockReset()
    service = new ThemeService({ appDataPath: root, fetch } as any)
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  test('only lists compatible themes and restricts installs to listed keys', async () => {
    const valid = entry(await pack())
    fetch.mockResolvedValueOnce(Response.json({ schemaVersion: 1, themes: [
      { ...valid, tags: null }, { ...valid, formatVersion: 2 },
      { ...valid, previewUrls: ['https://example.com/preview.png'] },
      { ...valid, packageUrl: `${base}/other.xtheme` }, valid,
    ] }))
    expect(await service.getCommunityThemes()).toEqual([valid])
    await expect(service.installCommunityTheme('missing@1.0.0')).rejects.toThrow('Unknown')
    expect(fetch).toHaveBeenCalledTimes(1)
    fetch.mockResolvedValueOnce(Response.json({ counts: { [key]: 21, other: 100 } }))
    expect(await service.getCommunityThemeDownloads()).toEqual({ [key]: 21 })
    fetch.mockRejectedValueOnce(new Error('offline'))
    expect(await service.getCommunityThemeDownloads()).toEqual({})
  })

  test('applies and stores the checked archive, including CSS, and can reload it locally', async () => {
    const bytes = await pack()
    fetch.mockResolvedValueOnce(Response.json({ schemaVersion: 1, themes: [entry(bytes)] }))
      .mockResolvedValueOnce(new Response(new Uint8Array(bytes)))
      .mockRejectedValueOnce(new Error('counter offline'))
    await service.getCommunityThemes()
    expect(await service.installCommunityTheme(key)).toEqual({ data, downloaded: true })
    expect(await service.getStoredThemes()).toEqual([{ name: 'forest-1.0.0' }])
    expect(await service.getCustomCss()).toBe('body {}')
    expect(await readFile(join(root, 'theme-media/forest.png'), 'utf8')).toBe('image')
    expect(fetch).toHaveBeenLastCalledWith('https://xmcl.app/api/theme-downloads', expect.objectContaining({ method: 'POST', body: JSON.stringify({ id: key }) }))
    await service.setCustomCss('')
    expect(await service.installCommunityTheme(key)).toEqual({ data, downloaded: false })
    await service.loadThemeFromStore('forest-1.0.0')
    expect(await service.getCustomCss()).toBe('body {}')
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  test.each(['checksum', 'size', 'format', 'css', 'collision'])('preserves the live theme and store on %s failure', async fault => {
    await ensureDir(join(root, 'theme-media'))
    await writeFile(join(root, 'theme-media/old.png'), 'old')
    await service.setCustomCss('previous')
    await service.setCurrentTheme(data)
    const bytes = await pack({ ...data, version: fault === 'format' ? 2 : 1 }, fault === 'css' ? ' '.repeat(1024 * 1024 + 1) : '')
    const item = entry(bytes)
    if (fault === 'checksum') item.sha256 = '0'.repeat(64)
    if (fault === 'size') item.bytes--
    const saved = join(root, 'themes/forest-1.0.0.xtheme')
    if (fault === 'collision') {
      await ensureDir(join(root, 'themes'))
      await writeFile(saved, 'personal')
    }
    fetch.mockResolvedValueOnce(Response.json({ schemaVersion: 1, themes: [item] }))
      .mockResolvedValueOnce(new Response(new Uint8Array(bytes)))
    await service.getCommunityThemes()
    await expect(service.installCommunityTheme(key)).rejects.toThrow()
    expect(await service.getCustomCss()).toBe('previous')
    expect(await readJson(join(root, 'theme.json'))).toEqual(data)
    expect(await readFile(join(root, 'theme-media/old.png'), 'utf8')).toBe('old')
    if (fault === 'collision') expect(await readFile(saved, 'utf8')).toBe('personal')
    else expect(await service.getStoredThemes()).toEqual([])
    expect(fetch).toHaveBeenCalledTimes(fault === 'collision' ? 1 : 2)
  })

  test('uses the same repository over the GitHub API when the raw domain is unavailable', async () => {
    const item = entry(await pack())
    fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({ schemaVersion: 1, themes: [item] }))
    expect(await service.getCommunityThemes()).toEqual([item])
    expect(fetch).toHaveBeenLastCalledWith('https://api.github.com/repos/Voxelum/theme-xmcl/contents/themes.json?ref=main', expect.objectContaining({ redirect: 'error' }))
  })

  test('does not replace an existing local theme when importing a ZIP with the same name', async () => {
    await ensureDir(join(root, 'themes'))
    const original = join(root, 'themes/local.xtheme')
    await writeFile(original, 'personal')
    const archive = join(root, 'local.zip')
    await writeFile(archive, await pack())
    await service.importTheme(archive)
    expect(await readFile(original, 'utf8')).toBe('personal')
    expect(await service.getStoredThemes()).toContainEqual({ name: 'local (1)' })
  })

  test('rejects incomplete local media references before replacing the live theme', async () => {
    await service.setCustomCss('previous')
    const archive = join(root, 'local.zip')
    await writeFile(archive, await pack({ ...data, assets: { backgroundImage: { url: 'http://launcher/theme-media/missing.png' } } }))
    await expect(service.importTheme(archive)).rejects.toThrow('Missing theme asset')
    expect(await service.getCustomCss()).toBe('previous')
    expect(await service.getStoredThemes()).toEqual([])
  })

  test('round trips a ZIP without a second extension or a .zip suffix in the store', async () => {
    await service.setCurrentTheme(data)
    const dest = join(root, 'local.ZIP')
    expect(await service.exportTheme(dest)).toBe(dest)
    expect(await service.importTheme(dest)).toEqual(data)
    expect(await service.getStoredThemes()).toEqual([{ name: 'local' }])
  })
})
