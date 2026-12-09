import { CurseforgeV1Client } from '@xmcl/curseforge'
import type { InstanceFile } from '@xmcl/instance'
import { ModrinthV2Client } from '@xmcl/modrinth'
import {
  InstanceIOException,
  SharedProfileServiceKey,
  type PublishSharedProfileOptions,
  type ResolvedSharedProfile,
  type SharedProfileList,
  type SharedProfilePayload,
  type SharedProfilePreview,
  type SharedProfileService as ISharedProfileService,
  type SharedProfileSummary,
} from '@xmcl/runtime-api'
import { readdir, stat } from 'fs-extra'
import { join, posix } from 'path'
import { Inject, LauncherApp, LauncherAppKey } from '~/app'
import {
  resolveXmclApiBaseUrl,
  XMCL_API_ENVIRONMENT_FLIGHT,
} from '~/app/xmclApiBaseUrl'
import { kFlights } from '~/infra'
import { InstanceService } from '~/instance'
import { kResourceManager, kResourceWorker } from '~/resource'
import { AbstractService, ExposeServiceKey } from '~/service'
import { kXmclSessionAuthorization, XmclAccountService } from '~/xmclAccount/XmclAccountService'
import { resolveInstanceFiles } from './utils/resolveInstanceFiles'
import {
  extractSharedProfileMods,
  parseSharedProfilePayload,
  resolveSharedProfileMods,
  sanitizeRuntimeForSharedProfile,
} from './utils/sharedProfile'

export {
  extractSharedProfileMods,
  parseSharedProfilePayload,
  resolveSharedProfileMods,
  sanitizeRuntimeForSharedProfile,
} from './utils/sharedProfile'

@ExposeServiceKey(SharedProfileServiceKey)
export class SharedProfileService extends AbstractService implements ISharedProfileService {
  constructor(@Inject(LauncherAppKey) app: LauncherApp) {
    super(app)
  }

  private async getApiOrigin(): Promise<string> {
    if (process.env.NODE_ENV === 'development' && process.env.XMCL_SHARED_PROFILE_API_BASE_URL) {
      return process.env.XMCL_SHARED_PROFILE_API_BASE_URL.replace(/\/+$/, '')
    }
    const flights = await this.app.registry.get(kFlights).catch((): Record<string, any> => ({}))
    return resolveXmclApiBaseUrl(
      flights.xmclApiBaseUrl,
      this,
      flights[XMCL_API_ENVIRONMENT_FLIGHT],
    )
  }

  /**
   * Scan only `<instancePath>/mods` (top-level enabled files) and resolve their
   * Modrinth/CurseForge metadata via local ResourceManager + Modrinth hash /
   * CurseForge fingerprint lookup. Avoids hashing unrelated saves/xaero/libraries.
   */
  private async scanEnabledInstanceModFiles(instancePath: string): Promise<InstanceFile[]> {
    const modsDir = join(instancePath, 'mods')
    const entries = await readdir(modsDir).catch(() => [] as string[])
    const candidateNames = entries.filter(
      (name) => !name.endsWith('.disabled') && !name.endsWith('.txt') && !name.endsWith('.json') && !name.startsWith('.'),
    )
    if (candidateNames.length === 0) return []

    const worker = await this.app.registry.get(kResourceWorker)
    const manager = await this.app.registry.get(kResourceManager)
    const curseforgeClient = await this.app.registry.get(CurseforgeV1Client)
    const modrinthClient = await this.app.registry.get(ModrinthV2Client)

    const fileEntries: Array<{ fullPath: string; file: InstanceFile }> = []
    const statResults = await Promise.all(
      candidateNames.map(async (name) => {
        const fullPath = join(modsDir, name)
        const s = await stat(fullPath).catch(() => undefined)
        return s && s.isFile() ? { name, fullPath, stat: s } : undefined
      }),
    )

    const validFiles = statResults.filter((v): v is NonNullable<typeof v> => !!v)
    if (validFiles.length === 0) return []

    const snapshots = await manager.getSnapshotsByIno(validFiles.map((f) => f.stat.ino)).catch(() => [])
    const snapByIno = new Map(snapshots.map((s) => [s.ino, s]))

    const hashes = await Promise.all(
      validFiles.map(async (f) => {
        const snap = snapByIno.get(f.stat.ino)
        if (snap?.sha1) return snap.sha1
        return await worker.checksum(f.fullPath, 'sha1')
      }),
    )

    const metadatas = await manager.getMetadataByHashes(hashes).catch(() => [])
    const unresolved: Array<{ fullPath: string; file: InstanceFile }> = []

    for (let i = 0; i < validFiles.length; i++) {
      const f = validFiles[i]
      const sha1 = hashes[i]
      const meta = metadatas[i]
      const instFile: InstanceFile = {
        path: `mods/${f.name}`,
        hashes: { sha1 },
        size: f.stat.size,
        modrinth: meta?.modrinth,
        curseforge: meta?.curseforge,
      }
      fileEntries.push({ fullPath: f.fullPath, file: instFile })
      if (!instFile.modrinth && !instFile.curseforge) {
        unresolved.push({ fullPath: f.fullPath, file: instFile })
      }
    }

    if (unresolved.length > 0) {
      await resolveInstanceFiles(
        unresolved.map((u) => u.file),
        curseforgeClient,
        modrinthClient,
      )

      const stillUnresolved = unresolved.filter((u) => !u.file.modrinth && !u.file.curseforge)
      if (stillUnresolved.length > 0) {
        const byFingerprint = new Map<number, InstanceFile>()
        const fingerprints = await Promise.all(
          stillUnresolved.map(async (u) => {
            const fp = await worker.fingerprint(u.fullPath).catch(() => 0)
            return { fp, file: u.file }
          }),
        )
        for (const { fp, file } of fingerprints) {
          if (fp > 0) byFingerprint.set(fp, file)
        }
        if (byFingerprint.size > 0) {
          const cfMatches = await curseforgeClient
            .getFingerprintsMatchesByGameId(432, [...byFingerprint.keys()])
            .catch(() => ({ exactMatches: [] }))
          for (const match of cfMatches.exactMatches) {
            const target = byFingerprint.get(match.file.fileFingerprint)
            if (target && !target.curseforge) {
              target.curseforge = {
                projectId: match.file.modId,
                fileId: match.file.id,
              }
            }
          }
        }
      }
    }

    return fileEntries.map((e) => e.file)
  }

