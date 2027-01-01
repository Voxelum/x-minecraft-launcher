import { WorldReader } from '@xmcl/game-data'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, test, vi } from 'vitest'
import { listInstanceSaveDirectories, readInstanceSaveMetadata } from './save'

const worldPath = join(__dirname, '../../mock/saves/sample-map')

afterEach(() => vi.restoreAllMocks())

test('reads saves with and without modern version metadata', async () => {
  const modern = await readInstanceSaveMetadata(worldPath, 'instance')
  expect(modern.gameVersion).toBe('1.10.2')

  const getLevelData = WorldReader.prototype.getLevelData
  vi.spyOn(WorldReader.prototype, 'getLevelData').mockImplementation(async function (this: WorldReader) {
    const level = await getLevelData.call(this)
    Reflect.deleteProperty(level, 'Version')
    return level
  })

  const legacy = await readInstanceSaveMetadata(worldPath, 'instance')
  expect(legacy).toMatchObject({ name: 'sample-map', levelName: 'Testa', gameVersion: '' })
})

test('lists save directories and linked worlds, but not archives, hidden entries or folders without level.dat', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-save-list-'))
  try {
    const saves = join(root, 'saves')
    const world = join(root, 'world')
    await mkdir(saves)
    await mkdir(world)
    await mkdir(join(saves, 'local-world'))
    await writeFile(join(saves, 'local-world', 'level.dat'), '')
    await writeFile(join(world, 'level.dat'), '')
    await mkdir(join(saves, '.hidden'))
    // A misplaced non-save folder (e.g. a mod/config folder) must be ignored
    await mkdir(join(saves, 'NEI'))
    await writeFile(join(saves, 'backup.zip'), '')
    await symlink(world, join(saves, 'linked-world'), 'junction')
    expect((await listInstanceSaveDirectories(saves)).sort()).toEqual([
      join(saves, 'linked-world'),
      join(saves, 'local-world'),
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
