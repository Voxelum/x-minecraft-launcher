import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { detectServerPackRuntime } from './detectServerPackRuntime'

const roots: string[] = []
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-detect-'))
  roots.push(root)
  return root
}
afterEach(() => Promise.all(roots.splice(0).map(r => rm(r, { recursive: true, force: true }))))

describe('detectServerPackRuntime', () => {
  test('reads the loader from a legacy Forge installer name', async () => {
    const root = await fixture()
    await writeFile(join(root, 'forge-1.12.2-14.23.5.2860-installer.jar'), '')
    expect(await detectServerPackRuntime(root, '1.12.2')).toEqual({ minecraft: '1.12.2', forge: '14.23.5.2860' })
  })

  test('reads NeoForge from the libraries directory', async () => {
    const root = await fixture()
    await mkdir(join(root, 'libraries', 'net', 'neoforged', 'neoforge', '21.1.77'), { recursive: true })
    expect(await detectServerPackRuntime(root)).toEqual({ minecraft: '1.21.1', neoForged: '21.1.77' })
  })

  test('falls back to vanilla minecraft when nothing is detected', async () => {
    expect(await detectServerPackRuntime(await fixture(), '1.20.1')).toEqual({ minecraft: '1.20.1' })
    expect(await detectServerPackRuntime(await fixture())).toBeUndefined()
  })

  test('scans bundled files when the Modrinth index declares no loader', async () => {
    const root = await fixture()
    await writeFile(join(root, 'modrinth.index.json'), JSON.stringify({
      formatVersion: 1, game: 'minecraft', dependencies: { minecraft: '1.20.1' },
    }))
    await mkdir(join(root, 'libraries', 'net', 'minecraftforge', 'forge', '1.20.1-47.4.28'), { recursive: true })
    expect(await detectServerPackRuntime(root)).toEqual({ minecraft: '1.20.1', forge: '47.4.28' })
  })

  test('keeps the loader declared in the Modrinth index', async () => {
    const root = await fixture()
    await writeFile(join(root, 'modrinth.index.json'), JSON.stringify({
      formatVersion: 1, game: 'minecraft', dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.9' },
    }))
    expect(await detectServerPackRuntime(root)).toEqual({ minecraft: '1.21.1', fabricLoader: '0.16.9' })
  })
})
