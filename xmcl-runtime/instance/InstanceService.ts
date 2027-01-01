import { getRestoreGate, RestoreWriter } from '~/infra/restoreGate'
import { recoverRestore } from '~/infra/recoverRestore'
import type { RestoreInstancePlan } from '~/backup/restoreMaintenance'
import {
  CreateInstanceOptions,
  duplicateInstance,
  InstanceDataWithTime,
  InstanceSchema,
  computeInstanceEditChanges,
  createInstance,
  createServerInstance,
  ServerInstanceSchema,
  type EditInstanceOptions,
  DuplicateInstanceTrackerEvents,
  type InstanceUpstream,
} from '@xmcl/instance'
import {
  InstanceGroupDataOrStringArray,
  InstanceModpackMetadataSchema,
  InstanceServiceKey,
  InstanceState,
  InstancesSchema,
  isUpstreamIsSameOrigin,
  type LinkedDirectory,
  type LinkedDirectoryConflict,
  type LinkedDirectoryConflictCandidate,
  LockKey,
  DuplicateInstanceTask,
  type InstanceService as IInstanceService,
  type SharedState,
} from '@xmcl/runtime-api'

/**
 * Upstream identity meaning "the same pack release": client and server
 * installs of one release share the release's upstream id (the market file
 * differs per side, the release id does not). Version inheritance must not
 * cross releases — an older release's server install would otherwise inherit
 * a newer sibling's recorded label and show the wrong version suffix.
 */
function isSameUpstreamRelease(a: InstanceUpstream, b: InstanceUpstream) {
  if (a.type !== b.type) return false
  if (a.type === 'curseforge-modpack') {
    const other = b as Extract<InstanceUpstream, { type: 'curseforge-modpack' }>
    const self = a as Extract<InstanceUpstream, { type: 'curseforge-modpack' }>
    return self.modId === other.modId && self.fileId === other.fileId
  }
  if (a.type === 'modrinth-modpack') {
    const other = b as Extract<InstanceUpstream, { type: 'modrinth-modpack' }>
    const self = a as Extract<InstanceUpstream, { type: 'modrinth-modpack' }>
    return self.projectId === other.projectId && self.versionId === other.versionId
  }
  return isUpstreamIsSameOrigin(a, b)
}
import { writeFile as writeFileAtomically } from 'atomically'
import { randomUUID } from 'crypto'
import { scanLinkedDirectoryPath, type DiscoveredInstance } from './linkedDirectoryScanner'
import { AnyError, isSystemError } from '@xmcl/utils'
import filenamify from 'filenamify'
import { fileTypeFromBuffer, fileTypeFromFile } from 'file-type'
import { constants, existsSync } from 'fs'
import { access, ensureDir, lstat, readFile, readdir, readlink, readJson, rename, rm, stat, writeFile, writeJson } from 'fs-extra'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'path'
import { Inject, LauncherAppKey, kGameDataPath, type PathResolver } from '~/app'
import { ImageStorage, kTasks, Tasks, ZipManager } from '~/infra'
import { VersionMetadataService } from '~/install/VersionMetadataService'
import { ExposeServiceKey, ServiceStateManager, Singleton, StatefulService } from '~/service'
import { validateDirectory } from '~/util/validate'
import { LauncherApp } from '../app/LauncherApp'
import { ENOENT_ERROR, exists, isDirectory, isPathDiskRootPath, linkOrCopyFile, readdirEnsured } from '../util/fs'
import { getMediaIconPath, resolveInstanceIcon, serializeInstanceIcon, toMediaIconUrl } from './instanceIcon'
import { requireObject, requireString } from '../util/object'
import { getTracker } from '~/util/taskHelper'
import { getJavaReferenceGate } from '~/java/javaReferenceGate'
import { readEntry } from '@xmcl/unzip'
import { findPackManifestEntry, getLockZipPath, getPackManifestName } from '~/modpack/utils/lockPackSource'
import { getModpackSourceVersion } from '~/modpack/utils/getModpackSourceVersion'
import { parseManifestJson } from '~/modpack/utils/parseManifestJson'

const INSTANCES_FOLDER = 'instances'
const SERVER_INSTANCES_FOLDER = 'server_instances'
/** Version-like tail found in legacy artifact names. */
const LEGACY_NAME_TAIL = /^\d+(?:\.\d+)*(?:[-+.][\w.]+)?$/
// A broken sidebar layout must not invalidate the registry of external instances.
const startupSchema = InstancesSchema.extend({ groups: InstancesSchema.shape.groups.catch([]) })

function mapGroupPaths(groups: InstanceState['groups'], map: (path: string) => string) {
  return groups.map(g => typeof g === 'string' ? map(g) : { ...g, instances: g.instances.map(map) })
}

/**
 * Provide instance splitting service. It can split the game into multiple environment and dynamically deploy the resource to run.
 */
@ExposeServiceKey(InstanceServiceKey)
export class InstanceService extends StatefulService<InstanceState> implements IInstanceService {
  // Strong references so the handler stays alive until removal or
  // explicit unregister; previously these were `WeakRef`s, which made
  // inline arrow handlers (e.g. abort-on-delete callbacks registered
  // by InstanceInstallService) eligible for GC mid-install and break
  // the install/delete cancellation handshake.
  #removeHandlers: Record<string, Array<() => Promise<void> | void>> = {}
  #linkedDirInstances = new Map<string, Set<string>>()
  #excludedPaths = new Set<string>()
  // Keep registrations across metadata writes while access is denied. Unlike
  // managed folders, external instances cannot be rediscovered by readdir.
  #deniedExternalPaths = new Set<string>()
  #deniedLayout: InstanceState['groups'] = []
  #registryError?: Error
  #pendingDiscovered = new Map<string, { dirId: string; item: DiscoveredInstance }>()
  #metadataWriter?: RestoreWriter
  private selectedInstance = ''
  #onRenamedInstancePath?: (oldPath: string, newPath: string) => void
  // Legacy name-with-version display names collected during initialization,
  // applied once the initializer settles (editInstance awaits it).
  #pendingModpackNameFixes: Array<{ path: string; name: string; matched: string }> = []

