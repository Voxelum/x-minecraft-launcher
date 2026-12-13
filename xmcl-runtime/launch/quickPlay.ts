/**
 * Quick play (`--quickPlayMultiplayer` / `--quickPlaySingleplayer`) was added
 * in Minecraft 1.20 (first introduced in snapshot `23w14a`). Clients before
 * that treat these arguments as unknown and fail to start, so the launcher
 * must only pass them on supported versions.
 *
 * @param mcVersion The Minecraft version id, e.g. `1.20.1`,
 * `1.20.1-forge-47.2.0`, `23w14a`, or `26.1`.
 * @returns The minor version (`20` for `1.20.1`), or `undefined` when the
 * version cannot be recognized as a release version. A version with a major
 * above 1 (e.g. `2.0` or year-based `26.1`) is treated as newer than any `1.x`
 * release.
 */
export function getQuickPlayMinorVersion(mcVersion: string | undefined): number | undefined {
  if (!mcVersion) return undefined
  const match = /^(\d+)\.(\d+)/.exec(mcVersion)
  if (!match) return undefined
  const major = Number(match[1])
  const minor = Number(match[2])
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return undefined
  return major > 1 ? Number.MAX_SAFE_INTEGER : minor
}

/**
 * Whether the given Minecraft version supports the quick play client arguments.
 *
 * Supports:
 * - Standard releases `1.20+` and any major version > 1 (e.g. `26.1`)
 * - Mojang weekly snapshots from `23w14a` onward (when quick play was added)
 */
export function supportsQuickPlay(mcVersion: string | undefined): boolean {
  if (!mcVersion) return false
  const minor = getQuickPlayMinorVersion(mcVersion)
  if (minor !== undefined) {
    return minor >= 20
  }
  const snapshotMatch = /^(\d{2})w(\d{2})[a-z]/i.exec(mcVersion)
  if (snapshotMatch) {
    const year = Number(snapshotMatch[1])
    const week = Number(snapshotMatch[2])
    return year > 23 || (year === 23 && week >= 14)
  }
  return false
}