  private async buildAuthHeaders(method: string, url: string): Promise<Record<string, string>> {
    const accountService = await this.app.registry.get(XmclAccountService)
    const authorization = await accountService[kXmclSessionAuthorization]({ method, url })
    if (!authorization) {
      throw new Error('xmcl_account_session_missing')
    }
    const tokenType = authorization.tokenType === 'DPoP' ? 'DPoP' : 'Bearer'
    const headers: Record<string, string> = {
      Authorization: `${tokenType} ${authorization.accessToken}`,
    }
    if (authorization.dpopProof) {
      headers.DPoP = authorization.dpopProof
    }
    return headers
  }

  private async readApiError(response: Response): Promise<Error> {
    let code = `http_${response.status}`
    let message = response.statusText || code
    try {
      const body = (await response.json()) as { error?: string; message?: string }
      if (body?.error) code = body.error
      if (body?.message) message = body.message
    } catch {
      // Ignore non-JSON error body
    }
    const err = new Error(message || code)
    ;(err as any).code = code
    ;(err as any).status = response.status
    return err
  }

  async previewSharedProfile(instancePath: string): Promise<SharedProfilePreview> {
    const instanceService = await this.app.registry.get(InstanceService)
    const instance = instanceService.state.all[instancePath]
    if (!instance) {
      throw new InstanceIOException({ instancePath, type: 'instanceNotFound' })
    }

    const modFiles = await this.scanEnabledInstanceModFiles(instancePath)
    const { mods, skippedMods } = extractSharedProfileMods(modFiles)
    const apiOrigin = await this.getApiOrigin()

    return {
      name: instance.name || posix.basename(instancePath.replace(/\\/g, '/')),
      runtime: instance.runtime,
      apiOrigin,
      mods,
      skippedMods,
      existing: instance.sharedProfile
        ? {
            id: instance.sharedProfile.id,
            url: instance.sharedProfile.url,
            revision: instance.sharedProfile.revision,
            updatedAt: instance.sharedProfile.updatedAt,
          }
        : undefined,
    }
  }

  async listSharedProfiles(): Promise<SharedProfileList> {
    const apiOrigin = (await this.getApiOrigin()).replace(/\/+$/, '')
    const listUrl = `${apiOrigin}/v1/profiles`
    const authHeaders = await this.buildAuthHeaders('GET', listUrl)
    const response = await this.app.fetch(listUrl, {
      method: 'GET',
      headers: {
        ...authHeaders,
        Accept: 'application/json',
      },
    })
    if (!response.ok) {
      throw await this.readApiError(response)
    }
    const body = (await response.json()) as {
      profiles?: unknown[]
      limit?: unknown
    }
    const profiles: SharedProfileSummary[] = Array.isArray(body.profiles)
      ? body.profiles
          .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
          .map((item) => ({
            id: typeof item.id === 'string' ? item.id : '',
            url: typeof item.url === 'string' ? item.url : '',
            name: typeof item.name === 'string' ? item.name : '',
            revision: typeof item.revision === 'number' ? item.revision : 1,
            runtime: (item.runtime && typeof item.runtime === 'object'
              ? item.runtime
              : { minecraft: '' }) as SharedProfileSummary['runtime'],
            modCount: typeof item.modCount === 'number' ? item.modCount : 0,
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
          }))
          .filter((item) => !!item.id && !!item.url)
      : []
    const limit = typeof body.limit === 'number' && Number.isFinite(body.limit) ? body.limit : 20
    return { profiles, limit }
  }