  constructor(
    @Inject(LauncherAppKey) app: LauncherApp,
    @Inject(ServiceStateManager) store: ServiceStateManager,
    @Inject(VersionMetadataService) private versionMetadataService: VersionMetadataService,
    @Inject(kGameDataPath) private getPath: PathResolver,
    @Inject(ImageStorage) private imageStore: ImageStorage,
    @Inject(kTasks) private tasks: Tasks,
  ) {
    super(
      app,
      () => store.registerStatic(new InstanceState(), InstanceServiceKey),
      async () => {
        // instances.json is launcher-level state and stays in appData: it must
        // not travel with the game data root on a migration. Managed instances
        // are stored relative to the (movable) instances folder, so they still
        // resolve after a root change. Fall back once to the legacy game-root
        // copy so groups/selection survive the move of this file into appData.
        await recoverRestore(app)
        const instancesPath = join(this.app.appDataPath, 'instances.json')
        const legacyInstancesPath = this.getPath('instances.json')
        let fromLegacyRoot = false
        const instanceConfig = await readJson(instancesPath)
          .catch(async (e) => {
            if (!isSystemError(e) || e.code !== ENOENT_ERROR || legacyInstancesPath === instancesPath) throw e
            const legacy = await readJson(legacyInstancesPath)
            fromLegacyRoot = true
            return legacy
          })
          .then(startupSchema.parse)
          .catch((e) => {
            if (!isSystemError(e) || e.code !== ENOENT_ERROR) {
              // We can still list managed folders, but a partial snapshot must
              // not replace an unreadable registry on the next sidebar update.
              this.#registryError = e
              this.warn(e)
            }
            return InstancesSchema.parse({})
          })
        for (const p of instanceConfig.excludedInstancePaths) {
          this.#excludedPaths.add(this.#toComparePath(p))
        }
        const serverInstancesPath = join(this.app.appDataPath, 'server-instances.json')
        const serverConfig = await readJson(serverInstancesPath)
          .then(InstancesSchema.parse)
          .catch(() => InstancesSchema.parse({}))
        const serverExternal = serverConfig.instances.map(p => isAbsolute(p) ? p : this.getServerPathUnder(p))
        const managed = [
          ...(await readdirEnsured(this.getPathUnder())).map(p => this.getPathUnder(p)),
          ...(await readdirEnsured(this.getServerPathUnder())).map(p => this.getServerPathUnder(p)),
        ]

        this.log(
          `Found ${managed.length} managed instances and ${instanceConfig.instances.length} external instances.`,
        )

        const resolveInstancePath = (path: string) => isAbsolute(path) ? path : this.getPathUnder(path)
        const all = [...new Set([...instanceConfig.instances.map(resolveInstancePath), ...serverExternal, ...managed])]
        const staleInstances = new Set<string>()

        const renamed = new Map<string, string>()
        await Promise.all(
          all.map(async (path) => {
            if (basename(path).startsWith('.')) {
              return
            }
            if (this.#excludedPaths.has(this.#toComparePath(path))) {
              return
            }
            const loaded = await this.loadInstance(path, (old, newPath) => renamed.set(old, newPath), () => {
              if (!this.isUnderManaged(path)) this.#deniedExternalPaths.add(path)
            })
            if (!loaded && !this.#deniedExternalPaths.has(path)) {
              staleInstances.add(path)
            }
          }),
        )

        const currentPath = (path: string) => {
          const resolved = resolveInstancePath(path)
          return renamed.get(resolved) ?? resolved
        }
        this.selectedInstance = instanceConfig.selectedInstance ? currentPath(instanceConfig.selectedInstance) : ''
        const groups = mapGroupPaths(instanceConfig.groups, currentPath)

        if (this.#deniedExternalPaths.size) this.#deniedLayout = groups
        this.state.instanceGroupsSet(groups)
        this.state.linkedDirectoriesSet(instanceConfig.linkedDirectories)
        for (const d of this.state.linkedDirectories) {
          if (!d.enabled) continue
          try {
            await this.#syncLinkedDirectory(d)
          } catch (e) {
            this.warn(`Failed to scan linked directory ${d.path}: ${e}`)
          }
        }

        this.#onRenamedInstancePath = (oldPath: string, newPath: string) => {
          const groups = this.state.groups
          for (const group of groups) {
            if (typeof group === 'string') {
              if (group === oldPath) {
                const idx = groups.indexOf(group)
                groups[idx] = newPath
              }
            } else {
              const idx = group.instances.indexOf(oldPath)
              if (idx !== -1) {
                group.instances[idx] = newPath
              }
            }
          }
          this.state.instanceGroupsSet(groups)
        }

        // Migration must not depend on a renderer changing the layout: the next
        // data-root move transfers instances/ but leaves the legacy file behind.
        if (!this.#registryError && (fromLegacyRoot || staleInstances.size || renamed.size)) {
          const snapshot = {
            ...instanceConfig,
            selectedInstance: this.#storedPath(this.selectedInstance),
            instances: instanceConfig.instances
              .filter(p => !staleInstances.has(resolveInstancePath(p)))
              .map(p => this.#storedPath(currentPath(p))),
            groups: mapGroupPaths(groups, p => this.#storedPath(p)),
            excludedInstancePaths: [...this.#excludedPaths],
          }
          if (fromLegacyRoot) {
            // Never leave a truncated primary file that shadows a valid legacy copy.
            await writeFileAtomically(instancesPath, JSON.stringify(snapshot, null, 2)).catch((e) => {
              // Keep the loaded inventory usable but never acknowledge a partial
              // migration or replace its source with an incomplete snapshot.
              this.#registryError = e
              this.warn(e)
            })
          } else {
            await writeJson(instancesPath, snapshot)
          }
          await writeJson(serverInstancesPath, {
            instances: serverExternal
              .filter((p) => !staleInstances.has(p))
              .map(p => this.normalizeServerInstancePath(p)),
          })
        }

        const gate = getRestoreGate(app)
        const metadataWriter = gate.writer(async () => {
          if (!this.#registryError) await writeFile(instancesPath, this.prepareRestoreInstances([]))
          await writeFile(serverInstancesPath, this.prepareServerInstances())
        })
        this.#metadataWriter = metadataWriter
        this.state.subscribe('instanceGroupsSet', () => metadataWriter.schedule())
        this.state.subscribe('instanceAdd', ({ path }) => {
          // Named subscriptions run before the instanceAdd broadcast. Restore the
          // placement first so the renderer does not auto-group the returning path.
          if (this.#deniedExternalPaths.has(path)) {
            this.state.instanceGroupsSet(this.#groupsForPersistence())
            this.#deniedExternalPaths.delete(path)
          }
          metadataWriter.schedule()
        })
        this.state.subscribe('instanceRemove', (path) => {
          this.#deniedExternalPaths.delete(path)
          metadataWriter.schedule()
        })
        this.state.subscribe('linkedDirectoriesSet', () => metadataWriter.schedule())
        this.state.subscribe('linkedDirectoryAdd', () => metadataWriter.schedule())
        this.state.subscribe('linkedDirectoryUpdate', () => metadataWriter.schedule())
        this.state.subscribe('linkedDirectoryRemove', () => metadataWriter.schedule())
        const instanceWriters = new Map<string, RestoreWriter>()
        this.state.subscribe('instanceEdit', ({ path }) => {
          if (gate.suppressPersistence) return
          let writer = instanceWriters.get(path)
          if (!writer) {
            writer = gate.writer(async () => {
              const inst = this.state.all[path]
              if (!inst) return
              const metadata = { ...inst, icon: serializeInstanceIcon(inst.icon, path) }
              const persisted = inst.instanceType === 'serverInstance' ? ServerInstanceSchema.parse(metadata) : metadata
              await writeFile(join(path, 'instance.json'), JSON.stringify(persisted, null, 2))
              this.log(`Saved instance ${path}`)
            }, 0, 'java-update')
            instanceWriters.set(path, writer)
          }
          writer.schedule()
        })
        app.registryDisposer(async () => {
          await metadataWriter.flush()
          await Promise.all([...instanceWriters.values()].map(w => w.flush()))
        })

        // Recover the modpack version of installed packs (from the cached
        // source archive their lock references, an on-disk manifest, or a
        // same-origin instance) and queue the legacy name cleanup. The
        // version write is awaited so the renderer never sees an
        // unrecorded pack; the rename goes through editInstance, which
        // awaits this initializer, so it runs after initialization.
        await this.#recoverInstalledModpackVersions().catch((e) => this.warn(e))
        if (this.#pendingModpackNameFixes.length) {
          void this.#applyModpackNameFixes()
        }
      },
    )
    const gate = getRestoreGate(app)
    gate.guardState(this.state)
    gate.guardMethods(this, [
      'persistInstanceGroups',
      'loadInstance',
      'createInstance',
      'duplicateInstance',
      'deleteInstance',
      'editInstance',
      'setInstanceModpackMetadata',
      'acquireInstanceById',
      'addLinkedDirectory',
      'removeLinkedDirectory',
      'toggleLinkedDirectory',
      'renameLinkedDirectory',
      'scanLinkedDirectory',
      'scanAllLinkedDirectories',
      'resolveLinkedDirectoryConflicts',
    ])
    const javaGate = getJavaReferenceGate(app)
    javaGate.guardReferenceMutation<InstanceDataWithTime>(this.state, 'instanceAdd', instance => [instance.java])
    javaGate.guardReferenceMutation<Partial<InstanceDataWithTime>>(this.state, 'instanceEdit', changes => [changes.java])
    javaGate.guardReferenceMutation<InstanceDataWithTime[]>(this.state, 'instanceRestore', instances => instances.map(instance => instance.java))
    javaGate.guardMethods(this, ['loadInstance', 'createInstance', 'duplicateInstance', 'editInstance'])
  }

  // Renderer reconciliation only knows loaded instances. Restore unavailable
  // members in the disk snapshot, not in the list of clickable sidebar items.
  #groupsForPersistence() {
    if (!this.#deniedExternalPaths.size) return this.state.groups
    const groups = [...this.state.groups]
    for (const [index, saved] of this.#deniedLayout.entries()) {
      if (typeof saved === 'string') {
        if (this.#deniedExternalPaths.has(saved) && !groups.includes(saved)) groups.splice(index, 0, saved)
        continue
      }
      if (!saved.instances.some(path => this.#deniedExternalPaths.has(path))) continue
      // Auto-routing can recreate an empty bucket with a fresh id. Never use
      // its display name as identity: a manual folder may have the same name.
      const auto = saved.autoGroup
      const pos = groups.findIndex(g => typeof g !== 'string' && (auto
        ? g.autoGroup?.strategy === auto.strategy && g.autoGroup.bucket === auto.bucket
        : g.id === saved.id))
      const current = groups[pos]
      const instances = current && typeof current !== 'string' ? [...current.instances] : []
      for (const [slot, path] of saved.instances.entries()) {
        if (this.#deniedExternalPaths.has(path) && !instances.includes(path)) instances.splice(slot, 0, path)
      }
      if (current && typeof current !== 'string') groups[pos] = { ...current, instances }
      else groups.splice(index, 0, { ...saved, instances })
    }
    return groups
  }

  #storedPath(path: string) {
    // Only client-instance paths are relativized: server instances keep their
    // absolute location here (instances.json references a selected server
    // instance as-is), and their own registry serializes them separately.
    if (!path) return path
    const clientRoot = resolve(this.getPathUnder())
    const full = resolve(path)
    return full.startsWith(clientRoot + sep) ? relative(this.getPathUnder(), path) : path
  }

  prepareRestoreInstances(incoming: RestoreInstancePlan[]): Buffer {
    if (this.#registryError) throw this.#registryError
    const normalize = (path: string) => this.#storedPath(path)
    const nonLinkedInstances = this.state.instances
      .filter(i => i.instanceType !== 'serverInstance' && !this.#isOwnedByLinkedDirectory(i.path))
      .map(i => i.path)
    const data = InstancesSchema.parse({
      selectedInstance: normalize(this.selectedInstance),
      instances: [...new Set([
        ...nonLinkedInstances,
        ...this.#deniedExternalPaths,
        ...incoming.filter(i => i.data.instanceType !== 'serverInstance').map(i => i.path),
      ])].map(normalize),
      groups: mapGroupPaths(this.#groupsForPersistence(), normalize),
      linkedDirectories: this.state.linkedDirectories,
      excludedInstancePaths: [...this.#excludedPaths],
    })
    return Buffer.from(JSON.stringify(data, null, 2))
  }

  /** Serialize the standalone server list, kept separate from instances.json. */
  prepareServerInstances(): Buffer {
    const data = InstancesSchema.parse({
      instances: this.state.instances
        .filter(i => i.instanceType === 'serverInstance' && !this.#isOwnedByLinkedDirectory(i.path))
        .map(i => this.normalizeServerInstancePath(i.path)),
    })
    return Buffer.from(JSON.stringify({ instances: data.instances }, null, 2))
  }

  private normalizeClientInstancePath(path: string) {
    const full = resolve(path)
    const root = resolve(this.getPathUnder())
    if (full === root || full.startsWith(root + sep)) return relative(root, full)
    return path
  }

  private normalizeServerInstancePath(path: string) {
    const full = resolve(path)
    const root = resolve(this.getServerPathUnder())
    if (full === root || full.startsWith(root + sep)) return relative(root, full)
    return path
  }

  publishRestoreInstances(incoming: RestoreInstancePlan[]) {
    const restored = incoming.map(({ path, data }) => {
      const instance = createInstance(data, () => path, this.versionMetadataService.getLatestRelease, false)
      instance.path = path
      instance.icon = resolveInstanceIcon(instance.icon, path)
      return instance
    })
    const paths = new Set(restored.map(instance => instance.path))
    this.state.instanceRestore([...this.state.instances.filter(instance => !paths.has(instance.path)), ...restored])
  }

  getInstanceModpackMetadata(path: string): Promise<InstanceModpackMetadataSchema | undefined> {
    const metadataPath = join(path, 'modpack-metadata.json')
    return readJson(metadataPath)
      .then(InstanceModpackMetadataSchema.parse)
      .catch(() => undefined)
  }

  setInstanceModpackMetadata(
    path: string,
    metadata: InstanceModpackMetadataSchema | undefined,
  ): Promise<void> {
    const metadataPath = join(path, 'modpack-metadata.json')
    if (metadata) {
      return writeJson(metadataPath, InstanceModpackMetadataSchema.parse(metadata))
    } else {
      return rm(metadataPath, { force: true }).catch(() => undefined)
    }
  }

  /**
   * Record the modpack version of installed packs. Client packs are read
   * from the cached source archive their instance-lock.json still
   * references; server packs are extracted in place, so their manifest
   * stays on disk. Instances whose packs ship no version metadata anywhere
   * (server packs often carry no manifest) then inherit the recorded
   * version of a same-origin instance. Idempotent: packs with a recorded
   * (non-default) version are skipped, so later startups only pay one
   * metadata read per instance.
   */
  async #recoverInstalledModpackVersions() {
    for (const instance of this.state.instances) {
      try {
        await this.#recoverInstanceModpackVersion(instance.path, instance.name)
      } catch (e) {
        this.warn('Failed to recover modpack version for ' + instance.path + ': ' + e)
      }
    }
    for (const instance of this.state.instances) {
      try {
        await this.inheritModpackVersion(instance.path)
      } catch (e) {
        this.warn('Failed to inherit modpack version for ' + instance.path + ': ' + e)
      }
    }
  }

  async #recoverInstanceModpackVersion(instancePath: string, currentName: string) {
    const metadata = await this.getInstanceModpackMetadata(instancePath)
    if (metadata?.modpackVersion && metadata.modpackVersion !== '0.0.1') {
      // An earlier run may have recorded the version while the rename was
      // blocked (the bare name is often occupied by a duplicate), so
      // re-derive the cleanup from the recorded version instead of giving
      // up after the first attempt.
      const suffix = '-' + metadata.modpackVersion
      if (currentName.endsWith(suffix) && currentName.length > suffix.length) {
        this.#queueLegacyNameFix(instancePath, currentName, currentName.slice(0, -suffix.length))
        return
      }
      // The name may embed an older version than the recorded one (the pack
      // was updated in place after the import). Only a version-like tail
      // after a dash triggers the source lookup, and the manifest name must
      // prefix the remainder exactly, so ordinary names never pay for the
      // archives and user-styled names stay untouched.
      // A version tail may itself contain dashes (semver prereleases such as
      // 15.0.0-beta.6), so scan every dash and keep the earliest remainder
      // that is version-like.
      let dash = -1
      for (let i = currentName.indexOf('-'); i >= 0; i = currentName.indexOf('-', i + 1)) {
        if (LEGACY_NAME_TAIL.test(currentName.slice(i + 1))) {
          dash = i
          break
        }
      }
      if (dash > 0) {
        const info = (await this.#packInfoFromLockZip(instancePath))
          ?? (await this.#packInfoFromManifestFiles(instancePath))
        if (info?.name && currentName.startsWith(info.name + '-')) {
          this.#queueLegacyNameFix(instancePath, currentName, info.name)
        }
      }
      return
    }
    // Client imports reference their cached source zip in instance-lock.json;
    // server packs are extracted in place, so their manifest stays on disk.
    const info = (await this.#packInfoFromLockZip(instancePath))
      ?? (await this.#packInfoFromManifestFiles(instancePath))
    if (!info) return
    await this.setInstanceModpackMetadata(instancePath, {
      ...(metadata ?? InstanceModpackMetadataSchema.parse({ version: 0 })),
      modpackVersion: info.version,
    })
    this.log('Recorded modpack version ' + info.version + ' for ' + instancePath)
    // The old resolver appended -version to imported names. Clean it up
    // only on an exact artifact match; user-styled names stay untouched.
    if (info.name && currentName === info.name + '-' + info.version) {
      this.#queueLegacyNameFix(instancePath, currentName, info.name)
    }
  }

  async #packInfoFromLockZip(instancePath: string): Promise<{ version: string; name?: string } | undefined> {
    const lock = await readJson(join(instancePath, 'instance-lock.json')).catch(() => undefined)
    const zipPath = getLockZipPath(lock)
    if (!zipPath || !existsSync(zipPath)) return undefined
    const zipManager = await this.app.registry.getOrCreate(ZipManager)
    const zip = await zipManager.open(zipPath)
    const entryName = findPackManifestEntry(Object.keys(zip.entries))
    if (!entryName) return undefined
    const manifest = parseManifestJson(await readEntry(zip.file, zip.entries[entryName]))
    const version = getModpackSourceVersion(manifest)
    return version ? { version, name: getPackManifestName(manifest) } : undefined
  }

  async #packInfoFromManifestFiles(instancePath: string): Promise<{ version: string; name?: string } | undefined> {
    for (const name of ['manifest.json', 'modrinth.index.json']) {
      try {
        const manifest = parseManifestJson(await readFile(join(instancePath, name)))
        const version = getModpackSourceVersion(manifest)
        if (version) return { version, name: getPackManifestName(manifest) }
      } catch {
        // Missing or malformed manifests: try the next candidate.
        continue
      }
    }
    return undefined
  }

  /**
   * Server packs often ship no manifest, and CurseForge/Modrinth upstreams
   * carry no version string either. When an instance has no recorded
   * version, inherit the one recorded for a same-release instance instead:
   * a server pack matches its client modpack of the same release through the
   * shared upstream identity (see isSameUpstreamRelease). Releases never
   * inherit from each other — an older release's install must not pick up a
   * newer sibling's label. The first recorded same-release
   * instance in state order wins; recorded versions are never overwritten
   * and no legacy-name cleanup is derived from inheritance. Server pack
   * installs call it right after creating the instance so a fresh server
   * shows its suffix immediately instead of waiting for the next restart's
   * recovery pass.
   */
  async inheritModpackVersion(instancePath: string) {
    const metadata = await this.getInstanceModpackMetadata(instancePath)
    if (metadata?.modpackVersion && metadata.modpackVersion !== '0.0.1') return
    const upstream = this.state.all[instancePath]?.upstream
    if (!upstream) return
    for (const other of this.state.instances) {
      if (other.path === instancePath) continue
      const otherUpstream = this.state.all[other.path]?.upstream
      if (!otherUpstream || !isSameUpstreamRelease(upstream, otherUpstream)) continue
      const otherMetadata = await this.getInstanceModpackMetadata(other.path)
      const version = otherMetadata?.modpackVersion
      if (!version || version === '0.0.1') continue
      await this.setInstanceModpackMetadata(instancePath, {
        ...(metadata ?? InstanceModpackMetadataSchema.parse({ version: 0 })),
        modpackVersion: version,
      })
      this.log('Inherited modpack version ' + version + ' for ' + instancePath + ' from ' + other.path)
      return
    }
  }

  /**
   * Queue the legacy-name cleanup for an instance whose current name is the
   * old resolver's `<name>-<version>` artifact. The rename itself stays
   * guarded inside editInstance; a blocked cleanup logs once per startup
   * instead of failing silently, so it lands as soon as the name frees up.
   */
  #queueLegacyNameFix(instancePath: string, currentName: string, name: string) {
    if (this.#pendingModpackNameFixes.some((fix) => fix.path === instancePath)) return
    const candidate = join(dirname(instancePath), filenamify(name, { replacement: '_' }))
    if (existsSync(candidate)) {
      this.warn('Legacy modpack name cleanup for ' + instancePath + ' is blocked: ' + candidate + ' already exists')
      return
    }
    this.#pendingModpackNameFixes.push({ path: instancePath, name, matched: currentName })
  }

  /**
   * Apply the deferred legacy-name cleanup collected during initialization.
   * A fix is skipped when the instance disappeared or was renamed while the
   * launcher was starting.
   */
  async #applyModpackNameFixes() {
    const fixes = this.#pendingModpackNameFixes.splice(0)
    for (const fix of fixes) {
      try {
        const instance = this.state.all[fix.path]
        if (!instance || instance.name !== fix.matched) continue
        this.log('Normalize legacy modpack name ' + fix.path + ' -> ' + fix.name)
        await this.editInstance({ instancePath: fix.path, name: fix.name })
      } catch (e) {
        this.warn('Failed to normalize modpack name for ' + fix.path + ': ' + e)
      }
    }
  }

  async getSharedInstancesState(): Promise<SharedState<InstanceState>> {
    await this.initialize()
    return this.state
  }

  async persistInstanceGroups(groups: InstanceState['groups'], legacyLayout?: InstanceState['groups']): Promise<boolean> {
    await this.initialize()
    // A denied registration may only have a folder in the legacy layout. The
    // renderer cannot distinguish it from a stale path when reconciling.
    if (legacyLayout && this.#deniedExternalPaths.size && !this.#deniedLayout.length) {
      this.#deniedLayout = InstanceGroupDataOrStringArray.parse(legacyLayout)
    }
    this.state.instanceGroupsSet(groups)
    const published = this.state.groups
    if (this.#registryError || !this.#metadataWriter) return false
    await this.#metadataWriter.flush()
    // A newer change can supersede this layout while the ordered writer drains.
    return this.state.groups === published
  }

  async #requireWritableRegistry() {
    await this.initialize()
    if (this.#registryError) throw this.#registryError
    try {
      await access(join(this.app.appDataPath, 'instances.json'), constants.W_OK)
    } catch (e) {
      if (!isSystemError(e) || e.code !== ENOENT_ERROR) throw e
      await access(this.app.appDataPath, constants.W_OK)
    }
  }

  protected getPathUnder(...ps: string[]) {
    return this.getPath(INSTANCES_FOLDER, ...ps)
  }

  protected getServerPathUnder(...ps: string[]) {
    return this.getPath(SERVER_INSTANCES_FOLDER, ...ps)
  }

  private getCandidatePath(name: string, type?: InstanceDataWithTime['instanceType']) {
    const root = type === 'serverInstance' ? this.getServerPathUnder() : this.getPathUnder()
    const candidate = join(root, filenamify(name, { replacement: '_' }))
    if (!existsSync(candidate)) {
      return candidate
    }
    // Folder collision: append a readable " (n)" suffix so the folder — and
    // the display name synced from it — stays human-differentiable instead
    // of producing a bare "Name1" that is indistinguishable from "Name".
    let i = 2
    let next = `${candidate} (${i})`
    while (existsSync(next)) {
      i++
      next = `${candidate} (${i})`
    }
    return next
  }

  registerRemoveHandler(path: string, handler: () => Promise<void> | void): () => void {
    if (!this.#removeHandlers[path]) {
      this.#removeHandlers[path] = []
    }
    const list = this.#removeHandlers[path]
    list.push(handler)
    return () => {
      const idx = list.indexOf(handler)
      if (idx >= 0) list.splice(idx, 1)
    }
  }

  @Singleton((v) => v)
  async loadInstance(
    path: string,
    onRename: ((old: string, newPath: string) => void) | undefined = this.#onRenamedInstancePath,
    onAccessDenied?: () => void,
  ): Promise<boolean> {
    requireString(path)

    // Fix the wrong path if user set the name start/end with space
    path = path.trim()

    if (!isAbsolute(path)) {
      path = this.getPathUnder(path)
    }

    let instance: ReturnType<typeof createInstance>

    try {
      if (!(await stat(path)).isDirectory()) return false
      this.log(`Start load instance under ${path}`)
      const metadata = await readJson(join(path, 'instance.json'))
      const option = metadata?.instanceType === 'serverInstance'
        ? ServerInstanceSchema.parse(metadata)
        : InstanceSchema.parse(metadata)
      delete option.path
      if (option.instanceType === 'serverInstance') {
        const server = createServerInstance(option, () => path, this.versionMetadataService.getLatestRelease, false)
        instance = { ...InstanceSchema.parse(server), path: server.path }
      } else {
        instance = createInstance(option, () => path, this.versionMetadataService.getLatestRelease, false)
      }
    } catch (e) {
      if (isSystemError(e) && (e.code === 'EACCES' || e.code === 'EPERM')) onAccessDenied?.()
      this.warn(`Cannot load instance json ${path}`)
      this.warn(e)
      return false
    }

    instance.path = path

    const name = instance.name
    const expectPath = join(instance.instanceType === 'serverInstance' ? this.getServerPathUnder() : this.getPathUnder(), filenamify(name, { replacement: '_' }))

    try {
      if (this.isUnderManaged(path) && expectPath !== path && !existsSync(expectPath)) {
        this.log(`Migrate instance ${path} -> ${expectPath}`)
        await rename(path, expectPath)
        // const failed = await Promise.race([
        //   await setTimeout(5_500).then(() => true),
        // ])
        // if (!failed) {
        onRename?.(path, expectPath)
        instance.path = expectPath
        // }
      }
    } catch (e) {
      this.warn(`Fail to rename instance ${path} -> ${expectPath}`)
      this.warn(e)
    }

    // Icons stored inside the instance folder are persisted as a relative path
    // for portability. Resolve them against the instance's current absolute
    // path so the renderer can display them.
    instance.icon = resolveInstanceIcon(instance.icon, instance.path)

    // Self-heal an icon poisoned by a rename on a build that did not re-anchor
    // the media URL: the persisted value can be an absolute media URL pointing
    // at the pre-rename folder. When that file is gone but the same file name
    // exists inside the current folder, re-anchor to it.
    const staleMediaPath = getMediaIconPath(instance.icon)
    if (staleMediaPath && !existsSync(staleMediaPath)) {
      const candidate = join(instance.path, basename(staleMediaPath))
      if (existsSync(candidate)) {
        instance.icon = toMediaIconUrl(candidate)
      }
    }

    this.state.instanceAdd(instance)

    this.log(`Loaded instance ${instance.path}`)

    return true
  }

  async createInstance(payload: CreateInstanceOptions): Promise<string> {
    requireObject(payload)

    if (!payload.name) {
      throw new TypeError('payload.name should not be empty!')
    }

    let folderCollided = false
    const candidatePath = (name: string) => {
      const candidate = this.getCandidatePath(name, payload.instanceType)
      folderCollided = basename(candidate) !== filenamify(name, { replacement: '_' })
      return candidate
    }
    let instance: ReturnType<typeof createInstance>
    if (payload.instanceType === 'serverInstance') {
      const server = createServerInstance(payload, candidatePath, this.versionMetadataService.getLatestRelease)
      instance = { ...InstanceSchema.parse(server), path: server.path }
    } else {
      instance = createInstance(payload, candidatePath, this.versionMetadataService.getLatestRelease)
    }
    if (folderCollided) {
      // The generated folder collided and gained a " (n)" suffix; keep the
      // display name in sync so instances created over an existing name stay
      // human-differentiable instead of sharing an identical title.
      instance.name = basename(instance.path)
    }

    if (instance.instanceType === 'serverInstance' && dirname(resolve(instance.path)) !== resolve(this.getServerPathUnder())) {
      throw new TypeError('Server instances must be created directly under server_instances')
    }

    if (!isPathDiskRootPath(instance.path)) {
      await ensureDir(instance.path).catch(() => undefined)
    }

    const isBedrock = instance.edition === 'bedrock'
    if (!isBedrock && instance.instanceType !== 'serverInstance') {
      const forceFolder = true
      if (forceFolder || payload.resourcepacks) {
        await ensureDir(join(instance.path, 'resourcepacks')).catch(() => undefined)
      }
      if (forceFolder || payload.shaderpacks) {
        await ensureDir(join(instance.path, 'shaderpacks')).catch(() => undefined)
      }
    }

    // Store the icon inside the instance folder so it is portable and shared
    // with the instance.
    instance.icon = await this.#resolveIncomingInstanceIcon(instance.path, instance.icon).catch((e) => {
      this.error(e)
      return ''
    })
    if (instance.serverConfig?.serverIcon) {
      instance.serverConfig = {
        ...instance.serverConfig,
        serverIcon: await this.#resolveIncomingInstanceIcon(instance.path, instance.serverConfig.serverIcon).catch((e) => {
          this.error(e)
          return instance.serverConfig?.serverIcon ?? ''
        }),
      }
    }

    const metadata = {
      ...instance,
      icon: serializeInstanceIcon(instance.icon, instance.path),
    }
    if (metadata.serverConfig) {
      metadata.serverConfig = {
        ...metadata.serverConfig,
        serverIcon: metadata.serverConfig.serverIcon
          ? serializeInstanceIcon(metadata.serverConfig.serverIcon, instance.path)
          : undefined,
      }
    }
    await writeJson(join(instance.path, 'instance.json'), instance.instanceType === 'serverInstance' ? ServerInstanceSchema.parse(metadata) : metadata)
    this.state.instanceAdd(instance)

    this.log('Created instance with option')
    this.log(JSON.stringify(instance, null, 4))

    return instance.path
  }

  /**
   * Ensure an incoming icon value is stored inside the instance folder when it
    * is a local or remote image, returning the in-memory (absolute) media URL
    * to display it. Every non-empty icon is owned by the instance afterwards.
   */
  async #resolveIncomingInstanceIcon(instancePath: string, icon: string | undefined): Promise<string> {
    if (!icon) return ''
    const mediaPath = getMediaIconPath(icon)
    if (mediaPath) {
      // Already inside the instance folder: keep the absolute media URL.
      const rel = relative(instancePath, mediaPath)
      if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
        return icon
      }
      // A local file outside the folder: copy it in.
      if (existsSync(mediaPath)) {
        return this.#storeInstanceIcon(instancePath, mediaPath)
      }
      return icon
    }
    if (icon.startsWith('http://launcher/image/')) {
      const imageName = basename(new URL(icon).pathname)
      if (!/^[a-f0-9]{40}$/i.test(imageName)) {
        throw new Error('Invalid shared image URL')
      }
      const source = this.getAppDataPath('resource-images', imageName)
      if (!existsSync(source)) {
        throw new Error('Shared image does not exist')
      }
      return this.#storeInstanceIcon(instancePath, source)
    }
    if (icon.startsWith('http://') || icon.startsWith('https://') || icon.startsWith('data:image/')) {
      const response = await this.app.fetch(icon)
      if (!response.ok) {
        throw new Error(`Fail to fetch instance icon: ${response.status}`)
      }
      const contentLength = Number(response.headers.get('content-length') || 0)
      if (contentLength > 8 * 1024 * 1024) {
        throw new Error('Instance icon exceeds maximum size of 8 MB')
      }
      const data = Buffer.from(await response.arrayBuffer())
      if (data.byteLength > 8 * 1024 * 1024) {
        throw new Error('Instance icon exceeds maximum size of 8 MB')
      }
      return this.#storeInstanceIconData(instancePath, data, response.headers.get('content-type') || '')
    }
    // No scheme: a relative reference resolved against the instance folder.
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(icon)) {
      return resolveInstanceIcon(icon, instancePath)
    }
    throw new Error('Unsupported instance icon URL')
  }

  async #storeInstanceIconData(instancePath: string, data: Buffer, contentType: string): Promise<string> {
    const fileType = await fileTypeFromBuffer(data).catch(() => undefined)
    const isSvg = contentType.startsWith('image/svg+xml') || data.subarray(0, 512).toString().includes('<svg')
    if (!fileType?.mime.startsWith('image/') && !isSvg) {
      throw new Error('Instance icon is not an image')
    }
    const ext = isSvg ? 'svg' : (fileType?.ext || 'png')
    const iconPath = join(instancePath, `icon.${ext}`)
    await ensureDir(instancePath)
    await writeFile(iconPath, data)
    return toMediaIconUrl(iconPath)
  }

  /**
   * Copy the image at `source` into the instance folder as `icon.<ext>` and
   * return the in-memory media URL used to display it.
   */
  async #storeInstanceIcon(instancePath: string, source: string): Promise<string> {
    let ext = extname(source).replace(/^\./, '').toLowerCase()
    if (ext !== 'svg') {
      const fileType = await fileTypeFromFile(source).catch(() => undefined)
      if (fileType?.ext) {
        ext = fileType.ext
      }
    }
    if (!ext) ext = 'png'
    const iconPath = join(instancePath, `icon.${ext}`)
    if (resolve(source) !== resolve(iconPath)) {
      // Fail before touching the existing icon when the source is gone: a
      // copy that cannot run must not delete the icon it replaces (e.g. a
      // stale pre-rename media URL whose folder has already moved).
      if (!existsSync(source)) {
        throw new Error(`Instance icon source does not exist: ${source}`)
      }
      await ensureDir(instancePath)
      await rm(iconPath, { force: true }).catch(() => undefined)
      await linkOrCopyFile(source, iconPath)
    }
    return toMediaIconUrl(iconPath)
  }

  async duplicateInstance(path: string) {
    requireString(path)

    if (!this.state.all[path]) {
      return ''
    }

    const instance = this.state.all[path]
    const newPath = this.getCandidatePath(instance.name || basename(path), instance.instanceType)
    const newName = basename(newPath)

    await this.createInstance({
      ...JSON.parse(JSON.stringify(instance)),
      path: newPath,
      name: newName,
    })

    const task = this.tasks.create<DuplicateInstanceTask>({
      type: 'duplicateInstance',
      key: `duplicate-instance-${path}`,
      from: path,
      to: newPath,
    })

    try {
      await duplicateInstance({
        instancePath: path,
        newPath,
        logger: this,
        signal: task.controller.signal,
        tracker: getTracker<DuplicateInstanceTrackerEvents>(task),
      })
      task.complete()
    } catch (error) {
      task.fail(error)
      throw error
    }

    return newPath
  }

  /**
   * Move all the saves of an instance to the shared saves folder before the
   * instance is deleted, so the user can re-enable them on another instance
   * instead of losing them. If the instance `saves` folder is a symlink to the
   * shared folder, nothing needs to be moved.
   */
  private async moveSavesToShared(path: string) {
    const instanceSaves = join(path, 'saves')
    if (!existsSync(instanceSaves)) {
      return
    }
    // If linked to shared, saves already live in the shared folder.
    if (await readlink(instanceSaves).catch(() => '')) {
      return
    }
    const sharedSaves = this.getPath('saves')
    try {
      await ensureDir(sharedSaves)
      const saves = await readdir(instanceSaves)
      for (const saveName of saves) {
        if (saveName.startsWith('.')) continue
        const savePath = join(instanceSaves, saveName)
        // Skip individually linked saves
        if (await readlink(savePath).catch(() => '')) continue
        let dest = join(sharedSaves, saveName)
        if (existsSync(dest)) {
          dest = join(sharedSaves, `${saveName}-${Date.now()}`)
        }
        await rename(savePath, dest).catch((e) => this.warn(`Fail to move save ${savePath} to shared: ${e}`))
      }
    } catch (e) {
      this.warn(`Fail to move instance saves to shared for ${path}: ${e}`)
    }
  }

  /**
   * Delete the managed instance from the disk
   * @param path The instance path
   * @param savesAction What to do with the instance's local saves:
   * `'moveToShared'` rescues the worlds into the shared saves pool before
   * the deletion, `'delete'` lets them travel with the instance (through
   * the system trash when enabled, permanently deleted otherwise).
   */
  /**
   * Refuse to delete an instance whose game or server process is still alive:
   * unlinking the directory underneath a running JVM corrupts worlds (Linux)
   * or races the saves rescue. Lives here so every caller is covered, the
   * agent port included. LaunchService is imported lazily: it resolves
   * InstanceService the same way back, and the lazy import keeps the two
   * module graphs from circling each other at load time.
   */
  async #assertNotRunning(path: string) {
    const registry = this.app.registry
    const { LaunchService } = await import('~/launch/LaunchService')
    const launch = await registry.get(LaunchService)
    const processes = await launch.getGameProcesses()
    if (processes.some((tracked) => tracked.options.gameDirectory === path)) {
      throw new Error('This instance is still running. Stop it before deleting.')
    }
  }

  async deleteInstance(path: string, deleteData = true, savesAction: 'moveToShared' | 'delete' = 'moveToShared') {
    await this.initialize()
    requireString(path)
    await this.#assertNotRunning(path)

    const instance = this.state.instances.find(i => i.path === path)
    const isBedrock = instance?.edition === 'bedrock'

    const isManaged = this.isUnderManaged(path)
    const lock = this.mutex.of(LockKey.instanceRemove(path))
    const instanceLock = this.mutex.of(LockKey.instance(path))
    // Only a missing root counts as already removed. A nested ENOENT or
    // an inaccessible directory must not silently drop the instance.
    const rootMissing = async () => {
      try {
        await lstat(path)
        return false
      } catch (e) {
        if (isSystemError(e) && e.code === ENOENT_ERROR) return true
        throw e
      }
    }
    if (isManaged && !await rootMissing()) {
      await lock.runExclusive(async () => {
        // Reject any install requests currently waiting for the instance
        // lock so they don't start work that we are about to wipe out.
        // NOTE: `cancel()` only rejects pending acquires; it does NOT
        // abort the active holder. The active holder is signalled via
        // the remove handlers below, and our own `runExclusive` call
        // (queued synchronously before any `await`) will resolve only
        // after that holder releases.
        instanceLock.cancel()

        // Snapshot handlers and start them BEFORE awaiting, so they get
        // a chance to flip an AbortSignal on the currently-running
        // install. We do not await them out of band here — we await
        // them inside `runExclusive` so a new caller cannot squeeze
        // into the lock between handlers finishing and rm starting.
        const oldHandlers = this.#removeHandlers[path] || []
        const handlerPromises = oldHandlers.map((fn) => {
          try {
            return Promise.resolve(fn())
          } catch (e) {
            return Promise.reject(e)
          }
        })

        await instanceLock.runExclusive(async () => {
          // Wait for in-flight cleanup (e.g. install unwinding after
          // abort) to complete. allSettled so a buggy handler can't
          // block deletion.
          await Promise.allSettled(handlerPromises)

          // A queued launch spawns only once it wins the instance lock: the
          // re-check makes a process started while the queue waited abort
          // the deletion instead of racing it.
          await this.#assertNotRunning(path)

          if (isBedrock && process.platform === 'win32') {
            try {
              const { execFile } = require('child_process')
              await new Promise<void>((resolve, reject) => {
                execFile('powershell', ['-Command', 'Get-AppxPackage Microsoft.MinecraftUWP | Remove-AppxPackage'], { windowsHide: true }, (err: any) => {
                  if (err) reject(err)
                  else resolve()
                })
              })
              this.log(`Successfully uninstalled Bedrock UWP package for instance ${path}`)
            } catch (e) {
              this.warn(`Failed to uninstall Bedrock UWP package: ${e}`)
            }
          }

          if (deleteData) {
            // Rescue the worlds into the shared saves pool first when asked:
            // the rescue applies whether the folder then goes through the
            // system trash or is deleted permanently.
            if (savesAction === 'moveToShared' && instance?.instanceType !== 'serverInstance') {
              await this.moveSavesToShared(path)
            }
            try {
              await this.app.deletePathToTrashOrRemove(path, async () => {
                await rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
              })
            } catch (e) {
              if (!isSystemError(e) || e.code !== ENOENT_ERROR || !await rootMissing()) {
                if (e instanceof Error && e.name === 'Error') {
                  e.name = 'InstanceDeleteError'
                }
                throw e
              }
            }
          } else {
            // Rename to hidden
            const name = basename(path)
            const newPath = join(dirname(path), '.' + name)
            try {
              await rename(path, newPath)
            } catch (e) {
              if (!isSystemError(e) || e.code !== ENOENT_ERROR || !await rootMissing()) throw e
            }
          }

          this.#removeHandlers[path] = []
        })
      })
    }

    if (this.#isOwnedByLinkedDirectory(path)) {
      const normalized = resolve(path)
      for (const set of this.#linkedDirInstances.values()) {
        set.delete(normalized)
      }
      this.#excludedPaths.add(this.#toComparePath(normalized))
    }

    this.state.instanceRemove(path)
  }

  /**
   * Edit the instance. If the `path` is not present, it will edit the current selected instance.
   * Otherwise, it will edit the instance on the provided path
   */
  async editInstance(options: EditInstanceOptions & { instancePath: string }) {
    await this.initialize()

    requireObject(options)

    let instancePath = options.instancePath

    if (!instancePath) {
      return
    }
    let state =
      this.state.all[instancePath] || this.state.instances.find((i) => i.path === instancePath)

    if (!state) {
      // Try to force load the instance
      await this.loadInstance(instancePath).catch(() => false)
      state =
        this.state.all[instancePath] || this.state.instances.find((i) => i.path === instancePath)

      if (!state) {
        this.error(
          new AnyError(
            'InstanceNotFoundError',
            `Fail to find ${instancePath}. Existed: ${Object.keys(this.state.all).join(', ')}.`,
          ),
        )
        return
      }
    }

    // Set when the rename block moved the folder, so the edit broadcast can
    // carry the re-anchored icon even if no other field changed.
    let renamedFrom: string | undefined
    let serverIconReanchored = false
    if (options.name) {
      if (this.isUnderManaged(instancePath)) {
        const newPath = join(dirname(instancePath), filenamify(options.name, { replacement: '_' }))
        if (newPath !== instancePath) {
          if (this.state.instances.some((i) => i.path === newPath)) {
            // Drop the key entirely: leaving `name: undefined` in place would
            // still let the schema default (`''`) flow into the edit and
            // wipe the current name out.
            delete options.name
            this.error(new AnyError('InstanceNameDuplicatedError'))
          } else if (!existsSync(newPath)) {
            // Rename the folder right away so the UI and the disk stay in
            // sync. Previously this migration only happened on the next
            // launcher start (see `loadInstance`), which left the folder
            // name stale until then.
            try {
              this.log(`Migrate instance ${instancePath} -> ${newPath}`)
              await rename(instancePath, newPath)
              this.state.instanceMove({ from: instancePath, to: newPath })
              // The in-memory icon is an absolute media URL resolved against
              // the folder at load time. Re-anchor it to the moved folder --
              // otherwise the renderer keeps requesting the pre-rename path,
              // and the metadata write serializes the stale URL back into
              // `instance.json` verbatim (it points outside the new folder,
              // so `serializeInstanceIcon` keeps it as-is).
              const moved = this.state.all[newPath]
              if (moved?.icon) {
                moved.icon = resolveInstanceIcon(serializeInstanceIcon(moved.icon, instancePath), newPath)
              }
              // `serverIcon` is stored relative on disk, but `createInstance`
              // leaves the absolute media URL in memory until the next edit or
              // restart. Re-anchor it only when it points inside the moved
              // folder; relative and external values are rename-safe and keep
              // their format.
              if (moved?.serverConfig) {
                const rawServerIcon = moved.serverConfig.serverIcon
                const serverIconPath = rawServerIcon ? getMediaIconPath(rawServerIcon) : undefined
                if (serverIconPath && serverIconPath.startsWith(instancePath + sep)) {
                  moved.serverConfig = {
                    ...moved.serverConfig,
                    serverIcon: toMediaIconUrl(join(newPath, relative(instancePath, serverIconPath))),
                  }
                  serverIconReanchored = true
                }
              }
              renamedFrom = instancePath
              this.#onRenamedInstancePath?.(instancePath, newPath)
              if (this.selectedInstance === instancePath) {
                this.selectedInstance = newPath
              }
              this.#metadataWriter?.schedule()
              instancePath = newPath
            } catch (e) {
              this.warn(`Fail to rename instance ${instancePath} -> ${newPath}`)
              this.warn(e)
            }
          }
        }
      }
    }

    // A rename can race an open edit form: the submitted payload may still
    // carry the pre-rename icon URL (the move broadcast updates the store,
    // but an already-built payload keeps the stale value). It references the
    // same file inside the moved folder, so re-anchor it before the diff --
    // otherwise the stale URL looks like a changed icon, the store callback
    // deletes the moved file first, and the copy from the vanished old path
    // fails and wipes the icon entirely.
    if (renamedFrom) {
      const from = renamedFrom
      const reanchoredIcon = (icon: string | undefined) => {
        if (!icon) return icon
        const mediaPath = getMediaIconPath(icon)
        if (!mediaPath?.startsWith(from + sep)) return icon
        return resolveInstanceIcon(serializeInstanceIcon(icon, from), instancePath)
      }
      if (options.icon !== undefined) {
        options.icon = reanchoredIcon(options.icon)
      }
      if (options.serverConfig?.serverIcon !== undefined) {
        options.serverConfig = {
          ...options.serverConfig,
          serverIcon: reanchoredIcon(options.serverConfig.serverIcon),
        }
      }
    }

    const result = await computeInstanceEditChanges(state, options, async (path: string) =>
      this.#storeInstanceIcon(instancePath, path).catch((e) => {
        this.error(e)
        // Keep the current icon instead of wiping it when storing fails.
        return state.icon ?? ''
      }),
    )
    if (result.icon) {
      result.icon = await this.#resolveIncomingInstanceIcon(instancePath, result.icon)
    }
    if (result.serverConfig && result.serverConfig.serverIcon !== undefined) {
      result.serverConfig = {
        ...result.serverConfig,
        serverIcon: result.serverConfig.serverIcon
          ? serializeInstanceIcon(
              await this.#resolveIncomingInstanceIcon(instancePath, result.serverConfig.serverIcon),
              instancePath,
            )
          : undefined,
      }
    }

    if (Object.keys(result).length > 0 || renamedFrom) {
      this.log(
        `Modify instance ${instancePath} (${options.name}) ${JSON.stringify(result, null, 4)}.`,
      )
      // A reset-to-global field is represented as `undefined` in `result`.
      // The mutation payload is broadcast to renderer processes over Electron
      // IPC, whose structured clone serialization silently drops `undefined`
      // properties — so the renderer would never learn the override was
      // removed and its in-memory state would stay stale. Send `null` instead;
      // `applyInstanceChanges` maps it back to `undefined` when applying.
      const payload: Record<string, any> = { path: instancePath }
      for (const key of Object.keys(result)) {
        const value = (result as any)[key]
        payload[key] = value === undefined ? null : value
      }
      if (renamedFrom) {
        const movedInst = this.state.all[instancePath]
        if (movedInst?.icon) {
          // Broadcast the re-anchored icon so renderers drop the pre-rename URL.
          payload.icon = movedInst.icon
        }
        if (serverIconReanchored && movedInst?.serverConfig) {
          // Same for the in-game server-list icon reference.
          payload.serverConfig = { ...movedInst.serverConfig }
        }
      }
      this.state.instanceEdit(payload as any)
    }
  }

  isUnderManaged(path: string) {
    const full = resolve(path)
    return [this.getPathUnder(), this.getServerPathUnder()].some(root => full.startsWith(resolve(root) + sep))
  }

  async acquireInstanceById(id: string): Promise<string> {
    id = filenamify(id)
    this.log(`Acquire instance by id ${id}`)
    const instancePath = this.getPathUnder(id)
    if (this.state.all[instancePath]) {
      this.log(`Acquire existed instance ${id} -> ${instancePath}`)
      return instancePath
    }
    const path = await this.createInstance({
      path: instancePath,
      name: id,
    })
    this.log(`Create new instance ${id} -> ${instancePath}`)
    return path
  }

  async validateInstancePath(path: string) {
    const err = await validateDirectory(this.app.platform, path, true)
    if (err && err !== 'exists') {
      return err
    }
    await this.initialize()
    if (this.state.all[path]) {
      return undefined
    }
    return (await this.loadInstance(path).catch(() => 'bad')) ? undefined : 'bad'
  }

  #toComparePath(p: string): string {
    const normalized = resolve(p)
    return process.platform === 'win32' || process.platform === 'darwin'
      ? normalized.toLowerCase()
      : normalized
  }

