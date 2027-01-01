import { InstanceData, InstanceFile, InstanceUpstream, PartialRuntimeVersions } from '@xmcl/instance'
import { CachedFTBModpackVersionManifest } from '@xmcl/runtime-api'
import { InjectionKey, Ref } from 'vue'
import { DialogKey } from './dialog'

export type InstanceInstallOptions = {
  type: 'upstream'
  instancePath: string
  modpack: string
  upstream: InstanceUpstream
} | {
  type: 'local-modpack'
  instancePath?: string
  modpack: string
  upstream?: InstanceUpstream
} | {
  type: 'xmcl-profile'
  instancePath: string
  files: InstanceFile[]
  runtime: PartialRuntimeVersions
  upstream: InstanceUpstream
} | {
  type: 'ftb'
  newManifest: CachedFTBModpackVersionManifest
  oldManifest: CachedFTBModpackVersionManifest
  upstream: InstanceUpstream
} | {
  type: 'server-pack'
  /** Dedicated server instance and installed release at download time. */
  instancePath: string
  expectedTarget: string
  /** Already-downloaded server pack archive (CurseForge zip or Modrinth mrpack). */
  archive: string
  /** Pack-version label recorded after a successful update. */
  version?: string
  /** The archive is a Modrinth `.mrpack`. */
  modrinth?: boolean
  /** Upstream the instance points at after the update. */
  upstream: InstanceUpstream
} | {
  type: 'updates'
  oldFiles: InstanceFile[]
  files: InstanceFile[]
  id: string
  /**
   * Optional runtime patch (e.g. mod loader upgrade) to apply alongside file updates.
   */
  runtime?: PartialRuntimeVersions
  /**
   * Projects that could not be resolved to a compatible version for the current
   * instance (e.g. from a collection bulk install). Shown as an alert in the
   * install dialog so the user knows what was left out.
   */
  incompatible?: Array<{ id: string; name: string }>
}

export const InstanceInstallDialog: DialogKey<InstanceInstallOptions> = 'instance-install'
export const UnresolvedFilesDialogKey: DialogKey<void> = 'unresolved-files'
export const BaseSettingModUpgradeDialogKey: DialogKey<{ minecraftVersion: string }> = 'base-setting-mod-upgrade'
export const ShareProfileDialogKey: DialogKey<string | undefined> = 'share-profile'
export const kUpstream: InjectionKey<Ref<{ upstream: InstanceData['upstream']; minecraft: string }>> = Symbol('Upstream')
