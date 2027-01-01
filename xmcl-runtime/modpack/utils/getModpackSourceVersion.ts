/**
 * The source pack version carried by a modpack manifest, when its format
 * records one. CurseForge and MCBBS manifests use 'version', Modrinth packs
 * identify the pack version by 'versionId', and packwiz indexes carry
 * 'version' too. MultiMC manifests have no pack version at all, so imports
 * from them simply record nothing.
 */
export function getModpackSourceVersion(manifest: unknown): string | undefined {
  if (!manifest || typeof manifest !== 'object') return undefined
  const record = manifest as Record<string, unknown>
  for (const key of ['version', 'versionId'] as const) {
    const value = record[key]
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed) return trimmed
    }
  }
  return undefined
}