  #isSameOrNestedPath(a: string, b: string): boolean {
    return a === b || a.startsWith(b + sep) || b.startsWith(a + sep)
  }

  #formatModloader(runtime: { forge?: string; neoForged?: string; fabricLoader?: string; quiltLoader?: string }): string | undefined {
    if (runtime.neoForged) return `NeoForge ${runtime.neoForged}`
    if (runtime.forge) return `Forge ${runtime.forge}`
    if (runtime.fabricLoader) return `Fabric ${runtime.fabricLoader}`
    if (runtime.quiltLoader) return `Quilt ${runtime.quiltLoader}`
    return undefined
  }

  #resolveSourceInfo(targetPath: string): { isPrimary: boolean; sourceName: string; sourcePath: string } {
    const cmp = this.#toComparePath(targetPath)
    const managedRoot = this.#toComparePath(this.getPath())
    if (cmp === managedRoot || cmp.startsWith(managedRoot + sep)) {
      return {
        isPrimary: true,
        sourceName: basename(this.getPath()) || this.getPath(),
        sourcePath: this.getPath(),
      }
    }
    const dir = this.state.linkedDirectories.find((d) => {
      const base = this.#toComparePath(d.path)
      return cmp === base || cmp.startsWith(base + sep)
    })
    if (dir) {
      return {
        isPrimary: false,
        sourceName: dir.name,
        sourcePath: dir.path,
      }
    }
    return {
      isPrimary: false,
      sourceName: basename(dirname(targetPath)),
      sourcePath: dirname(targetPath),
    }
  }

  async #resolveDiscoveredMeta(item: DiscoveredInstance): Promise<{ name: string; minecraft: string; modloader?: string }> {
    if (item.hasInstanceJson) {
      try {
        const parsed = await readJson(join(item.path, 'instance.json')).then(InstanceSchema.parse)
        const name = parsed.name?.trim() || item.name
        const runtime = parsed.runtime || item.runtime
        return {
          name,
          minecraft: runtime.minecraft || '',
          modloader: this.#formatModloader(runtime),
        }
      } catch {
      }
    }
    return {
      name: item.name,
      minecraft: item.runtime.minecraft || '',
      modloader: this.#formatModloader(item.runtime),
    }
  }

  #isOwnedByLinkedDirectory(path: string, excludeDirId?: string): boolean {
    const normalized = resolve(path)
    for (const [id, paths] of this.#linkedDirInstances.entries()) {
      if (id === excludeDirId) continue
      if (paths.has(normalized)) return true
    }
    return false
  }

  async #mountDiscoveredInstance(item: DiscoveredInstance): Promise<boolean> {
    const targetPath = resolve(item.path)
    if (this.state.all[targetPath]) {
      return true
    }
    if (item.hasInstanceJson) {
      return this.loadInstance(targetPath)
    }
    const instance = createInstance(
      {
        name: item.name,
        runtime: item.runtime,
      },
      () => targetPath,
      this.versionMetadataService.getLatestRelease,
      false,
    )
    instance.path = targetPath
    instance.icon = resolveInstanceIcon(instance.icon, targetPath)
    this.state.instanceAdd(instance)
    return true
  }

  async #syncLinkedDirectory(dir: LinkedDirectory): Promise<{ discoveredCount: number; conflicts: LinkedDirectoryConflict[] }> {
    const previous = this.#linkedDirInstances.get(dir.id) ?? new Set<string>()
    for (const [key, entry] of this.#pendingDiscovered.entries()) {
      if (entry.dirId === dir.id) {
        this.#pendingDiscovered.delete(key)
      }
    }
    if (!dir.enabled) {
      this.#linkedDirInstances.delete(dir.id)
      for (const p of previous) {
        if (!this.isUnderManaged(p) && !this.#isOwnedByLinkedDirectory(p, dir.id)) {
          this.state.instanceRemove(p)
        }
      }
      return { discoveredCount: 0, conflicts: [] }
    }

    const discovered = await scanLinkedDirectoryPath(dir.path)
    const next = new Set<string>()
    const conflicts: LinkedDirectoryConflict[] = []

    const existingByName = new Map<string, typeof this.state.instances[number]>()
    for (const inst of this.state.instances) {
      const key = (inst.name || basename(inst.path)).trim().toLowerCase()
      if (key && !existingByName.has(key)) {
        existingByName.set(key, inst)
      }
    }

    for (const item of discovered) {
      const normalized = resolve(item.path)
      const cmp = this.#toComparePath(normalized)
      if (this.isUnderManaged(normalized) || this.#excludedPaths.has(cmp)) continue
      const alreadyTrackedElsewhere = Boolean(this.state.all[normalized]) && !previous.has(normalized)
      if (alreadyTrackedElsewhere) continue

      if (previous.has(normalized) && this.state.all[normalized]) {
        next.add(normalized)
        continue
      }

      const meta = await this.#resolveDiscoveredMeta(item)
      const nameKey = meta.name.trim().toLowerCase()
      const duplicate = nameKey ? existingByName.get(nameKey) : undefined
      if (duplicate && this.#toComparePath(duplicate.path) !== cmp) {
        this.#pendingDiscovered.set(cmp, { dirId: dir.id, item })
        const existingSource = this.#resolveSourceInfo(duplicate.path)
        const existingCandidate: LinkedDirectoryConflictCandidate = {
          path: duplicate.path,
          name: duplicate.name || basename(duplicate.path),
          sourceName: existingSource.sourceName,
          sourcePath: existingSource.sourcePath,
          isPrimary: existingSource.isPrimary,
          minecraft: duplicate.runtime.minecraft || '',
          modloader: this.#formatModloader(duplicate.runtime),
        }
        const incomingCandidate: LinkedDirectoryConflictCandidate = {
          path: normalized,
          name: meta.name,
          sourceName: dir.name,
          sourcePath: dir.path,
          isPrimary: false,
          minecraft: meta.minecraft,
          modloader: meta.modloader,
        }
        conflicts.push({
          name: meta.name,
          candidates: [existingCandidate, incomingCandidate],
        })
        continue
      }

      const ok = await this.#mountDiscoveredInstance(item).catch(() => false)
      if (ok) {
        next.add(normalized)
        if (nameKey && this.state.all[normalized] && !existingByName.has(nameKey)) {
          existingByName.set(nameKey, this.state.all[normalized])
        }
      }
    }

    for (const oldPath of previous) {
      if (!next.has(oldPath) && !this.isUnderManaged(oldPath) && !this.#isOwnedByLinkedDirectory(oldPath, dir.id)) {
        this.state.instanceRemove(oldPath)
      }
    }

    this.#linkedDirInstances.set(dir.id, next)
    return { discoveredCount: next.size, conflicts }
  }

  async addLinkedDirectory(options: { path: string; name?: string }): Promise<{
    directory: LinkedDirectory
    discoveredCount: number
    conflicts: LinkedDirectoryConflict[]
  }> {
    await this.#requireWritableRegistry()
    requireObject(options)
    requireString(options.path)

    const normalizedPath = resolve(options.path.trim())
    const cmpPath = this.#toComparePath(normalizedPath)
    const cmpManaged = this.#toComparePath(this.getPathUnder())
    const cmpRoot = this.#toComparePath(this.getPath())

    if (!(await isDirectory(normalizedPath))) {
      throw new AnyError('LinkedDirectoryInvalidError', `Directory does not exist: ${normalizedPath}`)
    }
    if (this.#isSameOrNestedPath(cmpPath, cmpManaged) || this.#isSameOrNestedPath(cmpPath, cmpRoot)) {
      throw new AnyError('LinkedDirectoryManagedError', 'Cannot link the primary managed directory')
    }

    const existing = this.state.linkedDirectories.find(d => this.#toComparePath(d.path) === cmpPath)
    if (existing) {
      if (!existing.enabled) {
        this.state.linkedDirectoryUpdate({ id: existing.id, enabled: true })
      }
      const updated = this.state.linkedDirectories.find(d => d.id === existing.id) || existing
      const { discoveredCount, conflicts } = await this.#syncLinkedDirectory(updated)
      // An earlier add may have reached memory but failed on disk. Explicitly
      // retry that write even when this scan did not discover anything new.
      await this.#metadataWriter?.flush(true)
      return { directory: updated, discoveredCount, conflicts }
    }

    const overlapping = this.state.linkedDirectories.find(d => this.#isSameOrNestedPath(cmpPath, this.#toComparePath(d.path)))
    if (overlapping) {
      throw new AnyError('LinkedDirectoryOverlapError', `Directory overlaps with linked directory: ${overlapping.path}`)
    }

    const directory: LinkedDirectory = {
      id: randomUUID(),
      name: options.name?.trim() || basename(normalizedPath) || normalizedPath,
      path: normalizedPath,
      enabled: true,
    }
    this.state.linkedDirectoryAdd(directory)
    const { discoveredCount, conflicts } = await this.#syncLinkedDirectory(directory)
    await this.#metadataWriter?.flush()
    this.log(`Linked directory ${directory.path} (${discoveredCount} instances discovered, ${conflicts.length} conflicts)`)
    return { directory, discoveredCount, conflicts }
  }

  async removeLinkedDirectory(id: string): Promise<void> {
    await this.#requireWritableRegistry()
    requireString(id)
    const dir = this.state.linkedDirectories.find(d => d.id === id)
    if (!dir) {
      // A failed unlink may already have removed the entry from memory.
      await this.#metadataWriter?.flush(true)
      return
    }
    const dirCmp = this.#toComparePath(dir.path)
    for (const p of [...this.#excludedPaths]) {
      if (p === dirCmp || p.startsWith(dirCmp + sep)) {
        this.#excludedPaths.delete(p)
      }
    }
    await this.#syncLinkedDirectory({ ...dir, enabled: false })
    this.state.linkedDirectoryRemove(id)
    this.#metadataWriter?.schedule()
    await this.#metadataWriter?.flush()
    this.log(`Unlinked directory ${dir.path}`)
  }

  async toggleLinkedDirectory(id: string, enabled: boolean): Promise<{
    discoveredCount: number
    conflicts: LinkedDirectoryConflict[]
  }> {
    await this.#requireWritableRegistry()
    requireString(id)
    const dir = this.state.linkedDirectories.find(d => d.id === id)
    if (!dir) return { discoveredCount: 0, conflicts: [] }
    this.state.linkedDirectoryUpdate({ id, enabled })
    const updated = this.state.linkedDirectories.find(d => d.id === id) || { ...dir, enabled }
    const result = await this.#syncLinkedDirectory(updated)
    await this.#metadataWriter?.flush()
    return result
  }

  async renameLinkedDirectory(id: string, name: string): Promise<void> {
    await this.#requireWritableRegistry()
    requireString(id)
    const trimmed = name.trim()
    if (!trimmed) return
    this.state.linkedDirectoryUpdate({ id, name: trimmed })
    await this.#metadataWriter?.flush()
  }

  async scanLinkedDirectory(id: string): Promise<{
    discoveredCount: number
    conflicts: LinkedDirectoryConflict[]
  }> {
    await this.initialize()
    requireString(id)
    const dir = this.state.linkedDirectories.find(d => d.id === id)
    if (!dir) return { discoveredCount: 0, conflicts: [] }
    return this.#syncLinkedDirectory(dir)
  }

  async scanAllLinkedDirectories(): Promise<{
    discoveredCount: number
    conflicts: LinkedDirectoryConflict[]
  }> {
    await this.initialize()
    let discoveredCount = 0
    const conflicts: LinkedDirectoryConflict[] = []
    for (const d of this.state.linkedDirectories) {
      if (!d.enabled) continue
      try {
        const res = await this.#syncLinkedDirectory(d)
        discoveredCount += res.discoveredCount
        conflicts.push(...res.conflicts)
      } catch (e) {
        this.warn(`Failed to scan linked directory ${d.path}: ${e}`)
      }
    }
    return { discoveredCount, conflicts }
  }

  async resolveLinkedDirectoryConflicts(resolutions: Array<{ keepPaths: string[]; hidePaths: string[] }>): Promise<void> {
    await this.#requireWritableRegistry()
    for (const res of resolutions) {
      for (const rawHide of res.hidePaths) {
        const normalized = resolve(rawHide)
        const cmp = this.#toComparePath(normalized)
        this.#excludedPaths.add(cmp)
        this.#pendingDiscovered.delete(cmp)
        for (const set of this.#linkedDirInstances.values()) {
          set.delete(normalized)
        }
        if (this.state.all[normalized]) {
          this.state.instanceRemove(normalized)
        }
      }
      for (const rawKeep of res.keepPaths) {
        const normalized = resolve(rawKeep)
        const cmp = this.#toComparePath(normalized)
        this.#excludedPaths.delete(cmp)
        const pending = this.#pendingDiscovered.get(cmp)
        if (pending) {
          this.#pendingDiscovered.delete(cmp)
          const ok = await this.#mountDiscoveredInstance(pending.item).catch(() => false)
          if (ok) {
            let set = this.#linkedDirInstances.get(pending.dirId)
            if (!set) {
              set = new Set<string>()
              this.#linkedDirInstances.set(pending.dirId, set)
            }
            set.add(normalized)
          }
        } else if (!this.state.all[normalized]) {
          await this.loadInstance(normalized).catch(() => false)
        }
      }
    }
    this.#metadataWriter?.schedule()
    await this.#metadataWriter?.flush()
  }
}
