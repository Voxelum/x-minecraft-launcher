import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LaunchOptions } from '@xmcl/runtime-api'
import { afterEach, describe, expect, it } from 'vitest'
import { generateServerPackArguments, getServerPackSetup, prepareServerPack } from './serverPackArguments'

describe('generateServerPackArguments', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  async function fixture() {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-server-command-'))
    roots.push(root)
    const options = {
      gameDirectory: root, java: '/selected/java', minMemory: 512, maxMemory: 2048,
      vmOptions: ['-Dexample=true'], mcOptions: ['nogui', '--port', '25566'],
    } as LaunchOptions
    return { root, options }
  }

  it('uses the selected Java, configured arguments and nogui for a server jar', async () => {
    const { root, options } = await fixture()
    await writeFile(join(root, 'forge-server.jar'), '')
    expect(await generateServerPackArguments(options)).toEqual([
      '/selected/java', '-Dexample=true', '-Xms512M', '-Xmx2048M',
      '-jar', 'forge-server.jar', '--port', '25566', 'nogui',
    ])
  })

  it('uses Forge argument files and retains pack JVM arguments', async () => {
    const { root, options } = await fixture()
    const loader = join(root, 'libraries', 'net', 'minecraftforge', 'forge', '1')
    await mkdir(loader, { recursive: true })
    const argName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
    await writeFile(join(loader, argName), '')
    await writeFile(join(root, 'user_jvm_args.txt'), '')
    const args = await generateServerPackArguments(options)
    expect(args).toContain('@user_jvm_args.txt')
    expect(args).toContain(`@${join('libraries', 'net', 'minecraftforge', 'forge', '1', argName)}`)
    expect(args.at(-1)).toBe('nogui')
  })

  it('reads NeoForge argument files relative to the server root', async () => {
    const { root, options } = await fixture()
    const loader = join(root, 'libraries', 'net', 'neoforged', 'neoforge', '21.1.251')
    await mkdir(loader, { recursive: true })
    const argName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
    await writeFile(join(loader, argName), '--fml.neoForgeVersion 21.1.251\\n--fml.mcVersion 1.21.1\\n')

    expect(await getServerPackSetup(root)).toBe('ready')
    const args = await generateServerPackArguments(options)
    expect(args).toContain(`@${join('libraries', 'net', 'neoforged', 'neoforge', '21.1.251', argName)}`)
  })

  it('launches an executable NeoForge server jar from libraries when no args file exists', async () => {
    const { root, options } = await fixture()
    const loader = join(root, 'libraries', 'net', 'neoforged', 'neoforge', '21.1.251')
    await mkdir(loader, { recursive: true })
    await writeFile(join(loader, 'neoforge-21.1.251-server.jar'), '')

    expect(await getServerPackSetup(root)).toBe('ready')
    expect(await generateServerPackArguments(options)).toEqual([
      '/selected/java', '-Dexample=true', '-Xms512M', '-Xmx2048M',
      '-jar', join('libraries', 'net', 'neoforged', 'neoforge', '21.1.251', 'neoforge-21.1.251-server.jar'),
      '--port', '25566', 'nogui',
    ])
  })

  it('does not choose between multiple NeoForge server jars in libraries', async () => {
    const { root, options } = await fixture()
    for (const version of ['21.1.251', '21.1.252']) {
      const loader = join(root, 'libraries', 'net', 'neoforged', 'neoforge', version)
      await mkdir(loader, { recursive: true })
      await writeFile(join(loader, `neoforge-${version}-server.jar`), '')
    }

    await expect(generateServerPackArguments(options)).rejects.toThrow(/Multiple NeoForge server jars found/)
  })

  it('recognizes a ServerPackCreator manifest and its ServerStarterJar bootstrap', async () => {
    const { root, options } = await fixture()
    await writeFile(join(root, 'manifest.json'), JSON.stringify({
      files: [{ path: 'config/example.toml' }], minecraftVersion: '1.20.1',
      modloader: 'Forge', modloaderVersion: '47.4.28', serverPackCreatorVersion: '8.1.2',
    }))
    await writeFile(join(root, 'variables.txt'), 'USE_SSJ=true\nSERVERSTARTERJAR_VERSION=latest\nJAVA_ARGS="-Xms8G -Xmx8G"\nSSJ_FORGE_ARGS="-Djava.security.manager=allow"')
    expect(await getServerPackSetup(root)).toBe('bundled')
    await expect(generateServerPackArguments(options)).rejects.toThrow(/ServerStarterJar is not installed yet/)
    await writeFile(join(root, 'server.jar'), 'server-starter')
    expect(await getServerPackSetup(root)).toBe('ready')
    expect(await generateServerPackArguments(options)).toEqual([
      '/selected/java', '-Dexample=true', '-Xms8G', '-Xmx8G', '-Xms512M', '-Xmx2048M',
      '-Djava.security.manager=allow', '-jar', 'server.jar', '--installer-force', '--installer',
      'https://files.minecraftforge.net/maven/net/minecraftforge/forge/1.20.1-47.4.28/forge-1.20.1-47.4.28-installer.jar',
      '--port', '25566', 'nogui',
    ])
  })

  it('uses the loader version declared by a CurseForge manifest when stale argument files remain', async () => {
    const { root, options } = await fixture()
    const base = join(root, 'libraries', 'net', 'minecraftforge', 'forge')
    const argName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
    for (const version of ['1.20.1-47.2.0', '1.20.1-47.3.0']) {
      const directory = join(base, version)
      await mkdir(directory, { recursive: true })
      await writeFile(join(directory, argName), `--fml.mcVersion 1.20.1\n--fml.forgeVersion ${version.split('-')[1]}\n`)
    }
    await writeFile(join(root, 'manifest.json'), JSON.stringify({
      minecraft: { version: '1.20.1', modLoaders: [{ id: 'forge-47.2.0', primary: true }] },
    }))

    const args = await generateServerPackArguments(options)
    expect(args).toContain(`@${join('libraries', 'net', 'minecraftforge', 'forge', '1.20.1-47.2.0', argName)}`)
  })

  it('ignores stale modern Forge argument files when a legacy root server jar identifies Minecraft 1.12.2', async () => {
    const { root, options } = await fixture()
    const argName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
    const stale = join(root, 'libraries', 'net', 'minecraftforge', 'forge', '1.20.1-47.4.0')
    await mkdir(stale, { recursive: true })
    await writeFile(join(stale, argName), '--fml.mcVersion 1.20.1\\n--fml.forgeVersion 47.4.0\\n')
    await writeFile(join(root, 'forge-1.12.2-14.23.5.2840-universal.jar'), '')

    expect(await generateServerPackArguments(options)).toEqual([
      '/selected/java', '-Dexample=true', '-Xms512M', '-Xmx2048M',
      '-jar', 'forge-1.12.2-14.23.5.2840-universal.jar', '--port', '25566', 'nogui',
    ])
  })

  it('lists candidate paths when multiple loader argument files cannot be disambiguated', async () => {
    const { root, options } = await fixture()
    const argName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
    for (const [loader, version] of [['minecraftforge/forge', '1'], ['neoforged/neoforge', '2']]) {
      const directory = join(root, 'libraries', 'net', loader, version)
      await mkdir(directory, { recursive: true })
      await writeFile(join(directory, argName), '')
    }

    await expect(generateServerPackArguments(options)).rejects.toThrow(/(?:Candidates:).*(?:unix|win)_args\.txt/)
  })

  it('does not silently execute an installer or select between ambiguous jars', async () => {
    const { root, options } = await fixture()
    await expect(generateServerPackArguments(options)).rejects.toThrow('select its required loader')
    await writeFile(join(root, 'forge-installer.jar'), '')
    await expect(generateServerPackArguments(options)).rejects.toThrow('install its loader')
    await writeFile(join(root, 'forge-1.jar'), '')
    await writeFile(join(root, 'forge-2.jar'), '')
    await expect(generateServerPackArguments(options)).rejects.toThrow('Multiple server launch jars')
  })

  it.skipIf(process.platform === 'win32')('installs an included Forge loader using the selected Java before launching', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n[ "$1" = "-jar" ] && [ "$2" = "forge-installer.jar" ] && [ "$3" = "--installServer" ] || exit 1\n: > forge-server.jar\n')
    await chmod(java, 0o755)
    await writeFile(join(root, 'forge-installer.jar'), '')
    await writeFile(join(root, 'server.jar'), '')
    options.java = java
    await expect(generateServerPackArguments(options)).rejects.toThrow('install its loader')
    await prepareServerPack(options)
    expect(await generateServerPackArguments(options)).toContain('forge-server.jar')
    await writeFile(java, '#!/bin/sh\nexit 1\n')
    await expect(prepareServerPack(options)).resolves.toBeUndefined()
  })

  it.skipIf(process.platform === 'win32')('reports a failed loader installation', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\necho installer-failed >&2\nexit 1\n')
    await chmod(java, 0o755)
    await writeFile(join(root, 'forge-installer.jar'), '')
    options.java = java
    await expect(prepareServerPack(options)).rejects.toThrow('installer-failed')
  })

  it.skipIf(process.platform === 'win32')('retries a bundled installer that left a partial launcher', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n: > forge-server.jar\nexit 1\n')
    await chmod(java, 0o755)
    await writeFile(join(root, 'forge-installer.jar'), '')
    options.java = java
    await expect(prepareServerPack(options)).rejects.toThrow('Server loader installation failed')
    expect(await getServerPackSetup(root)).toBe('incomplete')
    await expect(generateServerPackArguments(options)).rejects.toThrow('Retry the incomplete')
    await writeFile(java, '#!/bin/sh\nexit 0\n')
    await prepareServerPack(options)
    expect(await getServerPackSetup(root)).toBe('ready')
  })

  it.skipIf(process.platform === 'win32')('does not fail when an installer emits more than one megabyte', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\nhead -c 1200000 /dev/zero | tr "\\0" x\n: > forge-server.jar\n')
    await chmod(java, 0o755)
    await writeFile(join(root, 'forge-installer.jar'), '')
    options.java = java
    await prepareServerPack(options)
    expect(await getServerPackSetup(root)).toBe('ready')
  })

  it.skipIf(process.platform === 'win32')('keeps installation incomplete if a loader omits its required server jar', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n: > fabric-server-launch.jar\n')
    await chmod(java, 0o755)
    options.java = java
    const selected = {
      version: 'fabric:1.20.1-0.16.0',
      requiresServerJar: true,
      acquire: async () => ({ path: '/temporary/installer.jar', cleanup: async () => {} }),
    }
    await expect(prepareServerPack(options, selected)).rejects.toThrow('usable server.jar')
    expect(await getServerPackSetup(root)).toBe('incomplete')
    await writeFile(join(root, 'server.jar'), 'minecraft-server')
    await prepareServerPack(options, selected)
    expect(await getServerPackSetup(root)).toBe('ready')
  })

  it.skipIf(process.platform === 'win32')('installs an acquired loader only for packs without a launcher and cleans up', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    const installer = join(root, 'temporary-installer.jar')
    await writeFile(installer, '')
    await writeFile(java, '#!/bin/sh\n[ "$1" = "-jar" ] && [ "$3" = "--installServer" ] || exit 1\n: > forge-server.jar\n')
    await chmod(java, 0o755)
    options.java = java
    let acquisitions = 0
    let cleanups = 0
    const acquire = async () => {
      acquisitions++
      return { path: installer, cleanup: async () => { cleanups++ } }
    }
    expect(await getServerPackSetup(root)).toBe('missingFiles')
    const selection = { version: '1.12.2-14.23.5.2860', acquire }
    await prepareServerPack(options, selection)
    expect(await getServerPackSetup(root)).toBe('ready')
    expect(await generateServerPackArguments(options)).toContain('forge-server.jar')
    await prepareServerPack(options, selection)
    expect(acquisitions).toBe(1)
    expect(cleanups).toBe(1)
  })

  it.skipIf(process.platform === 'win32')('cleans up an acquired installer after a failed installation', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n: > forge-server.jar\nexit 1\n')
    await chmod(java, 0o755)
    options.java = java
    let cleaned = false
    const selection = {
      version: '1.12.2-14.23.5.2860',
      acquire: async () => ({
        path: '/temporary/forge-installer.jar',
        cleanup: async () => { cleaned = true },
      }),
    }
    await expect(prepareServerPack(options, selection)).rejects.toThrow('Server loader installation failed')
    expect(cleaned).toBe(true)
    expect(await getServerPackSetup(root)).toBe('incomplete')
    await expect(generateServerPackArguments(options)).rejects.toThrow('Retry the incomplete')
    await expect(prepareServerPack(options, { ...selection, version: 'different' })).rejects.toThrow('requires 1.12.2')
    await writeFile(java, '#!/bin/sh\nexit 0\n')
    await prepareServerPack(options, selection)
    expect(await getServerPackSetup(root)).toBe('ready')
  })

  it('does not replace a pack-supplied vanilla launcher with a selected loader', async () => {
    const { root, options } = await fixture()
    await writeFile(join(root, 'server.jar'), '')
    expect(await getServerPackSetup(root)).toBe('ready')
    await prepareServerPack(options, { version: '1.12.2-14.23.5.2860', acquire: async () => { throw new Error('must not acquire') } })
    expect(await generateServerPackArguments(options)).toContain('server.jar')
  })

  it.skipIf(process.platform === 'win32')('does not silently launch vanilla when the server pack contains mods', async () => {
    const { root, options } = await fixture()
    await mkdir(join(root, 'mods'))
    await writeFile(join(root, 'mods', 'example.jar'), '')
    await writeFile(join(root, 'server.jar'), '')
    expect(await getServerPackSetup(root)).toBe('missingLoader')
    await expect(generateServerPackArguments(options)).rejects.toThrow('server has mods but no installed loader')
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n: > forge-server.jar\n')
    await chmod(java, 0o755)
    options.java = java
    await prepareServerPack(options, {
      version: '1.12.2-14.23.5.2860',
      acquire: async () => ({ path: '/temporary/forge-installer.jar', cleanup: async () => {} }),
    })
    expect(await getServerPackSetup(root)).toBe('ready')
    expect(await generateServerPackArguments(options)).toContain('forge-server.jar')
  })

  it.skipIf(process.platform === 'win32')('runs selected Fabric server installer arguments and uses its generated launcher', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n[ "$1" = "-jar" ] && [ "$3" = "server" ] && [ "$4" = "-mcversion" ] && [ "$5" = "1.20.1" ] && [ "$6" = "-loader" ] && [ "$7" = "0.16.0" ] || exit 1\n: > fabric-server-launch.jar\n')
    await chmod(java, 0o755)
    options.java = java
    await prepareServerPack(options, {
      version: 'fabric:1.20.1-0.16.0',
      installerArgs: ['server', '-mcversion', '1.20.1', '-loader', '0.16.0'],
      acquire: async () => ({ path: '/temporary/installer.jar', cleanup: async () => {} }),
    })
    expect(await generateServerPackArguments(options)).toContain('fabric-server-launch.jar')
  })

  it.skipIf(process.platform === 'win32')('retries legacy incomplete Forge installation markers', async () => {
    const { root, options } = await fixture()
    const java = join(root, 'java')
    await writeFile(java, '#!/bin/sh\n: > forge-server.jar\n')
    await chmod(java, 0o755)
    await writeFile(join(root, '.xmcl-forge-installing'), '1.12.2-14.23.5.2860')
    options.java = java
    await prepareServerPack(options, {
      version: '1.12.2-14.23.5.2860',
      acquire: async () => ({ path: '/temporary/installer.jar', cleanup: async () => {} }),
    })
    expect(await getServerPackSetup(root)).toBe('ready')
  })
})
