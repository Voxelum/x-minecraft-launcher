import { mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { AgentService } from '~/agent'
import { BaseService, kGameDataPath, LauncherAppPlugin } from '~/app'
import { kLogRoot } from '~/infra/log_consumer'
import { kCommandHost } from '~/commands/kCommandHost'
import { VersionInstallService, VersionMetadataService } from '~/install'
import { InstanceBlueprintsService, InstanceLogService, InstanceModsService, InstanceOptionsService, InstanceResourcePackService, InstanceSavesService, InstanceService, InstanceShaderPacksService } from '~/instance'
import { JavaService } from '~/java'
import { ThemeService } from '~/theme'
import { LocalSkinService, UserService } from '~/user'
import { formatModrinthAuthorization, getModrinthAccessToken } from '~/user/utils/loginModrinth'
import { InstanceInstallService } from '~/instanceIO'
import { LaunchService, VersionService } from '~/launch'
import { ModpackService } from '~/modpack'
import { DedicatedRentalService } from '~/dedicatedRental'
import { PeerService } from '~/peer'
import { RemoteServerService } from '~/remoteServer'
import { XmclAccountService } from '~/xmclAccount'
import { CurseforgeV1Client, FileModLoaderType } from '@xmcl/curseforge'
import { ModrinthV2Client } from '@xmcl/modrinth'
import { parseMarketRef } from '@xmcl/runtime-api'
import {
  curseforgeUnavailablePlan,
  planCurseforgeInstall,
  planModrinthInstall,
  readInstalledJarHashes,
  type CurseforgeFileRecord,
  type DependencyPlan,
} from './dependencies'
import { ignoredAgentControlHost, resolveAgentControlConfig } from './agentControlConfig'
import { createServiceLauncherPort } from './servicePort'
import { createAgentControlRuntime, kAgentControl } from './runtime'
import { ResourceDomain } from '@xmcl/resource'
import { kResourceManager } from '~/resource'
import { kSettings } from '~/settings'

/**
 * Starts the loopback MCP endpoint after the launcher engine is ready.
 * The socket is the only access check. Tool calls do not log in or return account tokens.
 */
export const pluginAgentControl: LauncherAppPlugin = (app) => {
  let close: (() => Promise<void>) | undefined
  app
    .waitEngineReady()
    .then(async () => {
      const logger = app.getLogger('AgentControl')
      const directory = join(app.appDataPath, 'agent-control')
      await mkdir(directory, { recursive: true, mode: 0o700 })
      logger.log('Agent control is waiting for the game data path and launcher services')
      const instances = await app.registry.getOrCreate(InstanceService)
      const users = await app.registry.getOrCreate(UserService)
      const localSkins = await app.registry.getOrCreate(LocalSkinService)
      const install = await app.registry.getOrCreate(InstanceInstallService)
      const modpack = await app.registry.getOrCreate(ModpackService)
      const versions = await app.registry.getOrCreate(VersionInstallService)
      const localVersions = await app.registry.getOrCreate(VersionService)
      const metadata = await app.registry.getOrCreate(VersionMetadataService)
      const processes = await app.registry.getOrCreate(LaunchService)
      const logs = await app.registry.getOrCreate(InstanceLogService)
      const commands = await app.registry.get(kCommandHost)
      const modrinth = await app.registry.get(ModrinthV2Client)
      const curseforge = await app.registry.get(CurseforgeV1Client)
      const mods = await app.registry.getOrCreate(InstanceModsService)
      const options = await app.registry.getOrCreate(InstanceOptionsService)
      const java = await app.registry.getOrCreate(JavaService)
      const resourcePacks = await app.registry.getOrCreate(InstanceResourcePackService)
      const shaderPacks = await app.registry.getOrCreate(InstanceShaderPacksService)
      const saves = await app.registry.getOrCreate(InstanceSavesService)
      const theme = await app.registry.getOrCreate(ThemeService)
      const base = await app.registry.getOrCreate(BaseService)
      const remoteServer = await app.registry.getOrCreate(RemoteServerService)
      const dedicatedRental = await app.registry.getOrCreate(DedicatedRentalService)
      const peerService = await app.registry.getOrCreate(PeerService)
      const xmclAccount = await app.registry.getOrCreate(XmclAccountService)
      const settings = await app.registry.get(kSettings)
      const getGameDataPath = await app.registry.get(kGameDataPath)
      const port = createServiceLauncherPort({
        instances,
        getGameDataPath: () => getGameDataPath(),
        java: {
          getJavaState: () => java.getJavaState(),
          resolveJava: (path, expectedMajorVersion) => java.resolveJava(path, expectedMajorVersion),
          refreshLocalJava: (force) => java.refreshLocalJava(force),
          getGlobalJava: () => settings.globalJava || undefined,
        },
        resourcePacks,
        shaderPacks,
        saves,
        remoteServer,
        dedicatedRental,
        multiplayer: {
          getPeerState: async () => (await peerService.getPeerState()) as unknown as Record<string, unknown>,
          refreshNatType: () => (peerService as unknown as { refreshNat?: () => Promise<void> }).refreshNat?.() ?? Promise.resolve(),
          getNetworkSettings: () => ({
            httpProxy: settings.httpProxy,
            httpProxyEnabled: settings.httpProxyEnabled,
            multiplayerTransport: (settings as unknown as { multiplayerTransport?: string }).multiplayerTransport,
            apiSets: settings.apiSets,
          }),
          getTogetherOverview: () => xmclAccount.getTogetherOverview().catch(() => undefined),
          getLogsDir: () => app.registry.get(kLogRoot),
        },
        system: {
          getSystemInfo: () => base.getSystemInfo(),
        },
        options: {
          getGameOptions: (instancePath) => options.getGameOptions(instancePath),
          editGameSetting: (opts) => options.editGameSetting(opts),
          getShaderOptions: (instancePath) => options.getShaderOptions(instancePath),
          editShaderOptions: (opts) => options.editShaderOptions(opts),
          getIrisShaderOptions: (instancePath) => options.getIrisShaderOptions(instancePath),
          editIrisShaderOptions: (opts) => options.editIrisShaderOptions(opts),
          getOculusShaderOptions: (instancePath) => options.getOculusShaderOptions(instancePath),
          editOculusShaderOptions: (opts) => options.editOculusShaderOptions(opts),
          getEULA: (instancePath) => options.getEULA(instancePath),
        },
        theme: {
          getCustomCss: () => theme.getCustomCss(),
          setCustomCss: (css) => theme.setCustomCss(css),
          getCurrentTheme: async () => (await theme.getCurrentTheme()) as { settings?: Record<string, unknown>; [key: string]: unknown } | undefined,
          setCurrentTheme: (data) => theme.setCurrentTheme(data as unknown as Parameters<ThemeService['setCurrentTheme']>[0]),
        },
        users: {
          getUserState: () => users.getUserState(),
          uploadSkin: (opts) => users.uploadSkin(opts),
        },
        localSkins: {
          getState: () => localSkins.getState(),
          resolveSkin: (authority, username) => localSkins.resolveSkin(authority, username),
          addSkin: (opts) => localSkins.addSkin(opts),
          updateSkin: (id, opts) => localSkins.updateSkin(id, opts),
          removeSkin: (id) => localSkins.removeSkin(id),
          setEquippedSkin: (account, id) => localSkins.setEquippedSkin(account, id),
        },
        catalog: {
          searchProjects: (options, signal) => modrinth.searchProjects(options, signal),
          getProjectVersions: (project, query, signal) => modrinth.getProjectVersions(project, query ?? {}, signal),
          getProject: (id, signal) => modrinth.getProject(id, signal),
          getProjects: (ids, signal) => modrinth.getProjects(ids, signal),
          getProjectVersion: (id, signal) => modrinth.getProjectVersion(id, signal),
          getProjectVersionsById: (ids, signal) => modrinth.getProjectVersionsById(ids, signal),
          getProjectVersionByHash: (hash, options, signal) => modrinth.getProjectVersionByHash(hash, options, signal),
          getProjectVersionsByHash: (hashes, algorithm, signal) => modrinth.getProjectVersionsByHash(hashes, algorithm, signal),
          getLatestProjectVersion: (hash, options, signal) => modrinth.getLatestProjectVersion(hash, options, signal),
          getLatestVersionsFromHashes: (hashes, options, signal) => modrinth.getLatestVersionsFromHashes(hashes, options, signal),
          getLoaderTags: (signal) => modrinth.getLoaderTags(signal),
          getGameVersionTags: (signal) => modrinth.getGameVersionTags(signal),
          getLicenseTags: (signal) => modrinth.getLicenseTags(signal),
          getCategoryTags: (signal) => modrinth.getCategoryTags(signal),
          getUser: (id, signal) => modrinth.getUser(id, signal),
          getUserProjects: (id, signal) => modrinth.getUserProjects(id, signal),
          getUserFollowedProjects: (id, signal) => modrinth.getUserFollowedProjects(id, signal),
          getCollections: (id, signal) => modrinth.getCollections(id, signal),
          getProjectTeamMembers: (projectId, signal) => modrinth.getProjectTeamMembers(projectId, signal),
        },
        curseforge: {
          searchMods: (options, signal) => curseforge.searchMods(options, signal),
          getModFiles: (options, signal) => curseforge.getModFiles(options, signal),
          getCategories: (signal) => curseforge.getCategories(signal),
          getMod: (id, signal) => curseforge.getMod(id, signal),
          getMods: (ids, signal) => curseforge.getMods(ids, signal),
          getModFile: (modId, fileId, signal) => curseforge.getModFile(modId, fileId, signal),
          getFiles: (fileIds, signal) => curseforge.getFiles(fileIds, signal),
          getModDescription: (modId, signal) => curseforge.getModDescription(modId, signal),
          getModFileChangelog: (modId, fileId, signal) => curseforge.getModFileChangelog(modId, fileId, signal),
          getFingerprintsMatchesByGameId: (gameId, fingerprints, signal) => curseforge.getFingerprintsMatchesByGameId(gameId, fingerprints, signal),
          getFingerprintsFuzzyMatchesByGameId: (gameId, fingerprints, signal) => curseforge.getFingerprintsFuzzyMatchesByGameId(gameId, fingerprints, signal),
          hasApiKey: () => Boolean(process.env.CURSEFORGE_API_KEY),
        },
        install,
        modpack,
        versions: {
          installInstance: (request) => versions.installInstance(request as Parameters<VersionInstallService['installInstance']>[0]),
          install: (request) => versions.install(request as unknown as Parameters<VersionInstallService['install']>[0]) as unknown as Promise<string>,
          installJava: (request) => versions.install(request),
          diagnose: (options) => versions.diagnose({ version: options.version, side: options.side ?? 'client' }),
        },
        versionMetadata: metadata,
        localVersions,
        loaders: {
          async fabric() {
            const result = await metadata.getFabricVersions()
            return result.loaderVersions.map((version) => ({ version: version.version, stable: version.stable }))
          },
          async quilt() {
            const result = await metadata.getQuiltVersions()
            return result.loaderVersions.map((version) => ({ version: version.version, stable: version.stable }))
          },
          async forge(minecraft) {
            const result = await metadata.getForgeVersions(minecraft)
            return result.map((version) => ({ version: version.version, type: version.type, date: version.date }))
          },
          async neoForged(minecraft) {
            return metadata.getNeoForgedVersions(minecraft)
          },
        },
        processes,
        logs,
        commands,
        httpFetch: {
          getCurseforgeApiKey: () => process.env.CURSEFORGE_API_KEY,
          getModrinthAuthorization: async () => {
            const token = await getModrinthAccessToken(app)
            return token ? formatModrinthAuthorization(token) : undefined
          },
        },
        mods: {
          installToServer(instancePath, files) {
            return mods.installToServerInstance({ path: instancePath, files })
          },
          enable(opts) {
            return mods.enable(opts)
          },
          disable(opts) {
            return mods.disable(opts)
          },
          watch(instancePath) {
            return mods.watch(instancePath)
          },
          refreshMetadata(instancePath) {
            return mods.refreshMetadata(instancePath)
          },
          async getInstalledMods(instancePath) {
            const modsDir = join(instancePath, ResourceDomain.Mods)
            const entries = await readdir(modsDir).catch(() => [] as string[])
            const expectedCount = entries.filter((name) => /\.(jar|zip|litemod)(\.disabled)?$/i.test(name)).length
            const state = await mods.watch(instancePath)
            const resourceManager = await app.registry.get(kResourceManager)
            const watched = resourceManager.getWatched(modsDir) as { revalidate?: () => Promise<void> } | undefined
            if (watched?.revalidate) {
              await watched.revalidate()
            }
            // watchResourcesDirectory batches state.filesUpdates via a 500ms AggregateExecutor
            // and parses uncached jars asynchronously in its worker queue. Wait briefly for
            // state.files to settle when the directory has mod files.
            if (expectedCount > 0 && state.files.length < expectedCount) {
              const deadline = Date.now() + 8000
              let lastCount = state.files.length
              let stableSince = Date.now()
              while (Date.now() < deadline && state.files.length < expectedCount) {
                await new Promise((resolve) => setTimeout(resolve, 150))
                if (state.files.length !== lastCount) {
                  lastCount = state.files.length
                  stableSince = Date.now()
                } else if (lastCount > 0 && Date.now() - stableSince >= 1000) {
                  break
                }
              }
            }
            return state.files.map((file) => ({
              fileName: file.fileName,
              path: file.path,
              hash: file.hash,
              size: file.size,
              enabled: !file.fileName.endsWith('.disabled'),
              metadata: file.metadata,
            }))
          },
        },
        environment: {
          async modrinthServerSide(projectId, signal) {
            try {
              const project = await modrinth.getProject(projectId, signal)
              const side = project.server_side
              if (side === 'required' || side === 'optional' || side === 'unsupported' || side === 'unknown') {
                return side
              }
            } catch {
              // Unknown is copied and labeled, not dropped.
            }
            return 'unknown'
          },
        },
        dependencies: {
          async plan(input) {
            let parsed
            try {
              parsed = parseMarketRef(input.ref)
            } catch (error) {
              const refused: DependencyPlan = {
                provider: 'other',
                context: { minecraft: '', loaders: [] },
                root: null,
                dependencies: [],
                blocked: [
                  {
                    code: 'unresolved',
                    message: error instanceof Error ? error.message : 'The market ref is not valid.',
                  },
                ],
                truncated: false,
                install: [],
              }
              return refused
            }
            const state = await instances.getSharedInstancesState()
            const runtime = (state.all[input.instanceId]?.runtime ?? {}) as {
              minecraft?: string
              fabricLoader?: string
              forge?: string
              quiltLoader?: string
              neoForged?: string
            }
            const minecraft = runtime.minecraft ?? ''
            const loaders = [
              runtime.fabricLoader ? 'fabric' : '',
              runtime.forge ? 'forge' : '',
              runtime.quiltLoader ? 'quilt' : '',
              runtime.neoForged ? 'neoforge' : '',
            ].filter((loader) => loader.length > 0)
            if (parsed.source === 'curseforge') {
              if (!parsed.file) {
                return curseforgeUnavailablePlan(
                  minecraft,
                  loaders,
                  'CurseForge dependency inspection needs curseforge:<projectId>/<fileId>.',
                )
              }
              if (!process.env.CURSEFORGE_API_KEY) {
                return curseforgeUnavailablePlan(
                  minecraft,
                  loaders,
                  'CurseForge API key is not configured (CURSEFORGE_API_KEY). Dependencies were not queried, so this is not an empty dependency list. The key is not included in this result.',
                )
              }
              const loaderType: Record<string, FileModLoaderType> = {
                fabric: FileModLoaderType.Fabric,
                forge: FileModLoaderType.Forge,
                quilt: FileModLoaderType.Quilt,
                neoforge: FileModLoaderType.NeoForge,
              }
              const asRecord = (file: {
                id: number
                modId: number
                fileName: string
                gameVersions: string[]
                hashes: Array<{ algo: number; value: string }>
                dependencies: Array<{ modId: number; relationType: number }>
              }): CurseforgeFileRecord => ({
                id: file.id,
                modId: file.modId,
                fileName: file.fileName,
                gameVersions: file.gameVersions,
                sha1: file.hashes.find((hash) => hash.algo === 1)?.value,
                dependencies: file.dependencies.map((dependency) => ({
                  modId: dependency.modId,
                  relationType: dependency.relationType,
                })),
              })
              try {
                return await planCurseforgeInstall({
                  modId: parsed.project,
                  fileId: parsed.file,
                  minecraft,
                  loaders,
                  includeOptional: input.includeOptional,
                  installed: [],
                  signal: input.signal,
                  lookup: {
                    async getFile(modId, fileId, signal) {
                      try {
                        return asRecord(await curseforge.getModFile(modId, fileId, signal))
                      } catch (error) {
                        if (error && typeof error === 'object' && 'status' in error && error.status === 404) {
                          return undefined
                        }
                        throw error
                      }
                    },
                    async getCompatibleFiles(modId, gameVersion, loader, signal) {
                      const page = await curseforge.getModFiles(
                        {
                          modId,
                          gameVersion,
                          modLoaderType: loader ? loaderType[loader] : undefined,
                          pageSize: 50,
                        },
                        signal,
                      )
                      return page.data.map(asRecord)
                    },
                  },
                })
              } catch (error) {
                const status =
                  error && typeof error === 'object' && 'status' in error ? ` (status ${String(error.status)})` : ''
                return curseforgeUnavailablePlan(
                  minecraft,
                  loaders,
                  `CurseForge dependency lookup failed${status}. The API key is not included in this result.`,
                )
              }
            }
            if (parsed.source !== 'modrinth' || !parsed.version) {
              const refused: DependencyPlan = {
                provider: 'other',
                context: { minecraft, loaders },
                root: null,
                dependencies: [],
                blocked: [
                  {
                    code: 'unresolved',
                    message: 'Dependency inspection needs a Modrinth ref modrinth:<project>@<versionId>.',
                  },
                ],
                truncated: false,
                install: [],
              }
              return refused
            }
            const hashes = await readInstalledJarHashes(input.instanceId)
            let installed = hashes.map((file) => ({ sha1: file.sha1 }))
            try {
              if (hashes.length > 0) {
                const found = await modrinth.getProjectVersionsByHash(
                  hashes.map((file) => file.sha1),
                  'sha1',
                  input.signal,
                )
                installed = hashes.map((file) => {
                  const version = found[file.sha1]
                  return version
                    ? { sha1: file.sha1, projectId: version.project_id, versionId: version.id }
                    : { sha1: file.sha1 }
                })
              }
            } catch {
              // Sha1 comparison still works. Project identity of other jars stays unknown.
            }
            return planModrinthInstall({
              rootVersionId: parsed.version,
              minecraft,
              loaders,
              includeOptional: input.includeOptional,
              installed,
              signal: input.signal,
              lookup: {
                async getVersion(versionId, signal) {
                  try {
                    return await modrinth.getProjectVersion(versionId, signal)
                  } catch (error) {
                    if (error && typeof error === 'object' && 'status' in error && error.status === 404) {
                      return undefined
                    }
                    throw error
                  }
                },
                getCompatibleVersions(projectId, versionLoaders, gameVersion, signal) {
                  return modrinth.getProjectVersions(
                    projectId,
                    { loaders: versionLoaders, gameVersions: [gameVersion] },
                    signal,
                  )
                },
              },
            })
          },
        },
      })
      const runtime = createAgentControlRuntime({
        directory,
        logger,
        createPort: async () => port,
        renderModelPreview: async (payload, signal) => {
          // Ensure InstanceBlueprintsService is initialized so its `http://launcher/block-texture` protocol handler is registered
          if (payload.kind === 'blueprint') {
            await app.registry.getOrCreate(InstanceBlueprintsService).catch(() => undefined)
          }
          const agentService = await app.registry.getOrCreate(AgentService)
          return agentService.rendererBridge.renderPreview(payload, { signal })
        },
        confirm: async (payload) => {
          // Destructive MCP calls ask the same launcher dialog that the built-in agent uses.
          const agentService = await app.registry.getOrCreate(AgentService)
          return agentService.rendererBridge.confirm(payload)
        },
        stdio: { input: process.stdin, output: process.stdout },
      })
      app.registry.register(kAgentControl, runtime)
      const current = () => resolveAgentControlConfig(settings)
      const ignoredHost = ignoredAgentControlHost()
      if (ignoredHost) logger.warn(`Ignoring XMCL_AGENT_CONTROL_HOST=${ignoredHost}. Agent control stays on loopback.`)
      await runtime.apply(current())
      settings.subscribeAll((mutation: string) => {
        if (mutation !== 'config' && !mutation.startsWith('agentControl')) return
        void runtime.apply(current()).catch((error: unknown) => {
          logger.error(error instanceof Error ? error : new Error(String(error)))
        })
      })
      close = () => runtime.stop()
    })
    .catch((error) => {
      app.getLogger('AgentControl').error(error as Error)
    })
  app.registryDisposer(async () => {
    await close?.()
  })
}
