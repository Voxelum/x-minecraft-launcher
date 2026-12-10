import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { scanLinkedDirectoryPath } from './linkedDirectoryScanner'

describe('scanLinkedDirectoryPath', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'xmcl-linked-dir-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test('discovers XMCL, CurseForge, Modrinth, Prism, and plain game folders inside a container', async () => {
    const xmclDir = join(root, 'MyXmclPack')
    await mkdir(xmclDir, { recursive: true })
    await writeFile(join(xmclDir, 'instance.json'), JSON.stringify({ name: 'XMCL Pack', runtime: { minecraft: '1.21.1' } }))

    const cfDir = join(root, 'CFPack')
    await mkdir(cfDir, { recursive: true })
    await writeFile(join(cfDir, 'minecraftinstance.json'), JSON.stringify({
      name: 'All The Mods',
      gameVersion: '1.20.1',
      baseModLoader: { name: 'forge-47.2.0', forgeVersion: '47.2.0' },
    }))

    const mrDir = join(root, 'MRPack')
    await mkdir(mrDir, { recursive: true })
    await writeFile(join(mrDir, 'profile.json'), JSON.stringify({
      name: 'Fabulously Optimized',
      game_version: '1.21.4',
      loader: 'fabric',
      loader_version: '0.16.9',
    }))

    const prismDir = join(root, 'PrismPack')
    await mkdir(join(prismDir, '.minecraft'), { recursive: true })
    await writeFile(join(prismDir, 'instance.cfg'), 'name=Prism Fabric\n')
    await writeFile(join(prismDir, 'mmc-pack.json'), JSON.stringify({
      components: [
        { uid: 'net.minecraft', version: '1.21.1' },
        { uid: 'net.neoforged', version: '21.1.77' },
      ],
    }))

    const plainDir = join(root, 'CustomMods')
    await mkdir(join(plainDir, 'mods'), { recursive: true })

    await mkdir(join(root, 'assets'), { recursive: true })
    await mkdir(join(root, '.hidden'), { recursive: true })

    const found = await scanLinkedDirectoryPath(root)
    const byPath = new Map(found.map(f => [f.path, f]))

    expect(found).toHaveLength(5)
    expect(byPath.get(resolve(xmclDir))?.hasInstanceJson).toBe(true)
    expect(byPath.get(resolve(cfDir))).toMatchObject({
      name: 'All The Mods',
      runtime: { minecraft: '1.20.1', forge: '47.2.0' },
    })
    expect(byPath.get(resolve(mrDir))).toMatchObject({
      name: 'Fabulously Optimized',
      runtime: { minecraft: '1.21.4', fabricLoader: '0.16.9' },
    })
    expect(byPath.get(resolve(join(prismDir, '.minecraft')))).toMatchObject({
      name: 'Prism Fabric',
      runtime: { minecraft: '1.21.1', neoForged: '21.1.77' },
    })
    expect(byPath.get(resolve(plainDir))).toMatchObject({
      name: 'CustomMods',
      hasInstanceJson: false,
    })
  })

  test('discovers HMCL isolated versions under versions/ directory', async () => {
    const verDir = join(root, 'versions', '1.21-Fabric')
    await mkdir(join(verDir, 'mods'), { recursive: true })
    await writeFile(join(verDir, '1.21-Fabric.json'), JSON.stringify({
      id: '1.21-Fabric',
      inheritsFrom: '1.21',
      patches: [
        { id: 'game', version: '1.21' },
        { id: 'fabric', version: '0.15.11' },
      ],
    }))

    const found = await scanLinkedDirectoryPath(root)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      path: resolve(verDir),
      name: '1.21-Fabric',
      runtime: { minecraft: '1.21', fabricLoader: '0.15.11' },
    })
  })

  test('falls back to standalone .minecraft directory when no subfolders match', async () => {
    await mkdir(join(root, 'mods'), { recursive: true })
    await mkdir(join(root, 'saves'), { recursive: true })

    const found = await scanLinkedDirectoryPath(root)
    expect(found).toHaveLength(1)
    expect(found[0].path).toBe(resolve(root))
  })
})
