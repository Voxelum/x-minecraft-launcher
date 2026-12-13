import type { InstanceUpstream } from '@xmcl/instance'
import { randomUUID } from 'crypto'

export interface ExportUpstreamOptions {
  instanceUpstream?: InstanceUpstream
  metadataPackId?: string
  version?: string
  name?: string
  instanceName?: string
  generateId?: () => string
}

/**
 * Resolve the upstream to embed in `xmcl.json` when exporting a modpack.
 * - Preserves existing market upstreams (Modrinth, CurseForge, FTB, etc.).
 * - For private/custom packs without a market upstream (or already using
 *   `local-modpack`), reuses or generates a stable `packId` UUID so friends can
 *   update their existing instance in-place with `instance-lock.json` diffing.
 */
export function resolveExportLocalUpstream(options: ExportUpstreamOptions): {
  upstream: InstanceUpstream
  packIdToPersist?: string
} {
  const {
    instanceUpstream,
    metadataPackId,
    version,
    name,
    instanceName,
    generateId = randomUUID,
  } = options

  if (instanceUpstream && instanceUpstream.type !== 'local-modpack') {
    return { upstream: instanceUpstream }
  }

  const packId =
    (instanceUpstream?.type === 'local-modpack' ? instanceUpstream.id : undefined) ||
    metadataPackId ||
    generateId()

  return {
    upstream: {
      type: 'local-modpack',
      id: packId,
      version: version || undefined,
      name: name || instanceName || undefined,
    },
    packIdToPersist: metadataPackId !== packId ? packId : undefined,
  }
}

/**
 * Resolve the effective upstream when opening a modpack archive:
 * prefers cached market upstream, falling back to `xmcl.json` upstream (e.g.
 * `local-modpack`) instead of clobbering it with `undefined`.
 */
export function resolveOpenedModpackUpstream(
  cachedUpstream: InstanceUpstream | undefined,
  xmclJsonUpstream: InstanceUpstream | undefined,
): InstanceUpstream | undefined {
  return cachedUpstream ?? xmclJsonUpstream
}
