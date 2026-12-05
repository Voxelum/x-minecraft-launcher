import type { InstanceFile } from '@xmcl/instance'
import type { ModFile } from '@/util/mod'

export type ModDependencyInstallation = [InstanceFile, ModFile]

export {
  type InstalledModDependencyTarget,
  type RemoteCurseforgeDependencyRequirement,
  type RemoteModrinthDependencyRequirement,
  collectMissingCurseforgeDependencies,
  collectMissingModrinthDependencies,
  deduplicateModDependencyInstallations,
  extractModNameStem,
  getModDependencyIdentity,
  hasDisabledModDependencyMatch,
} from '@xmcl/instance'
