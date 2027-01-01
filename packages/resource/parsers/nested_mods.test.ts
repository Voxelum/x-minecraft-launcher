import { getModDependencies, getModProvides, getModsCompatiblity } from '@xmcl/instance'
import { join } from 'path'
import { describe, expect, test } from 'vitest'
import { ResourceDomain } from '../ResourceDomain'
import { ResourceParser } from './index'

async function parseMod(file: string) {
  const parser = new ResourceParser()
  const path = join(__dirname, '../../../mock/mods', file)
  const { metadata } = await parser.parse({ path, domain: ResourceDomain.Mods, fileType: 'zip' })
  return metadata
}

// Each mod needs `inner_lib`, which is nested in it, and `deep_lib`, which is nested in `inner_lib`.
describe('nested mods', () => {
  test.for([
    ['forge', 'nested-mods.jar'],
    ['neoforge', 'nested-mods.jar'],
    ['fabric', 'nested-mods-fabric.jar'],
  ])('should satisfy the dependencies of a %s mod', async ([loader, file]) => {
    const metadata = await parseMod(file)
    const provides = getModProvides({ metadata })

    expect(provides).toEqual({ outer: '1.0.0', inner_lib: '2.1.0', deep_lib: '3.0.0' })

    const dependencies = getModDependencies({ metadata })[loader]
    const details = getModsCompatiblity(dependencies, {
      ...provides,
      [loader]: '50.0.0',
      minecraft: '1.21.1',
    })
    expect(details.map((d) => d.modId)).toEqual(expect.arrayContaining(['inner_lib', 'deep_lib']))
    expect(details.filter((d) => d.compatible !== true)).toEqual([])
  })

  test('should use the nested mod if the jar itself is not a mod', async () => {
    const { forge, neoforge } = await parseMod('nested-mods-container.jar')

    expect(forge).toMatchObject({ modid: 'inner_lib', name: 'Inner Lib', version: '2.1.0' })
    expect(neoforge).toMatchObject({
      modid: 'inner_lib',
      displayName: 'Inner Lib',
      version: '2.1.0',
    })
    const nested = [{ modid: 'deep_lib', version: '3.0.0', provides: [] }]
    expect(forge?.nested).toEqual(nested)
    expect(neoforge?.nested).toEqual(nested)
  })

  test('should not take a nested mod for the mod itself', async () => {
    // A Fabric mod with a nested library which also supports Forge and NeoForge
    const metadata = await parseMod('nested-mods-fabric-jarjar.jar')

    expect(metadata.fabric).toMatchObject({ id: 'outer' })
    expect(metadata.forge).toBeUndefined()
    expect(metadata.neoforge).toBeUndefined()
  })
})
