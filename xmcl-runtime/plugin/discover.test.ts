import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { discoverUserPlugins, resolvePluginFile } from './discover'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'xmcl-user-plugins-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function createPlugin(folder: string, manifest: any, files: Record<string, string> = {}) {
  const dir = join(root, folder)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'plugin.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest, null, 2))
  for (const [name, content] of Object.entries(files)) {
    const file = join(dir, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  return dir
}

describe('discoverUserPlugins', () => {
  it('discovers plugins and defaults id/name/version', async () => {
    await createPlugin('hello', { main: 'main.js', renderer: 'renderer.js' }, {
      'main.js': 'module.exports = {}',
      'renderer.js': 'module.exports = {}',
    })

    const [plugin] = await discoverUserPlugins(root)
    expect(plugin.entry).toMatchObject({
      id: 'hello',
      name: 'hello',
      version: '0.0.0',
      enabled: true,
      hasMain: true,
      hasRenderer: true,
      loaded: false,
    })
    expect(plugin.entry.error).toBeUndefined()
    expect(plugin.mainPath?.endsWith('main.js')).toBe(true)
  })

  it('ignores folders without plugin.json', async () => {
    await mkdir(join(root, 'not-a-plugin'), { recursive: true })
    expect(await discoverUserPlugins(root)).toEqual([])
  })

  it('reports invalid manifest json without throwing', async () => {
    await createPlugin('broken', '{ not json')
    const [plugin] = await discoverUserPlugins(root)
    expect(plugin.entry.id).toBe('broken')
    expect(plugin.entry.error).toContain('Cannot read plugin.json')
  })

  it('marks the .disabled marker', async () => {
    const dir = await createPlugin('off', { main: 'main.js' }, { 'main.js': 'module.exports = {}' })
    await writeFile(join(dir, '.disabled'), '')
    const [plugin] = await discoverUserPlugins(root)
    expect(plugin.entry.enabled).toBe(false)
  })

  it('rejects entries escaping the plugin folder', async () => {
    const dir = await createPlugin('escape', { main: '../outside.js' })
    await writeFile(join(root, 'outside.js'), 'module.exports = {}')
    const [plugin] = await discoverUserPlugins(root)
    expect(plugin.entry.error).toContain('outside the plugin folder')
    expect(plugin.mainPath).toBeUndefined()
    expect(dir).toBeTruthy()
  })

  it('rejects duplicate ids', async () => {
    await createPlugin('a', { id: 'same' })
    await createPlugin('b', { id: 'same' })
    const plugins = await discoverUserPlugins(root)
    expect(plugins).toHaveLength(2)
    expect(plugins.filter((p) => p.entry.error?.includes('Duplicate'))).toHaveLength(1)
  })

  it('rejects unsupported api versions', async () => {
    await createPlugin('future', { apiVersion: 2 })
    const [plugin] = await discoverUserPlugins(root)
    expect(plugin.entry.error).toContain('apiVersion')
  })
})

describe('resolvePluginFile', () => {
  it('resolves files inside the plugin folder', () => {
    const dir = join(root, 'plugin')
    expect(resolvePluginFile(dir, 'main.js')).toBe(join(dir, 'main.js'))
    expect(resolvePluginFile(dir, 'dist/main.js')).toBe(join(dir, 'dist', 'main.js'))
  })

  it('rejects absolute and traversal paths', () => {
    const dir = join(root, 'plugin')
    expect(resolvePluginFile(dir, '../main.js')).toBeUndefined()
    expect(resolvePluginFile(dir, '/etc/passwd')).toBeUndefined()
  })
})
