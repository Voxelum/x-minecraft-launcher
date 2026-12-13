/**
 * Quick play (`--quickPlayMultiplayer` / `--quickPlaySingleplayer`) was added
 * in Minecraft 1.20. Clients before that treat these arguments as unknown and
 * fail to start, so the launcher must only pass them on supported versions.
 *
 * @param mcVersion The Minecraft version id, e.g. `1.20.1` or
 * `1.20.1-forge-47.2.0`. Falls back to the leading `1.x` part.
 * @returns The minor version (`20` for `1.20.1`), or `undefined` when the
 * version cannot be recognized as a `1.x` release. A version with a major above
 * 1 is treated as newer than any `1.x` release.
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
 */
export function supportsQuickPlay(mcVersion: string | undefined): boolean {
  const minor = getQuickPlayMinorVersion(mcVersion)
  return minor !== undefined && minor >= 20
}
