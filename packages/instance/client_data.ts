/**
 * Personal client-side files that should be preserved by default when updating
 * an existing Minecraft instance in-place from a modpack.
 */
export const CLIENT_DATA_FILES = [
  'options.txt',
  'optionsof.txt',
  'optionsshaders.txt',
  'servers.dat',
  'servers.dat_old',
] as const

/**
 * Personal client-side directories (map data, worlds, screenshots) that should
 * be preserved by default when updating an existing Minecraft instance in-place.
 */
export const CLIENT_DATA_DIRS = [
  'xaero/',
  'xaerowaypoints/',
  'xaeroworldmap/',
  'journeymap/',
  'voxelmap/',
  'saves/',
  'screenshots/',
] as const

const clientDataFileSet = new Set<string>(CLIENT_DATA_FILES)

/**
 * Normalize an instance-relative file path for case-insensitive matching.
 */
function normalizeInstancePath(filePath: string): string {
  return filePath
    .replaceAll('\\', '/')
    .replace(/^(\.\/|\/)+/, '')
    .toLowerCase()
}

/**
 * Returns `true` if `filePath` is a personal client-side settings, server list,
 * map data, world save, or screenshot path that should be protected from being
 * overwritten during an in-place modpack update.
 */
export function isClientDataPath(filePath: string): boolean {
  const normalized = normalizeInstancePath(filePath)
  if (!normalized) return false
  if (clientDataFileSet.has(normalized)) return true
  return CLIENT_DATA_DIRS.some((dir) => normalized.startsWith(dir))
}
