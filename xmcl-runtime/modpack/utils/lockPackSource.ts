/**
 * Locate the cached source archive an installed modpack still references.
 *
 * Modpack imports stage the source zip under the modpacks cache and record
 * each file download as a 'zip:///<absolute path>?entry=...' URL (the path
 * part is written raw, without percent-encoding). The hash-relative
 * 'zip://<hash>/...' form and http downloads carry no local path and are
 * skipped.
 */
export function getLockZipPath(lock: unknown): string | undefined {
  if (!lock || typeof lock !== 'object') return undefined
  const files = (lock as { files?: unknown }).files
  if (!Array.isArray(files)) return undefined
  for (const file of files) {
    const downloads = (file as { downloads?: unknown } | null | undefined)?.downloads
    if (!Array.isArray(downloads)) continue
    for (const download of downloads) {
      if (typeof download !== 'string' || !download.startsWith('zip:///')) continue
      const path = download.slice('zip:///'.length).split('?')[0]
      if (path.startsWith('/')) return path
      // Windows absolute path: a drive letter followed by a separator.
      if (path.length > 2 && /^[a-zA-Z]:./.test(path)) return path
    }
  }
  return undefined
}

/**
 * Pick the manifest entry of a modpack archive: the standard root-level
 * 'manifest.json' (CurseForge/MCBBS) or 'modrinth.index.json' (Modrinth)
 * first, then the same names under a subfolder (non-standard exports).
 */
export function findPackManifestEntry(fileNames: string[]): string | undefined {
  const standard = ['manifest.json', 'modrinth.index.json']
  for (const name of standard) {
    if (fileNames.includes(name)) return name
  }
  for (const name of standard) {
    const found = fileNames.find((f) => f.endsWith('/' + name))
    if (found) return found
  }
  return undefined
}

/** The display name recorded in a modpack manifest, trimmed, when present. */
export function getPackManifestName(manifest: unknown): string | undefined {
  if (!manifest || typeof manifest !== 'object') return undefined
  const name = (manifest as { name?: unknown }).name
  if (typeof name !== 'string') return undefined
  const trimmed = name.trim()
  return trimmed || undefined
}