  async publishSharedProfile(options: PublishSharedProfileOptions): Promise<SharedProfilePayload> {
    const { instancePath } = options
    const instanceService = await this.app.registry.get(InstanceService)
    const instance = instanceService.state.all[instancePath]
    if (!instance) {
      throw new InstanceIOException({ instancePath, type: 'instanceNotFound' })
    }

    const preview = await this.previewSharedProfile(instancePath)
    const name = (options.name ?? preview.name).trim() || preview.name
    const runtime = sanitizeRuntimeForSharedProfile(instance.runtime)
    if (!runtime.minecraft) {
      throw new Error('Instance is missing Minecraft version')
    }

    const body = JSON.stringify({
      name,
      runtime,
      mods: preview.mods,
    })

    const apiOrigin = preview.apiOrigin.replace(/\/+$/, '')
    const existingId = options.targetProfileId?.trim() || instance.sharedProfile?.id

    const sendRequest = async (method: 'POST' | 'PUT', url: string) => {
      const authHeaders = await this.buildAuthHeaders(method, url)
      return await this.app.fetch(url, {
        method,
        headers: {
          ...authHeaders,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body,
      })
    }

    let response: Response
    if (existingId) {
      const updateUrl = `${apiOrigin}/v1/profiles/${encodeURIComponent(existingId)}`
      response = await sendRequest('PUT', updateUrl)
      // If the remote profile was deleted or no longer exists, create a fresh link.
      if (response.status === 404) {
        const createUrl = `${apiOrigin}/v1/profiles`
        response = await sendRequest('POST', createUrl)
      }
    } else {
      const createUrl = `${apiOrigin}/v1/profiles`
      response = await sendRequest('POST', createUrl)
    }

    if (!response.ok) {
      throw await this.readApiError(response)
    }

    const payload = parseSharedProfilePayload(await response.json())

    await instanceService.editInstance({
      instancePath,
      sharedProfile: {
        id: payload.id,
        url: payload.url,
        revision: payload.revision,
        updatedAt: payload.updatedAt,
      },
    })

    return payload
  }

  async deleteSharedProfile(instancePath: string): Promise<void> {
    const instanceService = await this.app.registry.get(InstanceService)
    const instance = instanceService.state.all[instancePath]
    if (!instance) {
      throw new InstanceIOException({ instancePath, type: 'instanceNotFound' })
    }

    const binding = instance.sharedProfile
    if (binding?.id) {
      await this.deleteSharedProfileById(binding.id)
      return
    }

    await instanceService.editInstance({
      instancePath,
      sharedProfile: null as any,
    })
  }

  async deleteSharedProfileById(id: string): Promise<void> {
    const trimmed = id.trim()
    if (!trimmed) return
    const apiOrigin = (await this.getApiOrigin()).replace(/\/+$/, '')
    const deleteUrl = `${apiOrigin}/v1/profiles/${encodeURIComponent(trimmed)}`
    const authHeaders = await this.buildAuthHeaders('DELETE', deleteUrl)
    const response = await this.app.fetch(deleteUrl, {
      method: 'DELETE',
      headers: authHeaders,
    })
    if (!response.ok && response.status !== 404) {
      throw await this.readApiError(response)
    }

    const instanceService = await this.app.registry.get(InstanceService)
    for (const [instPath, inst] of Object.entries(instanceService.state.all)) {
      if (inst.sharedProfile?.id === trimmed) {
        await instanceService.editInstance({
          instancePath: instPath,
          sharedProfile: null as any,
        })
      }
    }
  }

  async fetchSharedProfile(url: string): Promise<SharedProfilePayload> {
    const trimmed = url.trim()
    if (!trimmed) {
      throw new Error('Shared profile URL is required')
    }
    const response = await this.app.fetch(trimmed, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    })
    if (!response.ok) {
      throw await this.readApiError(response)
    }
    return parseSharedProfilePayload(await response.json(), trimmed)
  }

  async resolveSharedProfile(url: string): Promise<ResolvedSharedProfile> {
    const profile = await this.fetchSharedProfile(url)
    const [curseforgeClient, modrinthClient] = await Promise.all([
      this.app.registry.get(CurseforgeV1Client),
      this.app.registry.get(ModrinthV2Client),
    ])
    const { files, unresolvedCount } = await resolveSharedProfileMods(
      profile.mods,
      curseforgeClient,
      modrinthClient,
    )
    return {
      profile,
      files,
      unresolvedCount,
    }
  }
}
