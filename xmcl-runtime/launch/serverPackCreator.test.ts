import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { generateServerStarterJarArguments, getServerStarterJarUrl, readServerPackCreatorConfig, tokenizeServerPackArguments } from './serverPackCreator'
import type { LaunchOptions } from '@xmcl/runtime-api'

describe('ServerPackCreator support', () => {
  const roots: string[] = []
  afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))))

  async function fixture() {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-spc-'))
    roots.push(root)
    await writeFile(join(root, 'manifest.json'), JSON.stringify({
      files: [{ path: 'config/example.toml', hashes: {} }],
      minecraftVersion: '1.20.1', modloader: 'Forge', modloaderVersion: '47.4.28', serverPackCreatorVersion: '8.1.2',
    }))
    await writeFile(join(root, 'variables.txt'), [
      'RECOMMENDED_JAVA_VERSION=17',
      'JAVA_ARGS="-Xms8G -Xmx8G -XX:+UseG1GC"',
      'ADDITIONAL_ARGS="-Dlog4j2.formatMsgNoLookups=true"',
      'SSJ_FORGE_ARGS="-Djava.security.manager=allow"',
      'USE_SSJ=true',
      'SERVERSTARTERJAR_VERSION=latest',
      'SERVERSTARTERJAR_FORCE_FETCH=true',
    ].join('\n'))
    return root
  }

  it('reads ServerPackCreator manifest and variables without executing shell syntax', async () => {
    const root = await fixture()
    const config = await readServerPackCreatorConfig(root)
    expect(config).toMatchObject({
      minecraftVersion: '1.20.1', modloader: 'Forge', modloaderVersion: '47.4.28',
      recommendedJavaVersion: 17, javaArgs: ['-Xms8G', '-Xmx8G', '-XX:+UseG1GC'],
      additionalArgs: ['-Dlog4j2.formatMsgNoLookups=true'], ssjForgeArgs: ['-Djava.security.manager=allow'],
      useServerStarterJar: true, serverStarterJarVersion: 'latest', forceServerStarterJarFetch: true,
    })
  })

  it('builds the ServerStarterJar Forge launch command', async () => {
    const root = await fixture()
    const config = await readServerPackCreatorConfig(root)
    const options = { gameDirectory: root, java: '/java', vmOptions: [], mcOptions: [] } as unknown as LaunchOptions
    expect(generateServerStarterJarArguments(options, config!)).toEqual([
      '/java', '-Xms8G', '-Xmx8G', '-XX:+UseG1GC', '-Dlog4j2.formatMsgNoLookups=true',
      '-Djava.security.manager=allow', '-jar', 'server.jar', '--installer-force', '--installer',
      'https://files.minecraftforge.net/maven/net/minecraftforge/forge/1.20.1-47.4.28/forge-1.20.1-47.4.28-installer.jar', 'nogui',
    ])
  })

  it('builds the ServerStarterJar NeoForge launch command', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-spc-neo-'))
    roots.push(root)
    await writeFile(join(root, 'manifest.json'), JSON.stringify({
      files: [{ path: 'config/example.toml', hashes: {} }],
      minecraftVersion: '1.21.1', modloader: 'NeoForge', modloaderVersion: '21.1.219',
    }))
    const config = await readServerPackCreatorConfig(root)
    const options = { gameDirectory: root, java: '/java', vmOptions: [], mcOptions: [] } as unknown as LaunchOptions
    expect(generateServerStarterJarArguments(options, config!)).toEqual([
      '/java', '-jar', 'server.jar', '--installer-force', '--installer',
      'https://maven.neoforged.net/releases/net/neoforged/neoforge/21.1.219/neoforge-21.1.219-installer.jar', 'nogui',
    ])
  })

  it('handles quoted tokens and validates ServerStarterJar versions', () => {
    expect(tokenizeServerPackArguments('-Dfoo="hello world" -Xmx4G')).toEqual(['-Dfoo=hello world', '-Xmx4G'])
    expect(getServerStarterJarUrl('latest')).toContain('/latest/download/server.jar')
    expect(() => getServerStarterJarUrl('../bad')).toThrow('Invalid ServerStarterJar version')
  })
})
