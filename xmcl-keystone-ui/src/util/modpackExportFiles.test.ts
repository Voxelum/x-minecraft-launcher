import { describe, expect, it } from 'vitest'
import {
  buildModpackExportFiles,
  buildStandaloneServerFolderFiles,
  getDefaultClientExportFiles,
} from './modpackExportFiles'

describe('modpackExportFiles', () => {
  const clientFiles = [
    { path: 'mods/both.jar', hashes: { sha1: '1' }, size: 10 },
    { path: 'mods/iris.jar', hashes: { sha1: '2' }, size: 10 },
    { path: 'config/common.toml', hashes: { sha1: '3' }, size: 10 },
    { path: 'options.txt', hashes: { sha1: '4' }, size: 10 },
    { path: 'optionsof.txt', hashes: { sha1: '5' }, size: 10 },
  ]
  const serverFiles = [
    { path: 'config/common.toml', hashes: { sha1: '6' }, size: 10 },
    { path: 'server.properties', hashes: { sha1: '7' }, size: 10 },
  ]
  const envs = {
    'mods/both.jar': { client: 'required', server: 'required' },
    'mods/iris.jar': { client: 'required', server: 'unsupported' },
  }

  it('builds export directives independently for client and server selections', () => {
    const result = buildModpackExportFiles(
      clientFiles,
      ['mods/both.jar', 'mods/iris.jar'],
      serverFiles,
      ['server.properties'],
      envs,
    )

    expect(result).toEqual([
      { path: 'mods/both.jar', env: { client: 'required', server: 'required' } },
      { path: 'mods/iris.jar', env: { client: 'required', server: 'unsupported' } },
      {
        path: 'server.properties',
        source: 'server/server.properties',
        override: true,
        env: { client: 'unsupported', server: 'required' },
      },
    ])
  })

  it('builds standalone server folder files from shared server-compatible client files + server overrides', () => {
    const result = buildStandaloneServerFolderFiles(
      clientFiles,
      ['mods/both.jar', 'mods/iris.jar', 'config/common.toml', 'options.txt'],
      serverFiles,
      ['config/common.toml', 'server.properties'],
      envs,
    )

    // iris.jar (server unsupported) and options.txt (non-server root) excluded;
    // config/common.toml deduplicated in favor of server override
    expect(result.map(f => `${f.path}:${f.hashes.sha1}`)).toEqual([
      'mods/both.jar:1',
      'config/common.toml:6',
      'server.properties:7',
    ])
  })

  it('excludes options.txt and optionsof.txt from default client export files', () => {
    expect(getDefaultClientExportFiles(clientFiles)).toEqual([
      'mods/both.jar',
      'mods/iris.jar',
      'config/common.toml',
    ])
  })
})
