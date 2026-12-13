export interface ServerModMatchCandidate {
  path?: string
  fileName?: string
  ino?: number
  hash?: string
}

export interface ClientModMatchCandidate extends ServerModMatchCandidate {
  path: string
}

/**
 * Match client mods against existing `<instance>/server/mods` entries.
 * Falls back from `ino` (hardlink) -> `hash` (identical copy) -> `fileName` (same filename),
 * so copied or updated mods still match reliably.
 */
export function matchServerMods<T extends ServerModMatchCandidate>(
  clientMods: T[],
  serverMods: ServerModMatchCandidate[],
): T[] {
  const serverInos = new Set<number>()
  const serverHashes = new Set<string>()
  const serverFileNames = new Set<string>()

  for (const mod of serverMods) {
    if (mod.ino !== undefined && mod.ino > 0) serverInos.add(mod.ino)
    if (mod.hash) serverHashes.add(mod.hash)
    const name = mod.fileName || mod.path?.split(/[\\/]/).pop()
    if (name) serverFileNames.add(name.toLowerCase())
  }

  return clientMods.filter((mod) => {
    if (mod.ino !== undefined && mod.ino > 0 && serverInos.has(mod.ino)) return true
    if (mod.hash && serverHashes.has(mod.hash)) return true
    const name = mod.fileName || mod.path?.split(/[\\/]/).pop()
    if (name && serverFileNames.has(name.toLowerCase())) return true
    return false
  })
}

/**
 * Resolve initial selected server mods on mount/init.
 * If `desiredMods` (`instance.serverConfig.mods`) is explicitly saved, prefer it so user edits
 * survive tab switches without being clobbered by stale `<instance>/server/mods` files.
 */
export function resolveInitialServerMods<T extends ClientModMatchCandidate>(
  clientMods: T[],
  serverMods: ServerModMatchCandidate[],
  desiredMods: string[] | undefined,
  getFitMods: () => T[],
): { selected: T[]; locked: boolean } {
  if (desiredMods) {
    const desiredSet = new Set(desiredMods)
    return {
      selected: clientMods.filter((mod) => desiredSet.has(mod.path)),
      locked: false,
    }
  }
  if (serverMods.length > 0) {
    return {
      selected: matchServerMods(clientMods, serverMods),
      locked: true,
    }
  }
  return {
    selected: getFitMods(),
    locked: false,
  }
}
