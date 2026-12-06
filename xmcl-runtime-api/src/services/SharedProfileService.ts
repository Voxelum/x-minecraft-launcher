import type { InstanceFile, PartialRuntimeVersions, RuntimeVersions } from '@xmcl/instance'
import { ServiceKey } from './Service'

export interface SharedProfileModrinthMod {
  modrinth: {
    projectId: string
    versionId: string
  }
}

export interface SharedProfileCurseforgeMod {
  curseforge: {
    projectId: number
    fileId: number
  }
}

export type SharedProfileModEntry = SharedProfileModrinthMod | SharedProfileCurseforgeMod

export interface SharedProfilePayload {
  id: string
  url: string
  name: string
  revision: number
  runtime: PartialRuntimeVersions
  mods: SharedProfileModEntry[]
  createdAt: string
  updatedAt: string
}

export interface SharedProfilePreview {
  name: string
  runtime: RuntimeVersions
  apiOrigin: string
  mods: SharedProfileModEntry[]
  skippedMods: string[]
  existing?: {
    id: string
    url: string
    revision: number
    updatedAt?: string
  }
}

export interface ResolvedSharedProfile {
  profile: SharedProfilePayload
  files: InstanceFile[]
  unresolvedCount: number
}

export interface PublishSharedProfileOptions {
  instancePath: string
  /** Optional display name override; defaults to instance name */
  name?: string
}

export interface SharedProfileService {
  /**
   * Scan the instance's enabled mods and separate downloadable platform mods
   * (Modrinth/CurseForge) from local-only mods that will be skipped.
   */
  previewSharedProfile(instancePath: string): Promise<SharedProfilePreview>

  /**
   * Publish or update the instance's shared profile on the XMCL Web API.
   * Requires an active XMCL account session.
   */
  publishSharedProfile(options: PublishSharedProfileOptions): Promise<SharedProfilePayload>

  /**
   * Delete the instance's shared profile on the XMCL Web API and clear its local binding.
   * Requires an active XMCL account session.
   */
  deleteSharedProfile(instancePath: string): Promise<void>

  /**
   * Fetch a plain-text JSON shared profile by its short URL (public, no login required).
   */
  fetchSharedProfile(url: string): Promise<SharedProfilePayload>

  /**
   * Fetch a shared profile by URL and resolve its platform mod references into
   * downloadable `InstanceFile[]` entries compatible with `InstanceInstallService`.
   */
  resolveSharedProfile(url: string): Promise<ResolvedSharedProfile>
}

export const SharedProfileServiceKey: ServiceKey<SharedProfileService> = 'SharedProfileService'
