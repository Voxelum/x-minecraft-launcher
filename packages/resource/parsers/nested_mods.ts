import { ForgeModTOMLData, readForgeNestedMods } from '@xmcl/mod-parser'
import type { FileSystem } from '@xmcl/system'
import type { ForgeNestedMod } from '../mod'

/**
 * The metadata files which tell that the jar itself is a mod
 */
const MOD_METADATA_FILES = [
  'META-INF/mods.toml',
  'META-INF/neoforge.mods.toml',
  'fabric.mod.json',
  'quilt.mod.json',
  'mcmod.info',
]

/**
 * Read the mods nested in a Forge or NeoForge jar.
 *
 * Some jars are not a mod themselves and only wrap one, e.g. Kotlin for Forge.
 * For these jars the wrapped mod is returned as `wrapped`.
 */
export async function readNestedMods(
  fs: FileSystem,
  fileName: string,
): Promise<{ wrapped?: ForgeModTOMLData; nested: ForgeNestedMod[] }> {
  const mods = await readForgeNestedMods(fs, fileName)
  const isMod = await Promise.all(MOD_METADATA_FILES.map((file) => fs.existsFile(file)))
  const wrapped = isMod.includes(true) ? undefined : mods.shift()
  return {
    wrapped,
    nested: mods.map(({ modid, version, provides }) => ({ modid, version, provides })),
  }
}
