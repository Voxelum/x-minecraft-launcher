import { randomUUID } from 'node:crypto'
import os from 'node:os'
import { createReadStream, createWriteStream } from 'node:fs'
import { access, lstat, mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { pack } from 'tar-stream'
import {
  type CompatibleDetail,
  type InstanceFile,
  type ModLoaderCheckTarget,
  type ModResourceLike,
  collectMissingCurseforgeDependencies,
  collectMissingModrinthDependencies,
  createAgentModDiagnosis,
  deduplicateModDependencyInstallations,
  getAgentModCompatibilityGuidance,
  getModDependencies,
  getModLoaderIncompatibilities,
  getModProvides,
  getModsCompatiblity,
} from '@xmcl/instance'
import {
  asInstanceId,
  asVirtualPath,
  AUTHORITY_DEV,
  AUTHORITY_MICROSOFT,
  findMatchedVersion,
  getAutoOrManuallJava,
  getAutoSelectedJava,
  getInstanceFileFromCurseforgeFile,
  getInstanceFileFromModrinthVersion,
  JavaCompatibleState,
  type AgentMarketProjectListPresentation,
  type AgentMarketProjectType,
  type DedicatedRentalDiagnosticsSnapshot,
  type DedicatedRentalService as IDedicatedRentalService,
  type DedicatedRentalUpdateInput,
  type Java,
  type JavaRecord,
  type RemoteServerDiagnosticsSnapshot,
  type VersionHeader,
} from '@xmcl/runtime-api'
import type { File as CurseforgeFile } from '@xmcl/curseforge'
import type { ProjectVersion, SearchResult } from '@xmcl/modrinth'
import { curseforgeUnavailablePlan, type DependencyPlan } from './dependencies'
import { resolveLoaderSentinels, type LoaderCatalog } from './loaderResolve'
import { executeAllowedHttpFetch, type HttpFetchInput, type HttpFetchOptions } from './httpFetch'
import { deleteBinaryOrLargeVirtualFile, deleteVirtualFile, readVirtualFile } from './vfs'
import {
  analyzeClientCrashEvidence,
  analyzeServerCrashEvidence,
  checkLocalPortInUse,
  inspectModJar,
  listLocalServerCrashFiles,
  parseServerPropertiesPort,
  readTailLinesFromFile,
  searchLinesInFile,
  type InspectedServerMod,
  type ServerLogSearchMatch,
} from './serverCrashDiagnosis'
import { detectClientOnlyModPaths } from '../dedicatedRental/leanBundle'
import type {
  CurseforgeFileSummary,
  InstanceSummary,
  LauncherPort,
  ModrinthVersionChoice,
  SystemInfoSummary,
} from './port'

export interface XmclControlServices {
  instances: {
    getSharedInstancesState(): Promise<{
      path?: string
      instances: Array<{ path: string; name: string; runtime?: object; version?: string; java?: string; remoteServer?: unknown; serverConfig?: unknown }>
      all: Record<string, { name?: string; runtime?: object; version?: string; java?: string; remoteServer?: unknown; serverConfig?: unknown }>
    }>
    createInstance(options: { name: string; runtime?: Record<string, string> }): Promise<string>
    duplicateInstance?(path: string): Promise<string>
    deleteInstance?(path: string, deleteData?: boolean): Promise<void>
    editInstance?(options: {
      instancePath: string
      name?: string
      runtime?: Record<string, string>
      version?: string
      java?: string
      minMemory?: number
      maxMemory?: number
      vmOptions?: string[]
      serverConfig?: Record<string, unknown>
    }): Promise<void>
  }
  loaders?: LoaderCatalog
  users?: {
    getUserState(): Promise<{
      users: Record<
        string,
        {
          id: string
          username: string
          authority: string
          invalidated?: boolean
          selectedProfile?: string
          profiles?: Record<string, {
            id?: string
            name?: string
            uploadable?: string[]
            textures?: {
              SKIN?: { url?: string; metadata?: { model?: string } }
            }
          }>
        }
      >
    }>
    uploadSkin?(options: {
      userId: string
      gameProfileId?: string
      skin?: { url: string; slim: boolean } | null
    }): Promise<void>
  }
  localSkins?: {
    getState(): Promise<{
      skins: Array<{ id: string; name: string; url: string; slim: boolean; dateAdded: number }>
      equippedSkinIds: Record<string, string>
    }>
    resolveSkin?(authority: string, username: string): Promise<{ url: string; slim: boolean }>
    addSkin(options: { name: string; source: string; slim: boolean }): Promise<{ id: string; name: string; url: string; slim: boolean; dateAdded: number }>
    updateSkin(id: string, options: { name?: string; slim?: boolean }): Promise<{ id: string; name: string; url: string; slim: boolean; dateAdded: number }>
    removeSkin(id: string): Promise<void>
    setEquippedSkin(account: string, id: string): Promise<void>
  }
  catalog?: {
    searchProjects(
      options: {
        query?: string
        limit?: number
        offset?: number
        index?: string
        facets?: string
      },
      signal?: AbortSignal,
    ): Promise<SearchResult>
    getProjectVersions(
      projectId: string,
      query?: { loaders?: string[]; gameVersions?: string[]; featured?: boolean },
      signal?: AbortSignal,
    ): Promise<ProjectVersion[]>
    getProject?(projectId: string, signal?: AbortSignal): Promise<{ project_type?: string }>
    getProjects?(ids: string[], signal?: AbortSignal): Promise<unknown[]>
    getProjectVersion?(id: string, signal?: AbortSignal): Promise<unknown>
    getProjectVersionsById?(ids: string[], signal?: AbortSignal): Promise<unknown[]>
    getProjectVersionByHash?(
      hash: string,
      options?: { algorithm?: 'sha1' | 'sha512'; multiple?: boolean },
      signal?: AbortSignal,
    ): Promise<unknown>
    getProjectVersionsByHash?(
      hashes: string[],
      algorithm?: 'sha1' | 'sha512',
      signal?: AbortSignal,
    ): Promise<Record<string, unknown>>
    getLatestProjectVersion?(
      hash: string,
      options?: { algorithm?: 'sha1' | 'sha512'; loaders?: string[]; gameVersions?: string[] },
      signal?: AbortSignal,
    ): Promise<unknown>
    getLatestVersionsFromHashes?(
      hashes: string[],
      options?: { algorithm?: 'sha1' | 'sha512'; loaders?: string[]; gameVersions?: string[] },
      signal?: AbortSignal,
    ): Promise<Record<string, unknown>>
    getLoaderTags?(signal?: AbortSignal): Promise<unknown[]>
    getGameVersionTags?(signal?: AbortSignal): Promise<unknown[]>
    getLicenseTags?(signal?: AbortSignal): Promise<unknown[]>
    getCategoryTags?(signal?: AbortSignal): Promise<
      Array<{ name: string; project_type: string; header: string; icon?: string }>
    >
    getUser?(id: string, signal?: AbortSignal): Promise<unknown>
    getUserProjects?(id: string, signal?: AbortSignal): Promise<unknown[]>
    getUserFollowedProjects?(id: string, signal?: AbortSignal): Promise<unknown[]>
    getCollections?(id: string, signal?: AbortSignal): Promise<unknown[]>
    getProjectTeamMembers?(projectId: string, signal?: AbortSignal): Promise<unknown[]>
    getTeamMembers?(teamId: string, signal?: AbortSignal): Promise<unknown[]>
  }
  curseforge?: {
    searchMods(
      options: {
        searchFilter?: string
        classId?: number
        categoryId?: number
        slug?: string
        gameVersion?: string
        modLoaderType?: number
        sortField?: number
        sortOrder?: 'asc' | 'desc'
        index?: number
        pageSize?: number
      },
      signal?: AbortSignal,
    ): Promise<{
      data: Array<{
        id: number
        slug: string
        name: string
        summary: string
        classId?: number | null
        downloadCount: number
        logo?: { thumbnailUrl?: string; url?: string } | null
        authors?: Array<{ name: string }>
        latestFiles?: Array<{
          id: number
          modId: number
          fileName: string
          displayName: string
          gameVersions: string[]
          releaseType: number
          fileDate: string
        }>
      }>
      pagination?: { totalCount?: number }
    }>
    getModFiles(
      options: {
        modId: number
        gameVersion?: string
        modLoaderType?: number
        index?: number
        pageSize?: number
      },
      signal?: AbortSignal,
    ): Promise<{
      data: Array<{
        id: number
        modId: number
        fileName: string
        displayName: string
        gameVersions: string[]
        releaseType: number
        fileDate: string
      }>
    }>
    getCategories?(signal?: AbortSignal): Promise<
      Array<{
        id: number
        name: string
        slug?: string | null
        isClass?: boolean | null
        classId?: number | null
        parentCategoryId?: number | null
        displayIndex?: number | null
      }>
    >
    getMod?(id: number, signal?: AbortSignal): Promise<unknown>
    getMods?(ids: number[], signal?: AbortSignal): Promise<unknown[]>
    getModFile?(modId: number, fileId: number, signal?: AbortSignal): Promise<unknown>
    getFiles?(fileIds: number[], signal?: AbortSignal): Promise<unknown[]>
    getModDescription?(modId: number, signal?: AbortSignal): Promise<string>
    getModFileChangelog?(modId: number, fileId: number, signal?: AbortSignal): Promise<string>
    getFingerprintsMatchesByGameId?(gameId: number, fingerprints: number[], signal?: AbortSignal): Promise<unknown>
    getFingerprintsFuzzyMatchesByGameId?(gameId: number, fingerprints: number[], signal?: AbortSignal): Promise<unknown>
    hasApiKey?: () => boolean
  }
  install: {
    stageInstanceFiles(options: {
      path: string
      oldFiles: unknown[]
      files: unknown[]
    }): Promise<unknown>
    getInstanceInstallManifest(path: string): Promise<
      | {
          files?: Array<{
            path: string
            modrinth?: { projectId: string; versionId: string }
            curseforge?: { projectId: number; fileId: number }
          }>
          oldFiles?: Array<{ path: string }>
        }
      | undefined
    >
    applyInstanceInstallManifest(path: string): Promise<void>
    discardInstanceInstallManifest?(path: string): Promise<void>
  }
  modpack: {
    importModpack(path: string): Promise<{ instancePath: string }>
  }
  versions: {
    installInstance(request: {
      type: 'instance'
      instancePath: string
      runtime: object
      selectedVersion?: string
    }): Promise<{ version: string }>
    install(request: { type: 'server'; runtime: object; path: string }): Promise<string>
    installJava?(request: {
      type: 'java'
      target: { majorVersion: number; component: string }
    }): Promise<Java>
    diagnose?(options: {
      version: string
      side?: 'client' | 'server'
    }): Promise<
      | {
          jar?: string
          forge?: { version: string }
          optifine?: string | { type: string; patch: string }
          profile?: unknown
          assetsIndex?: unknown
          libraries?: unknown[]
          assets?: unknown[]
        }
      | undefined
    >
  }
  processes: {
    kill(pid: number, force?: boolean): Promise<void>
    sendServerCommand?(pid: number, command: string): Promise<boolean>
    getGameProcesses(): Promise<
      Array<{ pid: number; launchId?: string; side: string; ready: boolean; options: { gameDirectory: string } }>
    >
    getGameProcess?(pid: number): Promise<
      | { pid: number; launchId?: string; side: string; ready: boolean; options: { gameDirectory: string } }
      | undefined
    >
    on?(
      event: 'minecraft-exit' | 'minecraft-window-ready',
      listener: (payload: {
        pid: number
        launchId?: string
        code?: number
        signal?: string
        crashReport?: string
        crashReportLocation?: string
        errorLog?: string
      }) => void,
    ): unknown
    removeListener?(
      event: 'minecraft-exit' | 'minecraft-window-ready',
      listener: (payload: {
        pid: number
        launchId?: string
        code?: number
        signal?: string
        crashReport?: string
        crashReportLocation?: string
        errorLog?: string
      }) => void,
    ): unknown
  }
  logs: {
    getLogContent(instancePath: string, name: string): Promise<string>
    getServerLogContent(instancePath: string, name: string): Promise<string>
    removeLog?(instancePath: string, name: string): Promise<void>
    removeCrashReport?(instancePath: string, name: string): Promise<void>
    listLaunches?(instancePath: string): Promise<
      Array<{
        launchId: string
        side: string
        version: string
        state: string
        exitCode?: number
        startedAt: number
        endedAt?: number
        evidenceFiles?: string[]
        evidence?: {
          gameLog?: string
          debugLog?: string
          crashReport?: string
          launcherOutput?: string
        }
      }>
    >
    getLaunchEvidence?(
      instancePath: string,
      launchId: string,
      name: 'game.log' | 'debug.log' | 'crash-report.txt' | 'launcher-output.log',
    ): Promise<string | undefined>
  }
  commands: {
    dispatch(
      id: string,
      input: unknown,
      opts?: { signal?: AbortSignal; mode?: 'cli' },
    ): Promise<unknown>
  }
  dependencies?: {
    plan(input: {
      instanceId: string
      ref: string
      includeOptional?: string[]
      signal?: AbortSignal
    }): Promise<DependencyPlan>
  }
  mods?: {
    installToServer(instancePath: string, files: string[]): Promise<void>
    enable?(options: { path: string; files: string[] }): Promise<void>
    disable?(options: { path: string; files: string[] }): Promise<void>
    refreshMetadata?(instancePath: string): Promise<void>
    watch?(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
        hash?: string
        size?: number
      }>
    }>
    getInstalledMods?(instancePath: string): Promise<Array<{
      fileName: string
      path?: string
      hash?: string
      size?: number
      enabled: boolean
      name?: string
      version?: string
      modId?: string
      modLoaders?: string[]
      metadata: {
        fabric?: unknown
        forge?: unknown
        neoforge?: unknown
        liteloader?: unknown
        quilt?: unknown
        modrinth?: { projectId: string; versionId?: string }
        curseforge?: { projectId: number; fileId?: number }
      }
    }>>
  }
  environment?: {
    modrinthServerSide(projectId: string, signal?: AbortSignal): Promise<string>
  }
  getGameDataPath?: () => string
  java?: {
    getJavaState(): Promise<{
      all: Array<{
        path: string
        version: string
        majorVersion: number
        valid: boolean
        arch?: string
      }>
    }>
    resolveJava?(path: string, expectedMajorVersion?: number): Promise<Java | undefined>
    refreshLocalJava?(force?: boolean): Promise<unknown>
    getGlobalJava?(): string | undefined
  }
  resourcePacks?: {
    watch(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
        hash?: string
        size?: number
      }>
    }>
  }
  shaderPacks?: {
    watch(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
        hash?: string
        size?: number
      }>
    }>
  }
  saves?: {
    getInstanceSaves(instancePath: string): Promise<
      Array<{
        name: string
        path: string
        mode?: number
        cheat?: boolean
        gameVersion?: string
        lastPlayed?: number
      }>
    >
    importSave?(options: {
      path: string
      instancePath: string
      saveName?: string
    }): Promise<string>
    exportSave?(options: {
      instancePath: string
      saveName: string
      destination: string
      zip?: boolean
    }): Promise<void>
    cloneSave?(options: {
      srcInstancePath: string
      destInstancePath: string | string[]
      saveName: string
      newSaveName?: string
    }): Promise<void>
    linkSaveAsServerWorld?(options: {
      instancePath: string
      saveName: string
    }): Promise<void>
    deleteSave?(options: {
      saveName: string
      instancePath?: string
    }): Promise<void>
  }
  versionMetadata?: {
    getMinecraftVersions(force?: boolean): Promise<{
      latest: { release: string; snapshot: string }
      versions: Array<{ id: string; type: string; releaseTime: string }>
    }>
    getFabricVersions(force?: boolean): Promise<{
      loaderVersions: Array<{ version: string; stable?: boolean }>
    }>
    getForgeVersions(minecraft: string, force?: boolean): Promise<
      Array<{ version: string; type?: string; date?: string }>
    >
    getQuiltVersions(force?: boolean): Promise<{
      loaderVersions: Array<{ version: string; stable?: boolean }>
    }>
    getNeoForgedVersions(minecraft: string, force?: boolean): Promise<string[]>
  }
  localVersions?: {
    getLocalVersions(): Promise<{
      local: Array<{
        id: string
        minecraft: string
        forge?: string
        fabric?: string
        quilt?: string
        neoForged?: string
      }>
      server?: Array<{ id: string }>
    }>
    refreshVersions?(force?: boolean): Promise<unknown>
    refreshVersion?(id: string): Promise<unknown>
    refreshServerVersion?(id: string): Promise<unknown>
    deleteVersion?(id: string): Promise<unknown>
    showVersionDirectory?(id: string): Promise<boolean>
    showVersionsDirectory?(): Promise<boolean>
    resolveLocalVersion?(id: string): Promise<{
      id: string
      minecraftVersion: string
      javaVersion?: { majorVersion: number; component: string }
    }>
    resolveServerVersion?(id: string): Promise<unknown>
  }
  options?: {
    getGameOptions(instancePath: string): Promise<{ resourcePacks?: string[] }>
    editGameSetting?(options: { instancePath: string; resourcePacks?: string[] }): Promise<void>
    getShaderOptions(instancePath: string): Promise<{ shaderPack?: string }>
    editShaderOptions?(options: { instancePath: string; shaderPack: string }): Promise<void>
    getIrisShaderOptions?(instancePath: string): Promise<Record<string, string>>
    editIrisShaderOptions?(options: { instancePath: string; shaderPack: string }): Promise<void>
    getOculusShaderOptions?(instancePath: string): Promise<Record<string, string>>
    editOculusShaderOptions?(options: { instancePath: string; shaderPack: string }): Promise<void>
    getEULA?(instancePath: string): Promise<boolean>
  }
  remoteServer?: {
    testConnection(instancePath: string): Promise<unknown>
    installService(instancePath: string): Promise<unknown>
    uninstallService(instancePath: string): Promise<unknown>
    startService(instancePath: string): Promise<unknown>
    stopService(instancePath: string): Promise<unknown>
    restartService(instancePath: string): Promise<unknown>
    getStatus?(instancePath: string): Promise<unknown>
    tailLog?(instancePath: string, lines?: number): Promise<string>
    getDiagnostics?(instancePath: string, options?: { lines?: number; crashReportName?: string }): Promise<RemoteServerDiagnosticsSnapshot>
    readDiagnosticLog?(
      instancePath: string,
      options: { source: 'latest' | 'debug' | 'journal' | 'crash_report' | 'hs_err'; fileName?: string; lines?: number },
    ): Promise<{ source: string; fileName?: string; content: string; truncated: boolean }>
    sendCommand?(instancePath: string, command: string): Promise<{ ok: boolean; message?: string }>
    readRemoteFile?(instancePath: string, file: string): Promise<string>
    writeRemoteFile?(instancePath: string, file: string, content: string): Promise<void>
    previewServerDeployment?(instancePath: string, plan: unknown): Promise<unknown>
    uploadServer?(instancePath: string, options: unknown, plan: unknown): Promise<void>
  }
  dedicatedRental?: IDedicatedRentalService
  multiplayer?: {
    getPeerState(): Promise<Record<string, unknown>>
    refreshNatType?(): Promise<void>
    getNetworkSettings?(): {
      httpProxy?: string
      httpProxyEnabled?: boolean
      multiplayerTransport?: string
      apiSets?: unknown
    }
    getTogetherOverview?(): Promise<{
      subscription?: { status?: string } | null
      allowances?: {
        turnEgressBytes?: unknown
        aiEscalations?: unknown
      }
    } | undefined>
    getLogsDir?(): Promise<string>
  }
  system?: {
    getSystemInfo(): Promise<SystemInfoSummary>
  }
  theme?: {
    getCustomCss(): Promise<string>
    setCustomCss(css: string): Promise<void>
    getCurrentTheme?(): Promise<{ settings?: Record<string, unknown>; [key: string]: unknown } | undefined>
    setCurrentTheme?(data: Record<string, unknown>): Promise<void>
  }
  httpFetch?: HttpFetchOptions
}

const STAGED_INSTALL_GUIDANCE =
  'Staging only records pending instance changes; no files are installed yet. You may stage more resources, then use `install_status` (or `read({ path: "v:manifest" })`) to review all pending changes and `install_apply` to apply them.'

function decorateModrinthVersions<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => decorateModrinthVersions(item)) as T
  }
  if (!value || typeof value !== 'object') {
    return value
  }
  const record = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(record)) {
    out[k] = decorateModrinthVersions(v)
  }
  if (typeof out.id === 'string' && typeof out.project_id === 'string' && Array.isArray(out.files)) {
    out.installRef = `modrinth:${out.project_id}@${out.id}`
  }
  return out as T
}

function decorateCurseforgeFiles<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => decorateCurseforgeFiles(item)) as T
  }
  if (!value || typeof value !== 'object') {
    return value
  }
  const record = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(record)) {
    out[k] = decorateCurseforgeFiles(v)
  }
  if (
    typeof out.id === 'number' &&
    Number.isSafeInteger(out.id) &&
    typeof out.modId === 'number' &&
    Number.isSafeInteger(out.modId) &&
    typeof out.fileName === 'string'
  ) {
    out.installRef = `curseforge:${out.modId}/${out.id}`
  }
  return out as T
}

function getModSide(
  metadata: {
    fabric?: unknown
    forge?: unknown
    neoforge?: unknown
    quilt?: unknown
  },
  loader: 'forge' | 'neoforge' | 'quilt' | 'fabric' | undefined,
): 'CLIENT' | 'SERVER' | 'BOTH' {
  if (loader === 'fabric' || (!loader && metadata.fabric)) {
    const fabric = Array.isArray(metadata.fabric) ? metadata.fabric[0] : metadata.fabric
    const env = (fabric as { environment?: string } | undefined)?.environment
    if (env === 'client') return 'CLIENT'
    if (env === 'server') return 'SERVER'
    return 'BOTH'
  }
  if (loader === 'quilt' || (!loader && metadata.quilt)) {
    const quilt = metadata.quilt as { quilt_loader?: { minecraft?: { environment?: string } } } | undefined
    const env = quilt?.quilt_loader?.minecraft?.environment
    if (env === 'client') return 'CLIENT'
    if (env === 'dedicated_server') return 'SERVER'
    return 'BOTH'
  }
  if (loader === 'forge' || loader === 'neoforge' || (!loader && (metadata.forge || metadata.neoforge))) {
    const forgeMeta = (metadata.neoforge ?? metadata.forge) as
      | { modsToml?: Array<{ dependencies?: Array<{ side?: string }> }> }
      | undefined
    const sides = new Set<string>()
    for (const toml of forgeMeta?.modsToml ?? []) {
      for (const dep of toml.dependencies ?? []) {
        if (dep.side) sides.add(dep.side.toUpperCase())
      }
    }
    if (sides.has('BOTH')) return 'BOTH'
    if (sides.has('CLIENT') && !sides.has('SERVER')) return 'CLIENT'
    if (sides.has('SERVER') && !sides.has('CLIENT')) return 'SERVER'
    return 'BOTH'
  }
  return 'BOTH'
}

function normalizeModFilenameStem(filePath: string): string {
  const base = basename(filePath).replace(/\.disabled$/i, '').replace(/\.(?:jar|zip|litemod)$/i, '').toLowerCase()
  const match = base.match(/^([a-z][a-z0-9_-]{1,40}?)(?:[-_+](?:mc|fabric|forge|neoforge|quilt|v?\d))/)
  return (match?.[1] ?? base).replace(/[^a-z0-9]/g, '')
}

function getReplacedModFiles(
  incomingFiles: Array<{
    path: string
    modrinth?: { projectId: string; versionId?: string }
    curseforge?: { projectId: number; fileId?: number }
  }>,
  installedMods: Array<{
    fileName: string
    hash?: string
    size?: number
    metadata: {
      modrinth?: { projectId: string; versionId?: string }
      curseforge?: { projectId: number; fileId?: number }
      fabric?: unknown
      forge?: unknown
      neoforge?: unknown
      quilt?: unknown
      liteloader?: unknown
    }
  }>,
  extraIncomingModIds?: ReadonlySet<string>,
): Array<{ path: string; hashes: Record<string, string>; size: number }> {
  const modrinthProjects = new Set<string>()
  const curseforgeProjects = new Set<number>()
  const incomingStems = new Set<string>()
  const incomingBaseNames = new Set<string>()
  for (const file of incomingFiles) {
    if (file.modrinth?.projectId) modrinthProjects.add(file.modrinth.projectId)
    if (typeof file.curseforge?.projectId === 'number') curseforgeProjects.add(file.curseforge.projectId)
    const stem = normalizeModFilenameStem(file.path)
    if (stem.length >= 4) incomingStems.add(stem)
    incomingBaseNames.add(basename(file.path).toLowerCase())
  }
  const modIds = new Set<string>()
  for (const id of extraIncomingModIds ?? []) {
    if (id) modIds.add(id.toLowerCase())
  }
  if (modrinthProjects.size === 0 && curseforgeProjects.size === 0 && modIds.size === 0 && incomingStems.size === 0) {
    return []
  }
  const seen = new Set<string>()
  const replaced: Array<{ path: string; hashes: Record<string, string>; size: number }> = []
  for (const mod of installedMods) {
    if (seen.has(mod.fileName)) continue
    if (incomingBaseNames.has(mod.fileName.toLowerCase())) continue
    const matchesModrinth = Boolean(mod.metadata.modrinth?.projectId && modrinthProjects.has(mod.metadata.modrinth.projectId))
    const matchesCurseforge = Boolean(
      typeof mod.metadata.curseforge?.projectId === 'number' &&
        curseforgeProjects.has(mod.metadata.curseforge.projectId),
    )
    let matchesModId = false
    if (!matchesModrinth && !matchesCurseforge) {
      const provides = Object.keys(getModProvides({ metadata: mod.metadata } as ModResourceLike)).map((k) => k.toLowerCase())
      if (modIds.size > 0 && provides.some((id) => modIds.has(id))) {
        matchesModId = true
      } else if (!mod.metadata.modrinth?.projectId && !mod.metadata.curseforge?.projectId) {
        // Fallback when local JAR lacks market metadata (manual drop / offline / CF 401):
        // match by normalized modId or filename stem to avoid duplicate JARs on downgrade/upgrade.
        const modStem = normalizeModFilenameStem(mod.fileName)
        if (
          (modStem.length >= 4 && incomingStems.has(modStem)) ||
          provides.some((id) => {
            const normId = id.replace(/[^a-z0-9]/g, '')
            return normId.length >= 4 && incomingStems.has(normId)
          })
        ) {
          matchesModId = true
        }
      }
    }
    if (!matchesModrinth && !matchesCurseforge && !matchesModId) continue
    seen.add(mod.fileName)
    replaced.push({
      path: `mods/${mod.fileName}`,
      hashes: mod.hash ? { sha1: mod.hash } : {},
      size: mod.size ?? 0,
    })
  }
  return replaced
}

function uninspectedPlan(ref: string): DependencyPlan {
  if (ref.startsWith('curseforge:')) {
    return curseforgeUnavailablePlan(
      '',
      [],
      'CurseForge dependencies were not queried. An empty list would mean the provider was not asked, not that the file has no dependencies.',
    )
  }
  return {
    provider: ref.startsWith('modrinth:') ? 'modrinth' : 'other',
    context: { minecraft: '', loaders: [] },
    root: null,
    dependencies: [],
    blocked: [
      {
        code: 'unresolved',
        message:
          'Dependency metadata was not queried. An empty dependency list would mean the provider was not asked, not that the mod has no dependencies.',
      },
    ],
    truncated: false,
    limitation: 'No market metadata client is configured for this process.',
    install: [],
  }
}

function cancelled() {
  return Object.assign(new Error('task cancelled'), { code: 'task_cancelled', effect: 'none' as const })
}

function accountRequired(error: unknown) {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { name?: string }).name === 'CommandMissingInput' &&
    /user selection required/i.test(error instanceof Error ? error.message : '')
  )
}

function runtimeFields(instance: { runtime?: object; version?: string } | undefined): Omit<
  InstanceSummary,
  'id' | 'name'
> {
  const runtime = (instance?.runtime ?? {}) as Record<string, unknown>
  const text = (key: string) => (typeof runtime[key] === 'string' ? (runtime[key] as string) : '')
  return {
    minecraft: text('minecraft'),
    fabricLoader: text('fabricLoader'),
    forge: text('forge'),
    quiltLoader: text('quiltLoader'),
    neoForged: text('neoForged'),
    version: typeof instance?.version === 'string' ? instance.version : '',
  }
}

function instanceContext(fields: Omit<InstanceSummary, 'id' | 'name'>) {
  return {
    minecraft: fields.minecraft,
    loaders: [fields.fabricLoader && 'fabric', fields.forge && 'forge', fields.quiltLoader && 'quilt', fields.neoForged && 'neoforge'].filter(
      (loader): loader is string => Boolean(loader),
    ),
  }
}

function versionChoice(version: ProjectVersion): ModrinthVersionChoice {
  const ref = `modrinth:${version.project_id}@${version.id}`
  return {
    versionId: version.id,
    versionNumber: version.version_number,
    gameVersions: version.game_versions,
    loaders: version.loaders,
    ref,
    installRef: ref,
  }
}

async function marketContext(services: XmclControlServices, instanceId?: string) {
  if (!instanceId) return { minecraft: '', loaders: [] as string[] }
  const state = await services.instances.getSharedInstancesState()
  return instanceContext(runtimeFields(state.all[instanceId]))
}

function expandQueryLoaders(context: { minecraft: string; loaders: string[] }): string[] {
  if (
    context.minecraft === '1.20.1' &&
    context.loaders.includes('neoforge') &&
    !context.loaders.includes('forge')
  ) {
    return [...context.loaders, 'forge']
  }
  return context.loaders
}

function usesModLoaderFilter(projectType?: string): boolean {
  return projectType !== 'shader' && projectType !== 'resourcepack' && projectType !== 'datapack'
}

function catalogFailure(error: unknown): never {
  const status =
    error && typeof error === 'object' && 'status' in error ? ` status ${String((error as { status: unknown }).status)}` : ''
  const message = error instanceof Error ? error.message : String(error)
  throw Object.assign(new Error(`Modrinth catalog request failed.${status} ${message.slice(0, 300)}`), {
    code: 'unavailable',
    retryable: true,
  })
}

const CURSEFORGE_LOADER_TYPE: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
}

function curseforgeLoaderType(loaders: string[]): number | undefined {
  for (const loader of loaders) {
    const mapped = CURSEFORGE_LOADER_TYPE[loader]
    if (mapped !== undefined) return mapped
  }
  return undefined
}

function curseforgeClassToProjectType(classId?: number | null): AgentMarketProjectType {
  switch (classId) {
    case 12:
      return 'resourcepack'
    case 4471:
      return 'modpack'
    case 6552:
      return 'shader'
    case 6945:
      return 'datapack'
    default:
      return 'mod'
  }
}

function curseforgeFileSummary(file: {
  id: number
  modId: number
  fileName: string
  displayName: string
  gameVersions: string[]
  releaseType: number
  fileDate: string
}): CurseforgeFileSummary {
  const ref = `curseforge:${file.modId}/${file.id}`
  return {
    fileId: file.id,
    projectId: file.modId,
    fileName: file.fileName,
    displayName: file.displayName,
    gameVersions: file.gameVersions,
    releaseType: file.releaseType,
    fileDate: file.fileDate,
    ref,
    installRef: ref,
  }
}

function curseforgeFailure(error: unknown): never {
  const status =
    error && typeof error === 'object' && 'statusCode' in error
      ? Number((error as { statusCode: unknown }).statusCode)
      : error && typeof error === 'object' && 'status' in error
        ? Number((error as { status: unknown }).status)
        : undefined
  if (status === 401 || status === 403) {
    throw Object.assign(
      new Error('CurseForge API request was rejected (401/403). Check CURSEFORGE_API_KEY.'),
      { code: 'unavailable', retryable: false },
    )
  }
  const rawMessage = error instanceof Error ? error.message : String(error)
  const sanitized = process.env.CURSEFORGE_API_KEY
    ? rawMessage.split(process.env.CURSEFORGE_API_KEY).join('[REDACTED]')
    : rawMessage
  const statusText = Number.isFinite(status) ? ` status ${status}` : ''
  throw Object.assign(
    new Error(`CurseForge request failed.${statusText} ${sanitized.slice(0, 300)}`),
    { code: 'unavailable', retryable: true },
  )
}

function nonModStagePlan(ref: string): DependencyPlan {
  const provider = ref.startsWith('modrinth:')
    ? 'modrinth'
    : ref.startsWith('curseforge:')
      ? 'curseforge'
      : 'other'
  return {
    provider,
    context: { minecraft: '', loaders: [] },
    root: null,
    dependencies: [],
    blocked: [],
    truncated: false,
    install: [{ ref, versionId: ref, role: 'root' }],
  }
}

function matchResourceEntry<T extends { fileName: string; name?: string; path: string }>(
  files: T[],
  query: string,
): T | undefined {
  const target = query.trim().toLowerCase()
  const stripDisabled = (value: string) =>
    value.toLowerCase().endsWith('.disabled') ? value.slice(0, -'.disabled'.length).toLowerCase() : value.toLowerCase()
  return (
    files.find((f) => f.fileName.toLowerCase() === target || f.path.toLowerCase() === target) ??
    files.find((f) => stripDisabled(f.fileName) === stripDisabled(target)) ??
    files.find((f) => f.name?.toLowerCase() === target)
  )
}

function fallbackSystemInfo(): SystemInfoSummary {
  const cpus = os.cpus()
  return {
    operatingSystem: {
      name: os.type(),
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
    },
    cpu: {
      model: cpus[0]?.model.trim() ?? 'unknown',
      logicalCores: cpus.length,
      speedMHz: cpus[0]?.speed ?? 0,
    },
    memory: {
      totalBytes: os.totalmem(),
      freeBytes: os.freemem(),
    },
  }
}

/**
 * Adapt existing launcher services onto the agent-control port.
 * Launch goes through the allowlisted `instance.launch` command so account
 * tokens stay inside that command and are not part of this port's result.
 */
export function createServiceLauncherPort(services: XmclControlServices): LauncherPort {
  const startedAt = new Map<number, number>()
  return {
    async listInstances() {
      const state = await services.instances.getSharedInstancesState()
      return state.instances.map((instance) => {
        const full = state.all[instance.path] ?? instance
        return {
          id: asInstanceId(instance.path),
          name: instance.name,
          ...runtimeFields(full),
        }
      })
    },
    instanceRoot(id) {
      return id
    },
    async createInstance(input) {
      const resolvedInput = await resolveLoaderSentinels(input, services.loaders)
      const chosen = resolvedInput.input
      const runtime: Record<string, string> = {}
      if (chosen.minecraft) runtime.minecraft = chosen.minecraft
      if (chosen.fabricLoader) runtime.fabricLoader = chosen.fabricLoader
      if (chosen.forge) runtime.forge = chosen.forge
      if (chosen.quiltLoader) runtime.quiltLoader = chosen.quiltLoader
      if (chosen.neoForged) runtime.neoForged = chosen.neoForged
      const path = await services.instances.createInstance({
        name: chosen.name,
        runtime: Object.keys(runtime).length > 0 ? runtime : undefined,
      })
      return {
        id: asInstanceId(path),
        name: chosen.name,
        ...runtimeFields({ runtime, version: '' }),
        ...(resolvedInput.resolved.length > 0 ? { resolved: resolvedInput.resolved } : {}),
      }
    },
    async editInstance(input) {
      if (!services.instances.editInstance) {
        throw Object.assign(new Error('Instance editing is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const state = await services.instances.getSharedInstancesState()
      const existing = state.all[input.instanceId]
      const listed = state.instances.find((item) => item.path === input.instanceId)
      if (!existing && !listed) {
        throw Object.assign(new Error(`Instance not found: ${input.instanceId}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      const currentRuntime = runtimeFields(existing ?? listed)
      const resolveCandidate = {
        minecraft: input.minecraft ?? (currentRuntime.minecraft || undefined),
        fabricLoader: input.fabricLoader !== undefined && input.fabricLoader !== '' ? input.fabricLoader : undefined,
        forge: input.forge !== undefined && input.forge !== '' ? input.forge : undefined,
        quiltLoader: input.quiltLoader !== undefined && input.quiltLoader !== '' ? input.quiltLoader : undefined,
        neoForged: input.neoForged !== undefined && input.neoForged !== '' ? input.neoForged : undefined,
      }
      const resolvedInput = await resolveLoaderSentinels(resolveCandidate, services.loaders)
      const nextRuntime: Record<string, string> = {
        minecraft: currentRuntime.minecraft,
        fabricLoader: currentRuntime.fabricLoader,
        forge: currentRuntime.forge,
        quiltLoader: currentRuntime.quiltLoader,
        neoForged: currentRuntime.neoForged,
      }
      let runtimeChanged = false
      if (input.minecraft !== undefined && input.minecraft !== nextRuntime.minecraft) {
        nextRuntime.minecraft = input.minecraft
        runtimeChanged = true
      }
      const loaderFields = ['fabricLoader', 'forge', 'quiltLoader', 'neoForged'] as const
      if (input.noLoader === true) {
        for (const field of loaderFields) {
          if (nextRuntime[field] !== '') {
            nextRuntime[field] = ''
            runtimeChanged = true
          }
        }
        nextRuntime.optifine = ''
        nextRuntime.labyMod = ''
        runtimeChanged = true
      } else {
        if (input.clearOtherLoaders === true) {
          for (const field of loaderFields) {
            if (input[field] === undefined && nextRuntime[field] !== '') {
              nextRuntime[field] = ''
              runtimeChanged = true
            }
          }
          nextRuntime.optifine = ''
          nextRuntime.labyMod = ''
          runtimeChanged = true
        }
        for (const field of loaderFields) {
          if (input[field] !== undefined) {
            const nextValue = input[field] === '' ? '' : (resolvedInput.input[field] ?? input[field] ?? '')
            if (nextValue !== nextRuntime[field]) {
              nextRuntime[field] = nextValue
              runtimeChanged = true
            }
          }
        }
      }
      if (input.java !== undefined && input.java !== '' && services.java) {
        const javaState = await services.java.getJavaState()
        const validJavas = (javaState.all ?? []).filter((j) => j.valid !== false)
        const matched = validJavas.find((j) => j.path === input.java)
        if (!matched) {
          const available = validJavas.map((j) => j.path).join(', ')
          throw Object.assign(
            new Error(
              `Java executable not found or invalid: "${input.java}".${available ? ` Available valid Java paths: ${available}` : ' No valid Java installations found.'}`,
            ),
            { code: 'validation', retryable: true },
          )
        }
      }
      const patch: Parameters<NonNullable<XmclControlServices['instances']['editInstance']>>[0] = {
        instancePath: input.instanceId,
      }
      if (input.name !== undefined) patch.name = input.name
      if (runtimeChanged) {
        patch.runtime = nextRuntime
        patch.version = ''
      }
      if (input.java !== undefined) patch.java = input.java
      if (input.minMemory !== undefined) patch.minMemory = input.minMemory
      if (input.maxMemory !== undefined) patch.maxMemory = input.maxMemory
      if (input.vmOptions !== undefined) patch.vmOptions = input.vmOptions
      await services.instances.editInstance(patch)
      const updatedState = await services.instances.getSharedInstancesState()
      const updated = updatedState.all[input.instanceId] ?? updatedState.instances.find((item) => item.path === input.instanceId)
      const updatedName =
        input.name ??
        updatedState.instances.find((item) => item.path === input.instanceId)?.name ??
        listed?.name ??
        ''
      return {
        id: input.instanceId,
        name: updatedName,
        ...runtimeFields(
          runtimeChanged
            ? { runtime: nextRuntime, version: '' }
            : updated ?? { runtime: nextRuntime, version: currentRuntime.version },
        ),
        ...(resolvedInput.resolved.length > 0 ? { resolved: resolvedInput.resolved } : {}),
      }
    },
    async deleteInstance(id, deleteFiles) {
      if (!services.instances.deleteInstance) {
        throw Object.assign(new Error('Instance delete is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      await services.instances.deleteInstance(id, deleteFiles)
    },
    async listAccounts() {
      const state = await services.users?.getUserState()
      const users = Object.values(state?.users ?? {})
      // UserState does not store a selected user id (selection is client-side);
      // BackendCommandHost.resolveUser() falls back to Object.values(state.users)[0]
      // when launch is called without an explicit user id.
      return users.map((user, index) => ({
        id: user.id,
        username: user.username,
        authority: user.authority,
        profileId: user.selectedProfile ?? '',
        profileName: user.profiles?.[user.selectedProfile ?? '']?.name ?? '',
        launchWillUse: index === 0,
      }))
    },
    async searchModrinth(input) {
      if (!services.catalog) catalogFailure(new Error('Modrinth catalog is not configured in this process'))
      const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
      const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
      const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
      const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
      const projectType = input.projectType ?? 'mod'
      const filterByLoader = usesModLoaderFilter(projectType)
      const queryLoaders = filterByLoader ? expandQueryLoaders(context) : []
      const facets: string[][] = [[`project_type:${projectType}`]]
      if (context.minecraft) facets.push([`versions:${context.minecraft}`])
      if (queryLoaders.length > 0) {
        facets.push(queryLoaders.map((loader) => `categories:${loader}`))
      }
      if (input.categories?.length) {
        for (const category of input.categories) {
          facets.push([`categories:${category}`])
        }
      }
      if (input.license) {
        facets.push([`license:${input.license}`])
      }
      if (input.environment === 'client') {
        facets.push(['client_side:required', 'client_side:optional'])
      } else if (input.environment === 'server') {
        facets.push(['server_side:required', 'server_side:optional'])
      }
      const limit = input.limit ?? 5
      const page = input.page ?? 1
      const offset = (page - 1) * limit
      let result: SearchResult
      try {
        result = await services.catalog.searchProjects(
          {
            query: input.query,
            limit,
            ...(offset > 0 ? { offset } : {}),
            ...(input.index ? { index: input.index } : {}),
            facets: JSON.stringify(facets),
          },
          input.signal,
        )
      } catch (error) {
        catalogFailure(error)
      }
      const resolveBest = limit <= 10
      const hits = []
      const presentationItems: AgentMarketProjectListPresentation['items'] = []
      for (const hit of result.hits) {
        let best: ModrinthVersionChoice | null = null
        if (resolveBest) {
          try {
            const versions = await services.catalog.getProjectVersions(
              hit.project_id,
              {
                loaders: queryLoaders.length > 0 ? queryLoaders : undefined,
                gameVersions: context.minecraft ? [context.minecraft] : undefined,
              },
              input.signal,
            )
            const first = versions[0]
            if (first) best = versionChoice(first)
          } catch (error) {
            catalogFailure(error)
          }
        }
        const installRef = best?.ref ?? (hit.latest_version ? `modrinth:${hit.project_id}@${hit.latest_version}` : undefined)
        hits.push({
          projectId: hit.project_id,
          slug: hit.slug,
          title: hit.title,
          description: hit.description.slice(0, 240),
          projectType: hit.project_type,
          best,
          ...(installRef ? { installRef } : {}),
        })
        const normalizedType: AgentMarketProjectType =
          hit.project_type === 'resourcepack' ||
          hit.project_type === 'shader' ||
          hit.project_type === 'modpack' ||
          hit.project_type === 'datapack'
            ? hit.project_type
            : 'mod'
        presentationItems.push({
          provider: 'modrinth',
          projectType: normalizedType,
          id: hit.project_id,
          title: hit.title,
          description: hit.description.slice(0, 240),
          ...(hit.icon_url ? { icon: hit.icon_url } : {}),
          ...(hit.author ? { author: hit.author } : {}),
          ...(typeof hit.downloads === 'number' ? { downloads: hit.downloads } : {}),
          ...(installRef ? { installRef } : {}),
        })
      }
      const total = result.total_hits
      const totalPages = Math.max(1, Math.ceil(total / limit))
      const presentation: AgentMarketProjectListPresentation = {
        type: 'market-project-list',
        source: 'modrinth',
        query: input.query,
        total,
        page,
        pageSize: limit,
        totalPages,
        items: presentationItems,
      }
      return {
        query: input.query,
        context,
        total,
        page,
        pageSize: limit,
        totalPages,
        hits,
        presentation,
      }
    },
    async listModrinthVersions(input) {
      if (!services.catalog) catalogFailure(new Error('Modrinth catalog is not configured in this process'))
      const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
      const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
      const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
      const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
      let loaders: string[] | undefined
      if (input.loader) {
        loaders = expandQueryLoaders(context)
      } else if (!input.all && input.instanceId && context.loaders.length > 0) {
        const project = await services.catalog.getProject?.(input.project, input.signal).catch(() => undefined)
        if (usesModLoaderFilter(project?.project_type)) {
          loaders = expandQueryLoaders(context)
        }
      }
      let versions: ProjectVersion[]
      try {
        versions = await services.catalog.getProjectVersions(
          input.project,
          {
            loaders,
            gameVersions: context.minecraft && (input.gameVersion || (!input.all && input.instanceId))
              ? [context.minecraft]
              : undefined,
            ...(input.featured !== undefined ? { featured: input.featured } : {}),
          },
          input.signal,
        )
      } catch (error) {
        catalogFailure(error)
      }
      const limit = input.limit ?? 5
      const page = input.page ?? 1
      const offset = (page - 1) * limit
      return {
        project: input.project,
        context,
        total: versions.length,
        page,
        pageSize: limit,
        versions: versions.slice(offset, offset + limit).map(versionChoice),
      }
    },
    ...(services.curseforge
      ? {
          async searchCurseforge(input) {
            const hasKey = services.curseforge!.hasApiKey
              ? services.curseforge!.hasApiKey()
              : Boolean(process.env.CURSEFORGE_API_KEY)
            if (!hasKey) {
              throw Object.assign(
                new Error('CurseForge API key is not configured (CURSEFORGE_API_KEY).'),
                { code: 'unavailable', retryable: false },
              )
            }
            const classId = input.classId ?? 6
            const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
            const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
            const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
            const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
            const filterByLoader = classId === 6
            const modLoaderType = filterByLoader ? curseforgeLoaderType(context.loaders) : undefined
            const pageSize = input.limit ?? 10
            const page = input.page ?? 1
            const index = (page - 1) * pageSize
            let response
            try {
              response = await services.curseforge!.searchMods(
                {
                  searchFilter: input.query,
                  classId,
                  ...(input.category !== undefined ? { categoryId: input.category } : {}),
                  ...(input.slug ? { slug: input.slug } : {}),
                  gameVersion: context.minecraft || undefined,
                  modLoaderType,
                  ...(input.sort !== undefined ? { sortField: input.sort } : {}),
                  ...(input.order ? { sortOrder: input.order } : {}),
                  ...(index > 0 ? { index } : {}),
                  pageSize,
                },
                input.signal,
              )
            } catch (error) {
              curseforgeFailure(error)
            }
            const total = response.pagination?.totalCount ?? response.data.length
            const totalPages = Math.max(1, Math.ceil(total / pageSize))
            const presentation: AgentMarketProjectListPresentation = {
              type: 'market-project-list',
              source: 'curseforge',
              query: input.query,
              total,
              page,
              pageSize,
              totalPages,
              items: response.data.map((mod) => {
                const firstFile = mod.latestFiles?.[0]
                const installRef = firstFile ? `curseforge:${mod.id}/${firstFile.id}` : undefined
                return {
                  provider: 'curseforge' as const,
                  projectType: curseforgeClassToProjectType(mod.classId ?? classId),
                  id: String(mod.id),
                  title: mod.name,
                  description: (mod.summary ?? '').slice(0, 240),
                  ...(mod.logo?.thumbnailUrl || mod.logo?.url ? { icon: mod.logo?.thumbnailUrl || mod.logo?.url } : {}),
                  ...(mod.authors?.length ? { author: mod.authors.map((a) => a.name).join(', ') } : {}),
                  ...(typeof mod.downloadCount === 'number' ? { downloads: mod.downloadCount } : {}),
                  ...(installRef ? { installRef } : {}),
                }
              }),
            }
            return {
              query: input.query,
              classId,
              context,
              total,
              page,
              pageSize,
              totalPages,
              hits: response.data.map((mod) => ({
                projectId: mod.id,
                slug: mod.slug,
                name: mod.name,
                summary: (mod.summary ?? '').slice(0, 240),
                classId: mod.classId ?? undefined,
                downloadCount: mod.downloadCount,
                latestFiles: (mod.latestFiles ?? []).slice(0, 3).map(curseforgeFileSummary),
              })),
              presentation,
            }
          },
          async listCurseforgeFiles(input) {
            const hasKey = services.curseforge!.hasApiKey
              ? services.curseforge!.hasApiKey()
              : Boolean(process.env.CURSEFORGE_API_KEY)
            if (!hasKey) {
              throw Object.assign(
                new Error('CurseForge API key is not configured (CURSEFORGE_API_KEY).'),
                { code: 'unavailable', retryable: false },
              )
            }
            const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
            const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
            const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
            const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
            const modLoaderType = (input.loader || (!input.all && input.instanceId))
              ? curseforgeLoaderType(context.loaders)
              : undefined
            const pageSize = input.limit ?? 10
            const page = input.page ?? 1
            const index = (page - 1) * pageSize
            let response
            try {
              response = await services.curseforge!.getModFiles(
                {
                  modId: input.projectId,
                  gameVersion: context.minecraft && (input.gameVersion || (!input.all && input.instanceId))
                    ? context.minecraft
                    : undefined,
                  modLoaderType,
                  ...(index > 0 ? { index } : {}),
                  pageSize,
                },
                input.signal,
              )
              if (
                response.data.length === 0 &&
                context.minecraft === '1.20.1' &&
                modLoaderType === CURSEFORGE_LOADER_TYPE.neoforge
              ) {
                response = await services.curseforge!.getModFiles(
                  {
                    modId: input.projectId,
                    gameVersion: context.minecraft,
                    modLoaderType: CURSEFORGE_LOADER_TYPE.forge,
                    ...(index > 0 ? { index } : {}),
                    pageSize,
                  },
                  input.signal,
                )
              }
            } catch (error) {
              curseforgeFailure(error)
            }
            return {
              projectId: input.projectId,
              context,
              page,
              pageSize,
              files: response.data.slice(0, pageSize).map(curseforgeFileSummary),
            }
          },
        }
      : {}),
    async planMarket(input) {
      if (!services.dependencies) return uninspectedPlan(input.ref)
      return services.dependencies.plan(input)
    },
    async stageMarket(input) {
      const kind = input.kind ?? 'mod'
      if (kind !== 'mod') {
        const commandId =
          kind === 'resourcepack'
            ? 'resourcepack.install'
            : kind === 'shaderpack'
              ? 'shaderpack.install'
              : 'save.install'
        await services.commands.dispatch(
          commandId,
          { ref: input.ref, instance: input.instanceId },
          { mode: 'cli', signal: input.signal },
        )
        const manifest = await services.install.getInstanceInstallManifest(input.instanceId)
        return {
          staged: true,
          policy: 'none',
          files: manifest?.files?.map((file) => file.path) ?? [],
          oldFiles: manifest?.oldFiles?.map((file) => file.path) ?? [],
          guidance: STAGED_INSTALL_GUIDANCE,
          plan: nonModStagePlan(input.ref),
        }
      }
      const policy = input.dependencies ?? 'required'
      const plan = await this.planMarket!(input)
      if (policy === 'required' && plan.blocked.length > 0) {
        return { staged: false, policy, files: [], oldFiles: [], plan }
      }
      const refs = policy === 'none' ? [input.ref] : plan.install.map((item) => item.ref)
      for (const ref of refs) {
        await services.commands.dispatch(
          'mod.install',
          { ref, instance: input.instanceId, dependencies: false },
          { mode: 'cli', signal: input.signal },
        )
      }
      let manifest = await services.install.getInstanceInstallManifest(input.instanceId)
      if (manifest?.files?.length && services.mods?.getInstalledMods) {
        try {
          const installedMods = await services.mods.getInstalledMods(input.instanceId)
          const existingOldPaths = new Set((manifest.oldFiles ?? []).map((f) => f.path))
          const incomingPaths = new Set(manifest.files.map((f) => f.path))
          const replaced = getReplacedModFiles(manifest.files, installedMods).filter(
            (file) => !existingOldPaths.has(file.path) && !incomingPaths.has(file.path),
          )
          if (replaced.length > 0) {
            await services.install.stageInstanceFiles({
              path: input.instanceId,
              oldFiles: replaced,
              files: [],
            })
            manifest = await services.install.getInstanceInstallManifest(input.instanceId)
          }
        } catch {
          // Best-effort oldFiles replacement; staged files remain valid.
        }
      }
      return {
        staged: true,
        policy,
        files: manifest?.files?.map((file) => file.path) ?? [],
        oldFiles: manifest?.oldFiles?.map((file) => file.path) ?? [],
        guidance: STAGED_INSTALL_GUIDANCE,
        plan,
      }
    },
    async installStatus(instanceId) {
      const manifest = await services.install.getInstanceInstallManifest(instanceId)
      return {
        pending:
          !!manifest && ((manifest.files?.length ?? 0) > 0 || (manifest.oldFiles?.length ?? 0) > 0),
        files: manifest?.files?.map((file) => file.path) ?? [],
        oldFiles: manifest?.oldFiles?.map((file) => file.path) ?? [],
      }
    },
    async discardInstall(instanceId) {
      if (!services.install.discardInstanceInstallManifest) {
        throw Object.assign(new Error('Discarding install manifests is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      await services.install.discardInstanceInstallManifest(instanceId)
      return { discarded: true }
    },
    async applyInstall(instanceId, signal, side = 'client') {
      if (signal.aborted) throw cancelled()
      const pending = await services.install.getInstanceInstallManifest(instanceId)
      const files = pending?.files ?? []
      await services.install.applyInstanceInstallManifest(instanceId)
      if (side === 'client') return { applied: files.length, side }
      if (!services.mods) {
        throw Object.assign(new Error('Server mod copy is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const copied: string[] = []
      const skipped: Array<{ path: string; reason: string; environment?: string }> = []
      const paths: string[] = []
      for (const file of files) {
        if (!file.path.startsWith('mods/') || file.path.split('/').includes('..')) {
          skipped.push({ path: file.path, reason: 'Refusing a manifest path outside mods/' })
          continue
        }
        let environment = 'unknown'
        const projectId = file.modrinth?.projectId
        if (projectId && services.environment) {
          environment = await services.environment.modrinthServerSide(projectId, signal)
        }
        if (environment === 'unsupported') {
          skipped.push({
            path: file.path,
            reason: 'Modrinth server_side is unsupported',
            environment,
          })
          continue
        }
        paths.push(join(instanceId, file.path))
        copied.push(file.path)
      }
      if (signal.aborted) throw cancelled()
      if (paths.length > 0) await services.mods.installToServer(instanceId, paths)
      return { applied: files.length, side, server: { copied, skipped } }
    },
    async importModpack(modpackPath, signal) {
      if (signal.aborted) throw cancelled()
      const imported = await services.modpack.importModpack(modpackPath)
      return { instanceId: asInstanceId(imported.instancePath) }
    },
    async installRuntime(instanceId, signal, side = 'client') {
      if (signal.aborted) throw cancelled()
      const state = await services.instances.getSharedInstancesState()
      const instance = state.all[instanceId]
      if (!instance) {
        throw Object.assign(new Error(`Instance not found: ${instanceId}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      const installed =
        side === 'server'
          ? {
              version: await services.versions.install({
                type: 'server',
                runtime: instance.runtime ?? {},
                path: instanceId,
              }),
            }
          : await services.versions.installInstance({
              type: 'instance',
              instancePath: instanceId,
              runtime: instance.runtime ?? {},
              selectedVersion: instance.version,
            })
      if (side === 'server' && installed.version && services.localVersions?.refreshServerVersion) {
        await services.localVersions.refreshServerVersion(installed.version).catch(() => undefined)
      }
      if (installed.version && services.instances.editInstance) {
        await services.instances.editInstance({ instancePath: instanceId, version: installed.version })
      }
      return { version: installed.version, side }
    },
    async launch(instanceId, signal, options) {
      if (signal.aborted) throw cancelled()
      let pid: unknown
      try {
        pid = await services.commands.dispatch(
          'instance.launch',
          {
            instance: instanceId,
            modCount: 0,
            side: options?.side ?? 'client',
            ...(options?.user ? { user: options.user } : {}),
          },
          { mode: 'cli', signal },
        )
      } catch (error) {
        if (accountRequired(error)) {
          throw Object.assign(new Error('No account is selected'), {
            code: 'account_required',
            retryable: false,
            hint: 'Log in with the launcher user.login command. Offline accounts use authority x://dev, or the CLI alias offline, plus a username. Pass that account id as launch.user. This interface does not create accounts or return tokens.',
          })
        }
        if (error instanceof Error && error.name === 'UserNotFoundError') {
          const ref = (error as { ref?: string }).ref ?? options?.user ?? ''
          const offline = ref === 'offline'
          throw Object.assign(
            new Error(
              offline
                ? 'No account has id "offline". That word is the authority alias for x://dev, not an account id. Call accounts_list and pass the id (an offline account id is OFFLINE), or omit user to launch the account marked launchWillUse.'
                : `No account matches "${ref}". Call accounts_list and pass one of the returned ids as user, or omit user to launch the account marked launchWillUse.`,
            ),
            {
              code: 'not_found',
              retryable: false,
              hint: 'Call accounts_list. Pass accounts[].id as launch.user, or omit user.',
            },
          )
        }
        const message = error instanceof Error ? error.message : String(error)
        if (/changed while preparing launch/i.test(message)) {
          throw Object.assign(
            new Error(
              `${message} Wait for the earlier launch task to finish via task_status, then call processes_list. Launch again only when that list is empty.`,
            ),
            {
              code: 'conflict',
              retryable: true,
              hint: 'Poll the first launch taskId. If processes_list is empty, call launch once more. Do not start a second launch while the first is still preparing.',
            },
          )
        }
        throw error
      }
      if (typeof pid !== 'number') {
        throw Object.assign(new Error('Launch did not return a process id'), {
          code: 'launch_failed',
          retryable: false,
        })
      }
      startedAt.set(pid, Date.now())
      return { pid }
    },
    async listProcesses(instanceId) {
      const processes = await services.processes.getGameProcesses()
      const owned = processes.filter((process) => process.options.gameDirectory === instanceId)
      return Promise.all(
        owned.map(async (process) => {
          const logFile = join(
            instanceId,
            ...(process.side === 'server' ? ['server', 'logs', 'latest.log'] : ['logs', 'latest.log']),
          )
          const info = await stat(logFile).catch(() => undefined)
          const began = startedAt.get(process.pid)
          const logUpdated = !!info && info.size > 0 && began !== undefined && info.mtimeMs >= began - 1000
          return {
            pid: process.pid,
            side: process.side,
            ready: process.ready,
            phase: process.ready ? ('window-ready' as const) : ('running' as const),
            logUpdated,
          }
        }),
      )
    },
    async stopProcess(instanceId, pid, force) {
      const processes = await services.processes.getGameProcesses()
      const owned = processes.some(
        (process) => process.pid === pid && process.options.gameDirectory === instanceId,
      )
      if (!owned) throw new Error('Process is not running for this instance')
      await services.processes.kill(pid, force)
    },
    async readLog(instanceId, name, side = 'client') {
      const file = join(instanceId, ...(side === 'server' ? ['server', 'logs', name] : ['logs', name]))
      try {
        await access(file)
      } catch {
        return { exists: false, content: '' }
      }
      const content =
        side === 'server'
          ? await services.logs.getServerLogContent(instanceId, name)
          : await services.logs.getLogContent(instanceId, name)
      return { exists: true, content }
    },
    ...(services.mods?.getInstalledMods
      ? {
          async diagnoseMods(instanceId) {
            const state = await services.instances.getSharedInstancesState()
            const runtime = (state.all[instanceId]?.runtime ?? {}) as {
              minecraft?: string
              fabricLoader?: string
              forge?: string
              quiltLoader?: string
              neoForged?: string
            }
            const installed = await services.mods!.getInstalledMods!(instanceId)
            const allowedLoaders = [
              runtime.fabricLoader ? 'fabric' : '',
              runtime.forge ? 'forge' : '',
              runtime.quiltLoader ? 'quilt' : '',
              runtime.neoForged ? 'neoforge' : '',
            ].filter(Boolean)

            const provideRuntime: Record<string, string> = {}
            if (runtime.minecraft) provideRuntime.minecraft = runtime.minecraft
            if (runtime.forge) provideRuntime.forge = runtime.forge
            if (runtime.neoForged) provideRuntime.neoforge = runtime.neoForged
            if (runtime.fabricLoader) {
              provideRuntime.fabricloader = runtime.fabricLoader
              provideRuntime.fabricLoader = runtime.fabricLoader
            }
            if (runtime.quiltLoader) {
              provideRuntime.quilt_loader = runtime.quiltLoader
              provideRuntime.quiltLoader = runtime.quiltLoader
            }
            // Include resolved Java major version so mods declaring `"depends": { "java": ">=21" }` are validated accurately
            if (services.java) {
              const instJavaPath = state.all[instanceId]?.java
              const javaState = await services.java.getJavaState().catch(() => ({ all: [] as JavaRecord[] }))
              const matchedJava = instJavaPath
                ? javaState.all.find((j) => j.path === instJavaPath && j.valid !== false)
                : javaState.all.find((j) => j.valid !== false)
              if (matchedJava?.majorVersion) {
                provideRuntime.java = String(matchedJava.majorVersion)
              }
            }

            const targets: Array<ModLoaderCheckTarget & { resource: ModResourceLike }> = []
            const byModId: Record<string, Array<{ fileName: string }>> = {}

            for (const item of installed) {
              const resource = { metadata: item.metadata } as ModResourceLike
              const provides = getModProvides(resource)
              const primaryModId = Object.keys(provides)[0] ?? item.fileName
              const modLoaders = [
                resource.metadata.fabric ? 'fabric' : '',
                resource.metadata.forge ? 'forge' : '',
                resource.metadata.neoforge ? 'neoforge' : '',
                resource.metadata.quilt ? 'quilt' : '',
                resource.metadata.liteloader ? 'liteloader' : '',
              ].filter(Boolean)

              if (item.enabled) {
                Object.assign(provideRuntime, provides)
                if (primaryModId) {
                  byModId[primaryModId] ??= []
                  byModId[primaryModId].push({ fileName: item.fileName })
                }
              }

              targets.push({
                enabled: item.enabled,
                modLoaders,
                modId: primaryModId,
                fileName: item.fileName,
                resource,
              })
            }

            const compatibility: Record<string, CompatibleDetail[]> = {}
            for (const target of targets) {
              if (!target.enabled) continue
              const depsByLoader = getModDependencies(target.resource)
              const relevantDeps = allowedLoaders.length > 0
                ? allowedLoaders.flatMap((loader) => depsByLoader[loader] ?? [])
                : Object.values(depsByLoader).flat()
              if (relevantDeps.length > 0) {
                compatibility[target.modId] = getModsCompatiblity(relevantDeps, provideRuntime)
              }
            }

            const conflicted: Record<string, Array<{ fileName: string }>> = {}
            for (const [modId, files] of Object.entries(byModId)) {
              if (files.length > 1) {
                conflicted[modId] = files
              }
            }

            const loaderIncompatibilities = getModLoaderIncompatibilities(targets, allowedLoaders)
            const diagnosis = createAgentModDiagnosis(
              targets,
              compatibility,
              conflicted,
              false,
              loaderIncompatibilities,
            )
            return {
              status: diagnosis.status as 'compatible' | 'issues' | 'pending',
              checkedMods: diagnosis.checkedMods,
              incompatibilities: diagnosis.incompatibilities,
              loaderIncompatibilities: diagnosis.loaderIncompatibilities,
              duplicates: diagnosis.duplicates,
              guidance: getAgentModCompatibilityGuidance(diagnosis),
            }
          },
        }
      : {}),
    ...(services.java
      ? {
          async listJava() {
            const state = await services.java!.getJavaState()
            return (state.all ?? []).map((java) => ({
              path: java.path,
              version: java.version,
              majorVersion: java.majorVersion,
              valid: java.valid,
            }))
          },
        }
      : {}),
    ...(services.resourcePacks
      ? {
          async listResourcePacks(instanceId) {
            const state = await services.resourcePacks!.watch(instanceId)
            const gameOptions = await services.options?.getGameOptions(instanceId).catch(() => undefined)
            const activePacks = Array.isArray(gameOptions?.resourcePacks)
              ? new Set(gameOptions.resourcePacks)
              : undefined
            return (state.files ?? []).map((file) => {
              const name = file.name ?? file.fileName
              const enabled = activePacks
                ? activePacks.has(`file/${file.fileName}`) ||
                  activePacks.has(file.fileName) ||
                  activePacks.has(`file/${name}`)
                : undefined
              return {
                fileName: file.fileName,
                name,
                path: file.path,
                ...(enabled !== undefined ? { enabled } : {}),
              }
            })
          },
        }
      : {}),
    ...(services.shaderPacks
      ? {
          async listShaderPacks(instanceId) {
            const state = await services.shaderPacks!.watch(instanceId)
            let activeShader: string | undefined
            if (services.options) {
              const [optifine, iris, oculus] = await Promise.all([
                services.options.getShaderOptions(instanceId).catch(() => undefined),
                services.options.getIrisShaderOptions?.(instanceId).catch(() => undefined),
                services.options.getOculusShaderOptions?.(instanceId).catch(() => undefined),
              ])
              const candidate = (value?: string) => {
                const trimmed = value?.trim()
                if (!trimmed || trimmed === '(internal)' || trimmed === 'OFF') return undefined
                return trimmed
              }
              const irisActive = iris?.enableShaders !== 'false' ? candidate(iris?.shaderPack) : undefined
              const oculusActive = oculus?.enableShaders !== 'false' ? candidate(oculus?.shaderPack) : undefined
              const optifineActive = candidate(optifine?.shaderPack)
              activeShader = irisActive ?? oculusActive ?? optifineActive
            }
            return (state.files ?? []).map((file) => {
              const name = file.name ?? file.fileName
              const enabled = services.options
                ? Boolean(activeShader && (activeShader === file.fileName || activeShader === name))
                : undefined
              return {
                fileName: file.fileName,
                name,
                path: file.path,
                ...(enabled !== undefined ? { enabled } : {}),
              }
            })
          },
        }
      : {}),
    ...(services.saves
      ? {
          async listSaves(instanceId) {
            const saves = await services.saves!.getInstanceSaves(instanceId)
            return saves.map((save) => ({
              name: save.name,
              path: save.path,
              ...(save.mode !== undefined ? { mode: save.mode } : {}),
              ...(save.cheat !== undefined ? { cheat: save.cheat } : {}),
              ...(save.gameVersion !== undefined ? { gameVersion: save.gameVersion } : {}),
              ...(save.lastPlayed !== undefined ? { lastPlayed: save.lastPlayed } : {}),
            }))
          },
        }
      : {}),
    ...(services.theme
      ? {
          async getCustomCss() {
            const css = await services.theme!.getCustomCss()
            const theme = await services.theme!.getCurrentTheme?.()
            const enabled = Boolean(theme?.settings?.customCssEnabled)
            return { css, enabled }
          },
          async setCustomCss(input) {
            if (typeof input.css === 'string') {
              await services.theme!.setCustomCss(input.css)
            }
            if (typeof input.enabled === 'boolean' && services.theme!.getCurrentTheme && services.theme!.setCurrentTheme) {
              const current = (await services.theme!.getCurrentTheme()) ?? {}
              const settings = { ...current.settings, customCssEnabled: input.enabled }
              await services.theme!.setCurrentTheme({ ...current, settings })
            }
            const css = await services.theme!.getCustomCss()
            const theme = await services.theme!.getCurrentTheme?.()
            const enabled =
              typeof input.enabled === 'boolean'
                ? input.enabled
                : Boolean(theme?.settings?.customCssEnabled)
            return { css, enabled }
          },
        }
      : {}),
    async toggleResource(input) {
      const { instanceId, kind, action } = input
      const requestedNames = Array.from(
        new Set(
          [...(input.names ?? []), ...(input.name ? [input.name] : [])]
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      )
      if (requestedNames.length === 0) {
        throw Object.assign(new Error('resource_toggle requires `name` or non-empty `names`'), {
          code: 'validation',
          retryable: true,
        })
      }
      const isBatch = Boolean(input.names && input.names.length > 0) || requestedNames.length > 1

      if (kind === 'mod') {
        if (!services.mods?.watch) {
          throw Object.assign(new Error('Mod management is not available in this process'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        const state = await services.mods.watch(instanceId)
        const matched: Array<{ fileName: string; path: string; hash?: string; size?: number }> = []
        const seenPaths = new Set<string>()
        const notFound: string[] = []
        for (const req of requestedNames) {
          const target = matchResourceEntry(state.files ?? [], req)
          if (!target) {
            notFound.push(req)
            continue
          }
          if (!seenPaths.has(target.path)) {
            seenPaths.add(target.path)
            matched.push(target)
          }
        }
        if (matched.length === 0) {
          throw Object.assign(new Error(`Mod not found: ${requestedNames.join(', ')}`), {
            code: 'not_found',
            retryable: false,
          })
        }
        if (action === 'enable') {
          if (!services.mods.enable) {
            throw Object.assign(new Error('Mod enable is not available in this process'), {
              code: 'unavailable',
              retryable: false,
            })
          }
          await services.mods.enable({ path: instanceId, files: matched.map((m) => m.path) })
          if (!isBatch) {
            return { ok: true, kind, action, fileName: matched[0]!.fileName, path: matched[0]!.path }
          }
          return {
            ok: true,
            kind,
            action,
            count: matched.length,
            toggled: matched.map((m) => ({ fileName: m.fileName, path: m.path })),
            ...(notFound.length > 0 ? { notFound } : {}),
          }
        }
        if (action === 'disable') {
          if (!services.mods.disable) {
            throw Object.assign(new Error('Mod disable is not available in this process'), {
              code: 'unavailable',
              retryable: false,
            })
          }
          await services.mods.disable({ path: instanceId, files: matched.map((m) => m.path) })
          if (!isBatch) {
            return { ok: true, kind, action, fileName: matched[0]!.fileName, path: matched[0]!.path }
          }
          return {
            ok: true,
            kind,
            action,
            count: matched.length,
            toggled: matched.map((m) => ({ fileName: m.fileName, path: m.path })),
            ...(notFound.length > 0 ? { notFound } : {}),
          }
        }
        const oldFiles = matched.map((target) => ({
          path: `mods/${target.fileName}`,
          hashes: target.hash ? { sha1: target.hash } : {},
          size: target.size ?? 0,
        }))
        await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles,
          files: [],
        })
        if (!isBatch) {
          return {
            ok: true,
            kind,
            action,
            fileName: matched[0]!.fileName,
            path: oldFiles[0]!.path,
            stagedRemoval: true,
          }
        }
        return {
          ok: true,
          kind,
          action,
          count: matched.length,
          stagedRemoval: true,
          toggled: matched.map((m) => ({ fileName: m.fileName, path: `mods/${m.fileName}` })),
          ...(notFound.length > 0 ? { notFound } : {}),
        }
      }

      const name = requestedNames[0]!

      if (kind === 'resourcepack') {
        if (!services.resourcePacks) {
          throw Object.assign(new Error('Resource pack management is not available in this process'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        const state = await services.resourcePacks.watch(instanceId)
        const target = matchResourceEntry(state.files ?? [], name)
        if (!target) {
          throw Object.assign(new Error(`Resource pack not found: ${name}`), {
            code: 'not_found',
            retryable: false,
          })
        }
        const entryId = `file/${target.fileName}`
        if (action === 'enable' || action === 'disable') {
          if (!services.options?.editGameSetting) {
            throw Object.assign(new Error('Game options editing is not available in this process'), {
              code: 'unavailable',
              retryable: false,
            })
          }
          const gameOptions = await services.options.getGameOptions(instanceId).catch(() => ({ resourcePacks: [] as string[] }))
          const current = Array.isArray(gameOptions.resourcePacks) ? [...gameOptions.resourcePacks] : []
          const filtered = current.filter(
            (item) => item !== entryId && item !== target.fileName && item !== `file/${target.name ?? target.fileName}`,
          )
          const next = action === 'enable' ? [...filtered, entryId] : filtered
          await services.options.editGameSetting({ instancePath: instanceId, resourcePacks: next })
          return { ok: true, kind, action, fileName: target.fileName, path: target.path }
        }
        const relPath = `resourcepacks/${target.fileName}`
        await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles: [
            {
              path: relPath,
              hashes: target.hash ? { sha1: target.hash } : {},
              size: target.size ?? 0,
            },
          ],
          files: [],
        })
        if (services.options?.editGameSetting) {
          const gameOptions = await services.options.getGameOptions(instanceId).catch(() => ({ resourcePacks: [] as string[] }))
          const current = Array.isArray(gameOptions.resourcePacks) ? gameOptions.resourcePacks : []
          const next = current.filter(
            (item) => item !== entryId && item !== target.fileName && item !== `file/${target.name ?? target.fileName}`,
          )
          if (next.length !== current.length) {
            await services.options.editGameSetting({ instancePath: instanceId, resourcePacks: next })
          }
        }
        return { ok: true, kind, action, fileName: target.fileName, path: relPath, stagedRemoval: true }
      }

      // shaderpack
      if (!services.shaderPacks) {
        throw Object.assign(new Error('Shader pack management is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const state = await services.shaderPacks.watch(instanceId)
      const target = matchResourceEntry(state.files ?? [], name)
      if (!target && action !== 'disable') {
        throw Object.assign(new Error(`Shader pack not found: ${name}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      if (action === 'remove') {
        const relPath = `shaderpacks/${target!.fileName}`
        await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles: [
            {
              path: relPath,
              hashes: target!.hash ? { sha1: target!.hash } : {},
              size: target!.size ?? 0,
            },
          ],
          files: [],
        })
        return { ok: true, kind, action, fileName: target!.fileName, path: relPath, stagedRemoval: true }
      }
      if (!services.options) {
        throw Object.assign(new Error('Shader options editing is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const installedMods = (await services.mods?.getInstalledMods?.(instanceId).catch(() => [])) ?? []
      const hasIrisMod = installedMods.some((m) => m.enabled && /iris/i.test(m.fileName))
      const hasOculusMod = installedMods.some((m) => m.enabled && /oculus/i.test(m.fileName))
      const [irisOpts, oculusOpts] = await Promise.all([
        services.options.getIrisShaderOptions?.(instanceId).catch(() => ({})) ?? {},
        services.options.getOculusShaderOptions?.(instanceId).catch(() => ({})) ?? {},
      ])
      const shaderPackValue = action === 'enable' ? target!.fileName : ''
      if ((hasIrisMod || Object.keys(irisOpts ?? {}).length > 0) && services.options.editIrisShaderOptions) {
        await services.options.editIrisShaderOptions({ instancePath: instanceId, shaderPack: shaderPackValue })
      } else if ((hasOculusMod || Object.keys(oculusOpts ?? {}).length > 0) && services.options.editOculusShaderOptions) {
        await services.options.editOculusShaderOptions({ instancePath: instanceId, shaderPack: shaderPackValue })
      } else if (services.options.editShaderOptions) {
        await services.options.editShaderOptions({ instancePath: instanceId, shaderPack: shaderPackValue })
      } else {
        throw Object.assign(new Error('Shader options editing is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      return {
        ok: true,
        kind,
        action,
        ...(target ? { fileName: target.fileName, path: target.path } : {}),
      }
    },
    async getSystemInfo() {
      if (services.system) {
        return services.system.getSystemInfo()
      }
      return fallbackSystemInfo()
    },
    ...(services.instances.duplicateInstance
      ? {
          async duplicateInstance(id: ReturnType<typeof asInstanceId>) {
            const duplicated = await services.instances.duplicateInstance!(id)
            return { instanceId: asInstanceId(duplicated), from: id }
          },
        }
      : {}),
    ...(services.versionMetadata
      ? {
          async getVersionMetadata(input: {
            kind: 'minecraft' | 'fabric' | 'forge' | 'quilt' | 'neoforge'
            instanceId?: ReturnType<typeof asInstanceId>
            minecraft?: string
            type?: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
            includeSnapshots?: boolean
            refresh?: boolean
            limit?: number
          }) {
            const limit = Math.min(Math.max(input.limit ?? 20, 1), 200)
            const vm = services.versionMetadata!
            const force = input.refresh === true ? true : undefined
            let minecraft = input.minecraft
            if (!minecraft && input.instanceId) {
              const ctx = await marketContext(services, input.instanceId)
              if (ctx.minecraft) minecraft = ctx.minecraft
            }
            if (input.kind === 'minecraft') {
              const data = await vm.getMinecraftVersions(force)
              const filtered = input.type
                ? data.versions.filter((v) => v.type === input.type)
                : input.includeSnapshots
                  ? data.versions
                  : data.versions.filter((v) => v.type === 'release')
              return {
                kind: 'minecraft' as const,
                latest: input.type === 'snapshot' || (!input.type && input.includeSnapshots)
                  ? data.latest.snapshot
                  : data.latest.release,
                versions: filtered.slice(0, limit).map((v) => ({
                  id: v.id,
                  type: v.type,
                  releaseTime: v.releaseTime,
                })),
              }
            }
            if (input.kind === 'fabric') {
              const data = await vm.getFabricVersions(force)
              const versions = data.loaderVersions.slice(0, limit).map((v) => ({
                id: v.version,
                stable: v.stable,
              }))
              return {
                kind: 'fabric' as const,
                latest: data.loaderVersions.find((v) => v.stable)?.version ?? data.loaderVersions[0]?.version,
                versions,
              }
            }
            if (input.kind === 'quilt') {
              const data = await vm.getQuiltVersions(force)
              const versions = data.loaderVersions.slice(0, limit).map((v) => ({
                id: v.version,
                stable: v.stable,
              }))
              return {
                kind: 'quilt' as const,
                latest: data.loaderVersions.find((v) => v.stable)?.version ?? data.loaderVersions[0]?.version,
                versions,
              }
            }
            if (input.kind === 'forge') {
              if (!minecraft) {
                throw Object.assign(new Error('minecraft version is required when kind is "forge".'), {
                  code: 'validation',
                  retryable: true,
                })
              }
              const list = await vm.getForgeVersions(minecraft, force)
              const latest =
                list.find((v) => v.type === 'recommended')?.version ??
                list.find((v) => v.type === 'latest')?.version ??
                list[0]?.version
              return {
                kind: 'forge' as const,
                latest,
                versions: list.slice(0, limit).map((v) => ({
                  id: v.version,
                  type: v.type,
                  releaseTime: v.date,
                })),
              }
            }
            // neoforge
            if (!minecraft) {
              throw Object.assign(new Error('minecraft version is required when kind is "neoforge".'), {
                code: 'validation',
                retryable: true,
              })
            }
            const list = await vm.getNeoForgedVersions(minecraft, force)
            // NeoForge catalog is oldest-first, so newest is at the end
            const reversed = [...list].reverse()
            return {
              kind: 'neoforge' as const,
              latest: reversed[0],
              versions: reversed.slice(0, limit).map((id) => ({ id })),
            }
          },
        }
      : {}),
    ...(services.localVersions
      ? {
          async listLocalVersions() {
            const state = await services.localVersions!.getLocalVersions()
            return (state.local ?? []).map((v) => ({
              id: v.id,
              minecraft: v.minecraft,
              ...(v.forge ? { forge: v.forge } : {}),
              ...(v.fabric ? { fabric: v.fabric } : {}),
              ...(v.quilt ? { quilt: v.quilt } : {}),
              ...(v.neoForged ? { neoForged: v.neoForged } : {}),
            }))
          },
        }
      : {}),
    ...(services.logs.listLaunches
      ? {
          async listLaunches(instanceId: ReturnType<typeof asInstanceId>) {
            const records = await services.logs.listLaunches!(instanceId)
            return records.map((r) => {
              let evidenceFiles = r.evidenceFiles
              if (!evidenceFiles && r.evidence) {
                evidenceFiles = []
                if (r.evidence.gameLog === 'available') evidenceFiles.push('game.log')
                if (r.evidence.debugLog === 'available') evidenceFiles.push('debug.log')
                if (r.evidence.crashReport === 'available') evidenceFiles.push('crash-report.txt')
                if (r.evidence.launcherOutput === 'available') evidenceFiles.push('launcher-output.log')
              }
              return {
                launchId: r.launchId,
                side: r.side,
                version: r.version,
                state: r.state,
                ...(typeof r.exitCode === 'number' ? { exitCode: r.exitCode } : {}),
                startedAt: r.startedAt,
                ...(typeof r.endedAt === 'number' ? { endedAt: r.endedAt } : {}),
                evidenceFiles: evidenceFiles ?? [],
              }
            })
          },
        }
      : {}),
    ...(services.logs.getLaunchEvidence
      ? {
          async readLaunchEvidence(input: {
            instanceId: ReturnType<typeof asInstanceId>
            launchId: string
            evidence: 'game.log' | 'debug.log' | 'crash-report.txt' | 'launcher-output.log'
            tailLines?: number
          }) {
            let launchId = input.launchId
            if (launchId === 'latest') {
              if (!services.logs.listLaunches) {
                throw Object.assign(new Error('Launch history listing is not available to resolve "latest"'), {
                  code: 'unavailable',
                  retryable: false,
                })
              }
              const launches = await services.logs.listLaunches(input.instanceId)
              if (!launches.length) {
                throw Object.assign(new Error('No launch history found for this instance'), {
                  code: 'not_found',
                  retryable: false,
                })
              }
              launchId = launches[0].launchId
            }
            const content = await services.logs.getLaunchEvidence!(input.instanceId, launchId, input.evidence)
            if (!content) {
              throw Object.assign(
                new Error(`Evidence "${input.evidence}" not found for launch "${launchId}"`),
                { code: 'not_found', retryable: false },
              )
            }
            const limit = Math.min(Math.max(input.tailLines ?? 200, 1), 2000)
            const allLines = content.split(/\r?\n/)
            const truncated = allLines.length > limit
            const lines = truncated ? allLines.slice(-limit) : allLines
            return {
              launchId,
              evidence: input.evidence,
              lines,
              truncated,
              returned: lines.length,
            }
          },
        }
      : {}),
    ...(services.saves?.importSave
      ? {
          async importWorld(input: {
            instanceId: ReturnType<typeof asInstanceId>
            path: string
            name?: string
          }) {
            const path = await services.saves!.importSave!({
              instancePath: input.instanceId,
              path: input.path,
              ...(input.name ? { saveName: input.name } : {}),
            })
            return { path }
          },
        }
      : {}),
    ...(services.saves?.exportSave
      ? {
          async exportWorld(input: {
            instanceId: ReturnType<typeof asInstanceId>
            world: string
            destination: string
            zip?: boolean
          }) {
            const zip = input.zip ?? true
            await services.saves!.exportSave!({
              instancePath: input.instanceId,
              saveName: input.world,
              destination: input.destination,
              zip,
            })
            return { destination: input.destination, zip }
          },
        }
      : {}),
    ...(services.saves?.cloneSave
      ? {
          async cloneWorld(input: {
            instanceId: ReturnType<typeof asInstanceId>
            world: string
            name?: string
            destinationInstanceId?: ReturnType<typeof asInstanceId>
          }) {
            const destinationInstanceId = input.destinationInstanceId ?? input.instanceId
            const resolvedName =
              input.name ?? (destinationInstanceId === input.instanceId ? `${input.world} (copy)` : undefined)
            await services.saves!.cloneSave!({
              srcInstancePath: input.instanceId,
              destInstancePath: destinationInstanceId,
              saveName: input.world,
              newSaveName: resolvedName,
            })
            return {
              world: input.world,
              ...(resolvedName ? { name: resolvedName } : {}),
              destinationInstanceId,
            }
          },
        }
      : {}),

    // Allowlisted HTTP fetch & VFS removal
    async httpFetch(input: HttpFetchInput & { signal?: AbortSignal }) {
      const { signal, ...request } = input
      return executeAllowedHttpFetch(request, {
        ...services.httpFetch,
        getCurseforgeApiKey:
          services.httpFetch?.getCurseforgeApiKey ??
          (() => process.env.CURSEFORGE_API_KEY),
        signal,
      })
    },

    async vfsRm(input: {
      instanceId?: string
      path: string
      changesRoot: string
      forbiddenRoots?: readonly string[]
      signal?: AbortSignal
    }) {
      const state = await services.instances.getSharedInstancesState()
      const resolvedPath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!resolvedPath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const instanceId = asInstanceId(resolvedPath)
      const normalized = input.path.replace(/^\/+/, "").replace(/\\/g, "/")
      const parts = normalized.split("/").filter(Boolean)
      if (parts.length < 2) {
        throw Object.assign(new Error(`Invalid removal path: ${input.path}`), {
          code: "validation",
          retryable: true,
        })
      }
      const [root, ...rest] = parts
      const targetName = rest.join("/")

      if (root === "mods" || root === "resourcepacks" || root === "shaderpacks") {
        if (rest.length !== 1) {
          throw Object.assign(new Error(`Path under ${root}/ must be a single file name: ${input.path}`), {
            code: "validation",
            retryable: true,
          })
        }
        const fileName = rest[0]!
        let files: Array<{ fileName: string; name?: string; path: string; hash?: string; size?: number }> = []
        if (root === "mods") {
          if (!services.mods?.watch) {
            throw Object.assign(new Error("Mod management is not available in this process"), {
              code: "unavailable",
              retryable: false,
            })
          }
          files = (await services.mods.watch(instanceId)).files ?? []
        } else if (root === "resourcepacks") {
          if (!services.resourcePacks) {
            throw Object.assign(new Error("Resource pack management is not available in this process"), {
              code: "unavailable",
              retryable: false,
            })
          }
          files = (await services.resourcePacks.watch(instanceId)).files ?? []
        } else {
          if (!services.shaderPacks) {
            throw Object.assign(new Error("Shader pack management is not available in this process"), {
              code: "unavailable",
              retryable: false,
            })
          }
          files = (await services.shaderPacks.watch(instanceId)).files ?? []
        }
        const target = matchResourceEntry(files, fileName)
        if (!target) {
          throw Object.assign(new Error(`Installed file not found: ${normalized}`), {
            code: "not_found",
            retryable: false,
          })
        }
        const relPath = `${root}/${target.fileName}`
        const manifest = await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles: [
            {
              path: relPath,
              hashes: target.hash ? { sha1: target.hash } : {},
              size: target.size ?? 0,
            },
          ],
          files: [],
        })
        return {
          staged: true,
          removed: relPath,
          manifest,
          guidance: STAGED_INSTALL_GUIDANCE,
        }
      }

      if (root === "saves") {
        if (rest.length !== 1) {
          throw Object.assign(new Error(`Save removal path must be saves/<name>: ${input.path}`), {
            code: "validation",
            retryable: true,
          })
        }
        if (!services.saves?.deleteSave) {
          throw Object.assign(new Error("World deletion is not available in this process"), {
            code: "unavailable",
            retryable: false,
          })
        }
        await services.saves.deleteSave({ saveName: rest[0]!, instancePath: instanceId })
        return { deleted: true, path: `saves/${rest[0]!}` }
      }

      if (root === "logs") {
        if (rest.length !== 1) {
          throw Object.assign(new Error(`Log removal path must be logs/<name>: ${input.path}`), {
            code: "validation",
            retryable: true,
          })
        }
        if (!services.logs.removeLog) {
          throw Object.assign(new Error("Log deletion is not available in this process"), {
            code: "unavailable",
            retryable: false,
          })
        }
        await services.logs.removeLog(instanceId, rest[0]!)
        return { deleted: true, path: `logs/${rest[0]!}` }
      }

      if (root === "crash-reports") {
        if (rest.length !== 1) {
          throw Object.assign(new Error(`Crash report removal path must be crash-reports/<name>: ${input.path}`), {
            code: "validation",
            retryable: true,
          })
        }
        if (!services.logs.removeCrashReport) {
          throw Object.assign(new Error("Crash report deletion is not available in this process"), {
            code: "unavailable",
            retryable: false,
          })
        }
        await services.logs.removeCrashReport(instanceId, rest[0]!)
        return { deleted: true, path: `crash-reports/${rest[0]!}` }
      }

      const DIRECT_DELETE_ROOTS = new Set(["config", "kubejs", "defaultconfigs", "scripts", "datapacks", "server"])
      if (!DIRECT_DELETE_ROOTS.has(root!)) {
        throw Object.assign(
          new Error(`Refusing to remove path outside allowlisted roots (${input.path})`),
          { code: "denied", retryable: false },
        )
      }

      const vpath = asVirtualPath(`${root}/${targetName}`)
      const isBinaryAsset = /\.(?:jar|zip|png|jpe?g|gif|webp|ogg|wav|mp3|mca|dat|nbt|gz|tar|class|so|dll|dylib|exe|bin)$/i.test(targetName)
      if (isBinaryAsset) {
        const deletedBin = await deleteBinaryOrLargeVirtualFile({
          instanceRoot: instanceId,
          instanceId,
          virtualPath: vpath,
          changesRoot: input.changesRoot,
          forbiddenRoots: input.forbiddenRoots,
          signal: input.signal,
        })
        if (!deletedBin.ok) {
          throw Object.assign(new Error(deletedBin.error.message), {
            code: deletedBin.error.code,
            retryable: deletedBin.error.retryable,
          })
        }
        return {
          deleted: true,
          path: deletedBin.data.path,
        }
      }
      const current = await readVirtualFile({
        instanceRoot: instanceId,
        instanceId,
        virtualPath: vpath,
        changesRoot: input.changesRoot,
        forbiddenRoots: input.forbiddenRoots,
        signal: input.signal,
      })
      if (!current.ok) {
        if (current.error.code === 'too_large') {
          const deletedLarge = await deleteBinaryOrLargeVirtualFile({
            instanceRoot: instanceId,
            instanceId,
            virtualPath: vpath,
            changesRoot: input.changesRoot,
            forbiddenRoots: input.forbiddenRoots,
            signal: input.signal,
          })
          if (!deletedLarge.ok) {
            throw Object.assign(new Error(deletedLarge.error.message), {
              code: deletedLarge.error.code,
              retryable: deletedLarge.error.retryable,
            })
          }
          return {
            deleted: true,
            path: deletedLarge.data.path,
          }
        }
        throw Object.assign(new Error(current.error.message), {
          code: current.error.code,
          retryable: current.error.retryable,
        })
      }
      const deleted = await deleteVirtualFile(
        {
          instanceRoot: instanceId,
          instanceId,
          virtualPath: vpath,
          changesRoot: input.changesRoot,
          forbiddenRoots: input.forbiddenRoots,
          signal: input.signal,
        },
        current.data.hash,
      )
      if (!deleted.ok) {
        throw Object.assign(new Error(deleted.error.message), {
          code: deleted.error.code,
          retryable: deleted.error.retryable,
        })
      }
      return {
        deleted: true,
        path: deleted.data.path,
        changeId: deleted.data.changeId,
      }
    },

    // Local versions / world / game
    ...(services.localVersions
      ? {
          async refreshVersion(input: { id?: string; side?: 'client' | 'server' }) {
            const side = input.side ?? 'client'
            if (!input.id) {
              if (!services.localVersions!.refreshVersions) throw Object.assign(new Error('Version refresh not available'), { code: 'unavailable', retryable: false })
              await services.localVersions!.refreshVersions(true)
            } else if (side === 'server') {
              if (!services.localVersions!.refreshServerVersion) throw Object.assign(new Error('Server version refresh not available'), { code: 'unavailable', retryable: false })
              await services.localVersions!.refreshServerVersion(input.id)
            } else {
              if (!services.localVersions!.refreshVersion) throw Object.assign(new Error('Client version refresh not available'), { code: 'unavailable', retryable: false })
              await services.localVersions!.refreshVersion(input.id)
            }
            const state = await services.localVersions!.getLocalVersions()
            const count = side === 'server' ? (state.server?.length ?? 0) : state.local.length
            return { ok: true as const, kind: side, refreshed: input.id ?? 'all', count }
          },
          async deleteVersion(input: { id: string }) {
            if (!services.localVersions!.deleteVersion) throw Object.assign(new Error('Version delete not available'), { code: 'unavailable', retryable: false })
            const state = await services.localVersions!.getLocalVersions()
            if (!state.local.some((v) => v.id === input.id)) {
              throw Object.assign(new Error(`Local client version not found: ${input.id}`), {
                code: 'not_found',
                retryable: false,
              })
            }
            await services.localVersions!.deleteVersion(input.id)
            return { ok: true as const, deleted: input.id }
          },
          async openVersion(input: { id?: string }) {
            if (input.id) {
              if (!services.localVersions!.showVersionDirectory) throw Object.assign(new Error('Open version directory not available'), { code: 'unavailable', retryable: false })
              const ok = await services.localVersions!.showVersionDirectory(input.id)
              return { ok, version: input.id }
            }
            if (!services.localVersions!.showVersionsDirectory) throw Object.assign(new Error('Open versions directory not available'), { code: 'unavailable', retryable: false })
            const ok = await services.localVersions!.showVersionsDirectory()
            return { ok, version: null }
          },
        }
      : {}),

    ...(services.saves?.linkSaveAsServerWorld
      ? {
          async linkServerWorld(input: { instanceId?: ReturnType<typeof asInstanceId>; saveName: string }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const saves = await services.saves!.getInstanceSaves(instancePath)
            const found = saves.find((s) => s.name === input.saveName || s.path === input.saveName)
            if (!found) {
              throw Object.assign(new Error(`World not found: ${input.saveName}`), {
                code: 'not_found',
                retryable: false,
              })
            }
            await services.saves!.linkSaveAsServerWorld!({ instancePath, saveName: found.name })
            return { ok: true as const, linked: found.name }
          },
        }
      : {}),

    async waitForGame(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      pid?: number
      waitFor?: 'exit' | 'ready'
      timeoutMs?: number
      signal?: AbortSignal
    }) {
      const started = Date.now()
      const waitFor = input.waitFor ?? 'exit'
      if (input.pid === undefined) {
        if (input.timeoutMs === undefined) {
          throw Object.assign(new Error('A timeout is required when no game process is provided'), {
            code: 'validation',
            retryable: true,
          })
        }
        await new Promise<void>((resolve, reject) => {
          if (input.signal?.aborted) {
            reject(cancelled())
            return
          }
          const onAbort = () => {
            clearTimeout(timer)
            reject(cancelled())
          }
          const timer = setTimeout(() => {
            input.signal?.removeEventListener('abort', onAbort)
            resolve()
          }, input.timeoutMs)
          input.signal?.addEventListener('abort', onAbort, { once: true })
        })
        return { ok: true, waitedSeconds: input.timeoutMs / 1000 }
      }

      const pid = input.pid
      let resolveExit!: (payload: {
        pid: number
        launchId?: string
        code?: number
        signal?: string
        crashReport?: string
        crashReportLocation?: string
        errorLog?: string
      }) => void
      const exitPromise = new Promise<{
        pid: number
        launchId?: string
        code?: number
        signal?: string
        crashReport?: string
        crashReportLocation?: string
        errorLog?: string
      }>((resolve) => {
        resolveExit = resolve
      })
      const onExit = (payload: {
        pid: number
        launchId?: string
        code?: number
        signal?: string
        crashReport?: string
        crashReportLocation?: string
        errorLog?: string
      }) => {
        if (payload.pid === pid) resolveExit(payload)
      }

      let resolveReady!: (payload: { pid: number; launchId?: string }) => void
      const readyPromise = new Promise<{ pid: number; launchId?: string }>((resolve) => {
        resolveReady = resolve
      })
      const onReady = (payload: { pid: number; launchId?: string }) => {
        if (payload.pid === pid) resolveReady(payload)
      }

      services.processes.on?.('minecraft-exit', onExit)
      if (waitFor === 'ready') {
        services.processes.on?.('minecraft-window-ready', onReady)
      }
      let timer: ReturnType<typeof setTimeout> | undefined
      let onAbort: (() => void) | undefined
      try {
        const proc = services.processes.getGameProcess
          ? await services.processes.getGameProcess(pid)
          : (await services.processes.getGameProcesses()).find((p) => p.pid === pid)
        if (!proc || (input.instanceId && proc.options.gameDirectory !== input.instanceId)) {
          return {
            ok: true,
            gameProcess: pid,
            pid,
            exited: true,
            found: false,
            elapsedMs: Date.now() - started,
          }
        }
        if (waitFor === 'ready' && proc.ready) {
          return {
            ok: true,
            status: 'ready',
            ready: true,
            gameProcess: pid,
            pid,
            launchId: proc.launchId,
            exited: false,
            elapsedMs: Date.now() - started,
          }
        }
        const gameDir = proc.options.gameDirectory
        const racers: Array<Promise<Record<string, unknown>>> = [
          exitPromise.then(async (ev) => {
            const crashed = (typeof ev.code === 'number' && ev.code !== 0) || Boolean(ev.crashReport)
            let analysis: Record<string, unknown> | undefined
            if (crashed && gameDir) {
              const latestLog = await readTailLinesFromFile(join(gameDir, 'logs', 'latest.log'), 120, 64 * 1024).catch(
                () => undefined,
              )
              const crashFiles = await listLocalServerCrashFiles(gameDir).catch(() => ({
                crashReports: [],
                hsErrLogs: [],
              }))
              const crashText =
                ev.crashReport ||
                (crashFiles.crashReports[0]
                  ? (await readTailLinesFromFile(crashFiles.crashReports[0].path, 250, 24 * 1024).catch(() => undefined))?.lines.join('\n')
                  : undefined)
              const hsErrText = crashFiles.hsErrLogs[0]
                ? (await readTailLinesFromFile(crashFiles.hsErrLogs[0].path, 150, 16 * 1024).catch(() => undefined))?.lines.join('\n')
                : undefined
              analysis = analyzeClientCrashEvidence({
                crashReportText: crashText,
                crashReportName: crashFiles.crashReports[0]?.name,
                hsErrText,
                latestLogText: latestLog?.lines.join('\n'),
                launcherOutputText: ev.errorLog,
                exitCode: ev.code,
                signal: ev.signal,
              }) as unknown as Record<string, unknown>
            }
            return {
              ok: true,
              status: crashed ? 'crashed' : 'exited',
              ready: false,
              gameProcess: pid,
              pid,
              launchId: ev.launchId ?? proc.launchId,
              exited: true,
              code: ev.code,
              signal: ev.signal,
              ...(ev.crashReportLocation ? { crashReportLocation: ev.crashReportLocation } : {}),
              ...(ev.crashReport ? { crashReport: ev.crashReport.slice(0, 16 * 1024) } : {}),
              ...(analysis ? { analysis } : {}),
              elapsedMs: Date.now() - started,
            }
          }),
        ]
        if (waitFor === 'ready') {
          racers.push(
            readyPromise.then((ev) => ({
              ok: true,
              status: 'ready',
              ready: true,
              gameProcess: pid,
              pid,
              launchId: ev.launchId ?? proc.launchId,
              exited: false,
              elapsedMs: Date.now() - started,
            })),
          )
        }
        if (input.timeoutMs !== undefined) {
          racers.push(
            new Promise<Record<string, unknown>>((resolve) => {
              timer = setTimeout(async () => {
                const latestProc = services.processes.getGameProcess
                  ? await services.processes.getGameProcess(pid).catch(() => undefined)
                  : (await services.processes.getGameProcesses().catch(() => [])).find((p) => p.pid === pid)
                const isReadyDone = waitFor === 'ready' && Boolean(latestProc?.ready)
                resolve({
                  ok: true,
                  status: isReadyDone ? 'ready' : 'timeout',
                  ready: Boolean(latestProc?.ready),
                  gameProcess: pid,
                  pid,
                  launchId: proc.launchId,
                  exited: !latestProc,
                  timedOut: !isReadyDone,
                  elapsedMs: Date.now() - started,
                })
              }, input.timeoutMs)
            }),
          )
        }
        if (input.signal) {
          racers.push(
            new Promise<Record<string, unknown>>((_, reject) => {
              if (input.signal!.aborted) {
                reject(cancelled())
                return
              }
              onAbort = () => reject(cancelled())
              input.signal!.addEventListener('abort', onAbort, { once: true })
            }),
          )
        }
        return await Promise.race(racers)
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        if (onAbort && input.signal) input.signal.removeEventListener('abort', onAbort)
        services.processes.removeListener?.('minecraft-exit', onExit)
        if (waitFor === 'ready') {
          services.processes.removeListener?.('minecraft-window-ready', onReady)
        }
      }
    },

    async diagnoseClient(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      lines?: number
      crashReportName?: string
      launchId?: string
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const instance = state.all[instancePath]
      const lines = Math.max(20, Math.min(500, Math.floor(input.lines ?? 150)))

      // 1. Installed mods inspection (enabled + disabled count)
      const modsDir = join(instancePath, 'mods')
      const modEntries = await readdir(modsDir).catch(() => [] as string[])
      const enabledJars = modEntries.filter((f) => /\.jar$/i.test(f))
      const disabledJars = modEntries.filter((f) => /\.jar\.disabled$/i.test(f))
      const inspectedMods: InspectedServerMod[] = []
      for (const fileName of enabledJars.slice(0, 250)) {
        const inspected = await inspectModJar(join(modsDir, fileName)).catch(() => ({
          fileName,
          path: join(modsDir, fileName),
          clientOnlySuspect: false,
          clientOnlyReasons: [] as string[],
          mixins: [] as string[],
        }))
        inspectedMods.push(inspected)
      }

      // 2. Run mods_diagnose (includes breaks/conflicts/Quilt/NeoForge incompatible/Java)
      const modDiagnosis = this.diagnoseMods
        ? await this.diagnoseMods(asInstanceId(instancePath)).catch(() => undefined)
        : undefined

      // 3. Collect crash reports, hs_err, latest.log, debug.log, and recent client launch evidence
      const crashFiles = await listLocalServerCrashFiles(instancePath)
      const chosenCrash = input.crashReportName
        ? crashFiles.crashReports.find((r) => r.name === input.crashReportName) ?? crashFiles.crashReports[0]
        : crashFiles.crashReports[0]
      let crashReportText = chosenCrash
        ? (await readTailLinesFromFile(chosenCrash.path, 400, 32 * 1024).catch(() => undefined))?.lines.join('\n')
        : undefined
      const newestHsErr = crashFiles.hsErrLogs[0]
      const hsErrText = newestHsErr
        ? (await readTailLinesFromFile(newestHsErr.path, 200, 16 * 1024).catch(() => undefined))?.lines.join('\n')
        : undefined
      const latestLogRead = await readTailLinesFromFile(join(instancePath, 'logs', 'latest.log'), lines, 64 * 1024).catch(
        () => undefined,
      )
      const debugLogRead = await readTailLinesFromFile(join(instancePath, 'logs', 'debug.log'), lines, 64 * 1024).catch(
        () => undefined,
      )

      const recentLaunches = services.logs.listLaunches
        ? (await services.logs.listLaunches(instancePath).catch(() => [])).filter((l) => l.side !== 'server')
        : []
      const targetLaunch = input.launchId
        ? recentLaunches.find((l) => l.launchId === input.launchId) ?? recentLaunches[0]
        : recentLaunches[0]

      let launcherOutputText: string | undefined
      if (targetLaunch && services.logs.getLaunchEvidence) {
        if (!crashReportText) {
          crashReportText = await services.logs
            .getLaunchEvidence(instancePath, targetLaunch.launchId, 'crash-report.txt')
            .catch(() => undefined)
        }
        launcherOutputText = await services.logs
          .getLaunchEvidence(instancePath, targetLaunch.launchId, 'launcher-output.log')
          .catch(() => undefined)
      }

      const runningProcs = (await services.processes.getGameProcesses()).filter(
        (p) => p.options.gameDirectory === instancePath && p.side !== 'server',
      )

      const analysis = analyzeClientCrashEvidence({
        crashReportText,
        crashReportName: chosenCrash?.name ?? (targetLaunch ? `launches/${targetLaunch.launchId}/crash-report.txt` : undefined),
        hsErrText,
        latestLogText: latestLogRead?.lines.join('\n'),
        debugLogText: debugLogRead?.lines.join('\n'),
        launcherOutputText,
        exitCode: targetLaunch?.exitCode,
        installedMods: inspectedMods,
      })

      return {
        target: 'client',
        instancePath,
        runtime: instance?.runtime ?? {},
        running: runningProcs.length > 0,
        processes: runningProcs.map((p) => ({ pid: p.pid, launchId: p.launchId, ready: p.ready })),
        lastClientLaunch: targetLaunch
          ? {
              launchId: targetLaunch.launchId,
              state: targetLaunch.state,
              exitCode: targetLaunch.exitCode,
              startedAt: targetLaunch.startedAt,
              endedAt: targetLaunch.endedAt,
            }
          : undefined,
        modsSummary: {
          enabledCount: enabledJars.length,
          disabledCount: disabledJars.length,
          diagnosisStatus: modDiagnosis?.status,
          incompatibilities: modDiagnosis?.incompatibilities?.slice(0, 25) ?? [],
          loaderIncompatibilities: modDiagnosis?.loaderIncompatibilities?.slice(0, 25) ?? [],
          duplicates: modDiagnosis?.duplicates?.slice(0, 25) ?? [],
        },
        crashReports: crashFiles.crashReports.slice(0, 10).map((r) => ({
          name: r.name,
          sizeBytes: r.sizeBytes,
          updatedAt: new Date(r.mtimeMs).toISOString(),
        })),
        latestCrashReport: chosenCrash
          ? { name: chosenCrash.name, sizeBytes: chosenCrash.sizeBytes, content: crashReportText }
          : crashReportText
            ? { name: 'crash-report.txt', content: crashReportText }
            : undefined,
        hsErrLog: newestHsErr ? { name: newestHsErr.name, sizeBytes: newestHsErr.sizeBytes, content: hsErrText } : undefined,
        latestLogTail: latestLogRead?.lines ?? [],
        debugLogTail: debugLogRead?.lines?.slice(-60),
        launcherOutputTail: launcherOutputText ? launcherOutputText.split(/\r?\n/).slice(-40) : undefined,
        analysis,
      }
    },

    async searchClientLogs(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      source?: 'all' | 'latest' | 'debug' | 'crash_reports' | 'hs_err' | 'rotated'
      fileName?: string
      query?: string
      ignoreCase?: boolean
      contextLines?: number
      tailLines?: number
      limit?: number
      offset?: number
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const source = input.source ?? 'all'
      const tailLines = Math.max(1, Math.min(500, Math.floor(input.tailLines ?? 120)))
      const contextLines = Math.max(0, Math.min(10, Math.floor(input.contextLines ?? 2)))
      const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 30)))
      const offset = Math.max(0, Math.floor(input.offset ?? 0))

      let expression: RegExp | undefined
      if (input.query) {
        try {
          expression = new RegExp(input.query, input.ignoreCase === false ? '' : 'i')
        } catch (err) {
          throw Object.assign(
            new Error(`Invalid regex query: ${err instanceof Error ? err.message : String(err)}`),
            { code: 'validation', retryable: true },
          )
        }
      }

      const safeFileName = input.fileName ? basename(input.fileName) : undefined
      if (input.fileName && safeFileName !== input.fileName) {
        throw Object.assign(new Error(`Invalid fileName: ${input.fileName}`), {
          code: 'validation',
          retryable: true,
        })
      }

      const candidateFiles: Array<{ filePath: string; displayPath: string }> = []
      if (source === 'all' || source === 'crash_reports') {
        const crashFiles = await listLocalServerCrashFiles(instancePath)
        for (const cr of crashFiles.crashReports.slice(0, 5)) {
          if (safeFileName && cr.name !== safeFileName) continue
          candidateFiles.push({ filePath: cr.path, displayPath: `crash-reports/${cr.name}` })
        }
      }
      if (source === 'all' || source === 'hs_err') {
        const crashFiles = await listLocalServerCrashFiles(instancePath)
        for (const hs of crashFiles.hsErrLogs.slice(0, 3)) {
          if (safeFileName && hs.name !== safeFileName) continue
          candidateFiles.push({ filePath: hs.path, displayPath: hs.name })
        }
      }
      if (source === 'all' || source === 'latest') {
        const p = join(instancePath, 'logs', 'latest.log')
        if ((!safeFileName || safeFileName === 'latest.log') && (await lstat(p).catch(() => undefined))?.isFile()) {
          candidateFiles.push({ filePath: p, displayPath: 'logs/latest.log' })
        }
      }
      if (source === 'all' || source === 'debug') {
        const p = join(instancePath, 'logs', 'debug.log')
        if ((!safeFileName || safeFileName === 'debug.log') && (await lstat(p).catch(() => undefined))?.isFile()) {
          candidateFiles.push({ filePath: p, displayPath: 'logs/debug.log' })
        }
      }
      if (source === 'rotated') {
        const logsDir = join(instancePath, 'logs')
        const entries = (await readdir(logsDir).catch(() => [] as string[])).filter((f) => /\.log\.gz$/i.test(f))
        const withStats = await Promise.all(
          entries.map(async (name) => {
            const full = join(logsDir, name)
            const st = await lstat(full).catch(() => undefined)
            return st?.isFile() ? { name, full, mtimeMs: st.mtimeMs } : undefined
          }),
        )
        const sorted = withStats
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
        for (const item of sorted.slice(0, 5)) {
          if (safeFileName && item.name !== safeFileName) continue
          candidateFiles.push({ filePath: item.full, displayPath: `logs/${item.name}` })
        }
      }

      if (!expression) {
        const files = await Promise.all(
          candidateFiles.slice(0, 5).map(async (f) => {
            const tailed = await readTailLinesFromFile(f.filePath, tailLines).catch(() => undefined)
            return {
              file: f.displayPath,
              sizeBytes: tailed?.sizeBytes ?? 0,
              truncated: tailed?.truncated ?? false,
              lines: tailed?.lines ?? [],
            }
          }),
        )
        return { target: 'client', files }
      }

      const matches: ServerLogSearchMatch[] = []
      let totalMatched = 0
      let hasMore = false
      let truncatedScan = false
      for (const f of candidateFiles) {
        const remaining = limit - matches.length
        const res = await searchLinesInFile({
          filePath: f.filePath,
          displayPath: f.displayPath,
          expression,
          contextLines,
          limit: Math.max(1, remaining),
          offset: Math.max(0, offset - totalMatched),
        }).catch(() => undefined)
        if (!res) continue
        totalMatched += res.totalMatched
        if (res.truncatedScan) truncatedScan = true
        for (const m of res.matches) {
          if (matches.length < limit) matches.push(m)
          else hasMore = true
        }
        if (res.hasMore) hasMore = true
        if (matches.length >= limit && hasMore) break
      }
      return {
        target: 'client',
        query: input.query,
        scannedFiles: candidateFiles.map((f) => f.displayPath),
        matches,
        totalMatched,
        hasMore,
        truncatedScan,
      }
    },

    // Local server & remote server
    ...(services.mods
      ? {
          async deployServerMods(input: {
            instanceId?: ReturnType<typeof asInstanceId>
            files?: string[]
            excludeMods?: string[]
            compatible?: boolean
          }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            const runtime = (instance?.runtime ?? {}) as {
              forge?: string
              neoForged?: string
              quiltLoader?: string
              fabricLoader?: string
            }
            const loader = runtime.neoForged
              ? 'neoforge'
              : runtime.forge
                ? 'forge'
                : runtime.quiltLoader
                  ? 'quilt'
                  : runtime.fabricLoader
                    ? 'fabric'
                    : undefined

            const installed = services.mods!.getInstalledMods
              ? await services.mods!.getInstalledMods(instancePath)
              : []
            const excludeTokens = new Set(
              (input.excludeMods ?? []).map((x) =>
                x.trim().toLowerCase().replace(/^\.\//, '').replace(/^(?:server\/)?mods\//, ''),
              ),
            )
            const isExcluded = (mod: (typeof installed)[number]) => {
              if (excludeTokens.size === 0) return false
              const fn = mod.fileName.toLowerCase()
              const modPath = (mod.path ?? '').toLowerCase()
              if (excludeTokens.has(fn) || excludeTokens.has(modPath)) return true
              const meta = mod.metadata as {
                fabric?: Array<{ id?: string }> | { id?: string }
                forge?: Array<{ modid?: string }>
                neoforge?: Array<{ modId?: string }>
                quilt?: { quilt_loader?: { id?: string } }
              } | undefined
              const ids: string[] = []
              if (Array.isArray(meta?.fabric)) ids.push(...meta.fabric.map((m) => m.id ?? ''))
              else if (meta?.fabric?.id) ids.push(meta.fabric.id)
              if (Array.isArray(meta?.forge)) ids.push(...meta.forge.map((m) => m.modid ?? ''))
              if (Array.isArray(meta?.neoforge)) ids.push(...meta.neoforge.map((m) => m.modId ?? ''))
              if (meta?.quilt?.quilt_loader?.id) ids.push(meta.quilt.quilt_loader.id)
              return ids.some((id) => id && excludeTokens.has(id.toLowerCase()))
            }

            const useCompatible = input.compatible ?? (!input.files || input.files.length === 0)
            let resolvedFiles: string[]
            const excludedList: string[] = []
            if (useCompatible || !input.files?.length) {
              const clientOnlyPaths = await detectClientOnlyModPaths(
                instancePath,
                installed.map((mod) => ({ path: `mods/${mod.fileName}`, hashes: {} })),
              ).catch(() => new Set<string>())
              resolvedFiles = installed
                .filter((mod) => {
                  if (!mod.enabled) return false
                  if (getModSide(mod.metadata, loader) === 'CLIENT') {
                    excludedList.push(mod.fileName)
                    return false
                  }
                  if (clientOnlyPaths.has(`mods/${mod.fileName}`)) {
                    excludedList.push(mod.fileName)
                    return false
                  }
                  if (isExcluded(mod)) {
                    excludedList.push(mod.fileName)
                    return false
                  }
                  return true
                })
                .map((mod) => mod.path ?? join(instancePath, 'mods', mod.fileName))
            } else {
              resolvedFiles = input.files
                .map((rawPath) => {
                  const normalized = rawPath.replace(/^\.\//, '').replace(/^mods\//, '')
                  const match = installed.find(
                    (mod) => mod.path === rawPath || mod.fileName === normalized || mod.fileName === rawPath,
                  )
                  if (match && isExcluded(match)) {
                    excludedList.push(match.fileName)
                    return undefined
                  }
                  return match ? (match.path ?? join(instancePath, 'mods', match.fileName)) : rawPath
                })
                .filter((p): p is string => Boolean(p))
            }
            if (resolvedFiles.length === 0) {
              return { deployed: 0, excluded: excludedList, note: 'No server-compatible enabled mods to deploy.' }
            }
            await services.mods!.installToServer(instancePath, resolvedFiles)
            if (services.instances.editInstance && input.excludeMods && input.excludeMods.length > 0) {
              const existingServerConfig =
                instance?.serverConfig && typeof instance.serverConfig === 'object'
                  ? (instance.serverConfig as Record<string, unknown>)
                  : {}
              await services.instances
                .editInstance({
                  instancePath,
                  serverConfig: {
                    ...existingServerConfig,
                    mods: resolvedFiles.map((f) => `mods/${basename(f)}`),
                  },
                })
                .catch(() => undefined)
            }
            return { ok: true as const, deployed: resolvedFiles.length, excluded: excludedList, files: resolvedFiles }
          },
        }
      : {}),

    async diagnoseServer(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      target?: 'auto' | 'local' | 'remote' | 'together'
      serviceId?: string
      lines?: number
      crashReportName?: string
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const instance = state.all[instancePath]
      const lines = Math.max(20, Math.min(500, Math.floor(input.lines ?? 150)))

      // Resolve target: explicit > serviceId > auto (remote if configured & no local server running, else local)
      let target: 'local' | 'remote' | 'together'
      if (input.target && input.target !== 'auto') {
        target = input.target
      } else if (input.serviceId) {
        target = 'together'
      } else {
        target = 'local'
      }

      if (target === 'together') {
        if (!services.dedicatedRental) {
          throw Object.assign(new Error('Together dedicated server service is not available.'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        let serviceId = input.serviceId
        if (!serviceId) {
          const list = await services.dedicatedRental.listDedicatedRentalServices().catch(() => [])
          if (list.length === 1) serviceId = list[0]!.serviceId
        }
        if (!serviceId) {
          throw Object.assign(
            new Error('serviceId is required for target="together" when multiple or no Together servers exist. Check v:server or dedicated_server_list.'),
            { code: 'validation', retryable: true },
          )
        }
        const [detail, diagnostics] = await Promise.all([
          services.dedicatedRental.getDedicatedRentalService(serviceId).catch(() => undefined),
          services.dedicatedRental.getDedicatedRentalDiagnostics(serviceId).catch(async (): Promise<DedicatedRentalDiagnosticsSnapshot> => {
            const consoleSnap = await services.dedicatedRental!.getDedicatedRentalConsole(serviceId)
            return {
              allocationId: consoleSnap.allocationId,
              stage: consoleSnap.stage,
              lastError: consoleSnap.lastError,
              consoleTail: consoleSnap.lines ?? [],
              crashReports: [],
            }
          }),
        ])
        const crashReport = input.crashReportName
          ? diagnostics.crashReports.find((r) => r.name === input.crashReportName) ?? diagnostics.crashReports[0]
          : diagnostics.crashReports[0]
        const analysis = analyzeServerCrashEvidence({
          crashReportText: crashReport?.content,
          crashReportName: crashReport?.name,
          hsErrText: diagnostics.hsErrLog?.content,
          latestLogText: diagnostics.latestLogTail?.join('\n'),
          debugLogText: diagnostics.debugLogTail?.join('\n'),
          consoleText: diagnostics.consoleTail?.join('\n'),
          exitCode: typeof diagnostics.exitCode === 'number' ? diagnostics.exitCode : undefined,
          signal: diagnostics.signal ?? undefined,
          oomKilled: diagnostics.oomKilled,
        })
        return {
          target: 'together',
          serviceId,
          service: detail?.service
            ? {
                name: detail.service.name,
                status: detail.service.status,
                hostname: detail.service.hostname,
                offer: detail.service.offer,
                stage: detail.activeAllocation?.stage ?? diagnostics.stage,
              }
            : undefined,
          diagnostics: {
            allocationId: diagnostics.allocationId,
            capturedAt: diagnostics.capturedAt,
            stage: diagnostics.stage,
            reason: diagnostics.reason,
            lastError: diagnostics.lastError,
            stopReason: diagnostics.stopReason,
            exitCode: diagnostics.exitCode,
            signal: diagnostics.signal,
            oomKilled: diagnostics.oomKilled,
            crashReportNames: diagnostics.crashReports.map((r) => r.name),
            latestCrashReport: crashReport,
            hsErrLog: diagnostics.hsErrLog ?? undefined,
            latestLogTail: (diagnostics.latestLogTail ?? diagnostics.consoleTail ?? []).slice(-lines),
            debugLogTail: diagnostics.debugLogTail?.slice(-lines),
            modsCount: diagnostics.mods?.length ?? 0,
            mods: diagnostics.mods?.slice(0, 100),
          },
          analysis,
        }
      }

      if (target === 'remote') {
        if (!instance?.remoteServer) {
          throw Object.assign(
            new Error('No remote SSH server is configured for this instance.'),
            { code: 'conflict', retryable: false },
          )
        }
        if (!services.remoteServer?.getDiagnostics) {
          throw Object.assign(new Error('Remote server diagnostics are not available on this host.'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        const snap = await services.remoteServer.getDiagnostics(instancePath, {
          lines,
          crashReportName: input.crashReportName,
        })
        const crashReport = snap.crashReports.find((r) => r.content) ?? snap.crashReports[0]
        const analysis = analyzeServerCrashEvidence({
          crashReportText: crashReport?.content,
          crashReportName: crashReport?.name,
          hsErrText: snap.hsErrLog?.content,
          latestLogText: snap.latestLogTail.join('\n'),
          debugLogText: snap.debugLogTail?.join('\n'),
          consoleText: snap.journalTail?.join('\n'),
        })
        return {
          target: 'remote',
          connected: snap.connected,
          error: snap.error,
          status: snap.status,
          crashReportNames: snap.crashReports.map((r) => r.name),
          latestCrashReport: crashReport,
          hsErrLog: snap.hsErrLog,
          latestLogTail: snap.latestLogTail.slice(-lines),
          debugLogTail: snap.debugLogTail?.slice(-lines),
          journalTail: snap.journalTail?.slice(-lines),
          modsCount: snap.mods.length,
          mods: snap.mods.slice(0, 100),
          analysis,
        }
      }

      // Local server diagnosis
      const serverDir = join(instancePath, 'server')
      const runningProcs = (await services.processes.getGameProcesses()).filter(
        (p) => p.options.gameDirectory === instancePath && p.side === 'server',
      )
      const eulaAccepted = services.options?.getEULA
        ? await services.options.getEULA(instancePath).catch(() => false)
        : false

      // Server runtime diagnosis (side: 'server')
      let runtimeDiagnosis: Record<string, unknown> | undefined
      if (services.localVersions?.getLocalVersions) {
        const localVersions = await services.localVersions.getLocalVersions() as {
          local: unknown[]
          server?: unknown[]
          servers?: unknown[]
        }
        const serverVersions = (localVersions.servers ?? localVersions.server ?? []) as Array<{
          id: string
          minecraft?: string
          fabric?: string
          forge?: string
          neoForged?: string
          quilt?: string
        }>
        const rt = (instance?.runtime ?? {}) as Record<string, string>
        const matchedServer = serverVersions.find(
          (v) =>
            (v.minecraft ? v.minecraft === rt.minecraft : v.id.includes(rt.minecraft ?? '')) &&
            (!rt.fabricLoader || !v.fabric || v.fabric === rt.fabricLoader) &&
            (!rt.forge || !v.forge || v.forge === rt.forge) &&
            (!rt.neoForged || !v.neoForged || v.neoForged === rt.neoForged) &&
            (!rt.quiltLoader || !v.quilt || v.quilt === rt.quiltLoader),
        ) ?? serverVersions[0]
        if (matchedServer && services.versions.diagnose) {
          const diag = await services.versions
            .diagnose({ version: matchedServer.id, side: 'server' })
            .catch(() => undefined)
          const missingItems: string[] = []
          if (diag?.jar) missingItems.push(`jar:${diag.jar}`)
          if (diag?.forge) missingItems.push(`forge:${diag.forge.version}`)
          if (diag?.profile) missingItems.push('profile')
          if (diag?.libraries?.length) missingItems.push(`libraries:${diag.libraries.length}`)
          runtimeDiagnosis = {
            installedServerVersion: matchedServer.id,
            issuesCount: missingItems.length,
            missingItems,
          }
        } else {
          runtimeDiagnosis = {
            installedServerVersion: null,
            note: 'No matching local server version installed yet. Run runtime_install({ side: "server" }) if needed.',
          }
        }
      }

      // Check server.properties port & port conflict (only flag if server is NOT already running)
      const propsContent = await readFile(join(serverDir, 'server.properties'), 'utf8').catch(() => '')
      const configuredPort = parseServerPropertiesPort(propsContent)
      const portInUse = runningProcs.length === 0 ? await checkLocalPortInUse(configuredPort) : false

      // Inspect server/mods/*.jar for client-only suspects and metadata
      const serverModsDir = join(serverDir, 'mods')
      const serverModEntries = (await readdir(serverModsDir).catch(() => [] as string[])).filter((f) =>
        /\.jar$/i.test(f),
      )
      const inspectedMods: InspectedServerMod[] = []
      for (const fileName of serverModEntries.slice(0, 250)) {
        const inspected = await inspectModJar(join(serverModsDir, fileName)).catch(() => ({
          fileName,
          path: join(serverModsDir, fileName),
          clientOnlySuspect: false,
          clientOnlyReasons: [] as string[],
          mixins: [] as string[],
        }))
        inspectedMods.push(inspected)
      }
      const clientOnlySuspects = inspectedMods.filter((m) => m.clientOnlySuspect)

      // Check duplicate modIds inside server/mods
      const modIdCounts = new Map<string, string[]>()
      for (const mod of inspectedMods) {
        if (!mod.modId) continue
        const key = mod.modId.toLowerCase()
        const arr = modIdCounts.get(key) ?? []
        arr.push(mod.fileName)
        modIdCounts.set(key, arr)
      }
      const duplicateServerMods = [...modIdCounts.entries()]
        .filter(([, files]) => files.length > 1)
        .map(([modId, files]) => ({ modId, files }))

      // Collect crash reports, hs_err, latest.log, debug.log, and recent server launch exitCode
      const crashFiles = await listLocalServerCrashFiles(serverDir)
      const chosenCrash = input.crashReportName
        ? crashFiles.crashReports.find((r) => r.name === input.crashReportName) ?? crashFiles.crashReports[0]
        : crashFiles.crashReports[0]
      const crashReportText = chosenCrash
        ? (await readTailLinesFromFile(chosenCrash.path, 400, 32 * 1024).catch(() => undefined))?.lines.join('\n')
        : undefined
      const newestHsErr = crashFiles.hsErrLogs[0]
      const hsErrText = newestHsErr
        ? (await readTailLinesFromFile(newestHsErr.path, 200, 16 * 1024).catch(() => undefined))?.lines.join('\n')
        : undefined
      const latestLogRead = await readTailLinesFromFile(join(serverDir, 'logs', 'latest.log'), lines, 64 * 1024).catch(
        () => undefined,
      )
      const debugLogRead = await readTailLinesFromFile(join(serverDir, 'logs', 'debug.log'), lines, 64 * 1024).catch(
        () => undefined,
      )

      const recentLaunches = services.logs.listLaunches
        ? (await services.logs.listLaunches(instancePath).catch(() => [])).filter((l) => l.side === 'server')
        : []
      const lastServerLaunch = recentLaunches[0]

      const analysis = analyzeServerCrashEvidence({
        crashReportText,
        crashReportName: chosenCrash?.name,
        hsErrText,
        latestLogText: latestLogRead?.lines.join('\n'),
        debugLogText: debugLogRead?.lines.join('\n'),
        exitCode: lastServerLaunch?.exitCode,
        deployedMods: inspectedMods,
      })

      return {
        target: 'local',
        running: runningProcs.length > 0,
        processes: runningProcs.map((p) => ({ pid: p.pid, launchId: p.launchId, ready: p.ready })),
        eulaAccepted,
        configuredPort,
        portInUse,
        runtimeDiagnosis,
        lastServerLaunch: lastServerLaunch
          ? {
              launchId: lastServerLaunch.launchId,
              state: lastServerLaunch.state,
              exitCode: lastServerLaunch.exitCode,
              startedAt: lastServerLaunch.startedAt,
              endedAt: lastServerLaunch.endedAt,
            }
          : undefined,
        serverModsSummary: {
          deployedCount: serverModEntries.length,
          clientOnlySuspects: clientOnlySuspects.map((m) => ({
            fileName: m.fileName,
            modId: m.modId,
            reasons: m.clientOnlyReasons,
          })),
          duplicateServerMods,
        },
        crashReports: crashFiles.crashReports.slice(0, 10).map((r) => ({
          name: r.name,
          sizeBytes: r.sizeBytes,
          updatedAt: new Date(r.mtimeMs).toISOString(),
        })),
        latestCrashReport: chosenCrash
          ? { name: chosenCrash.name, sizeBytes: chosenCrash.sizeBytes, content: crashReportText }
          : undefined,
        hsErrLog: newestHsErr ? { name: newestHsErr.name, sizeBytes: newestHsErr.sizeBytes, content: hsErrText } : undefined,
        latestLogTail: latestLogRead?.lines ?? [],
        debugLogTail: debugLogRead?.lines?.slice(-60),
        analysis,
      }
    },

    async searchServerLogs(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      target?: 'auto' | 'local' | 'remote' | 'together'
      serviceId?: string
      source?: 'all' | 'latest' | 'debug' | 'crash_reports' | 'hs_err' | 'journal' | 'rotated'
      fileName?: string
      query?: string
      ignoreCase?: boolean
      contextLines?: number
      tailLines?: number
      limit?: number
      offset?: number
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const target: 'local' | 'remote' | 'together' =
        input.target && input.target !== 'auto' ? input.target : input.serviceId ? 'together' : 'local'
      const source = input.source ?? 'all'
      const tailLines = Math.max(1, Math.min(500, Math.floor(input.tailLines ?? 120)))
      const contextLines = Math.max(0, Math.min(10, Math.floor(input.contextLines ?? 2)))
      const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 30)))
      const offset = Math.max(0, Math.floor(input.offset ?? 0))

      let expression: RegExp | undefined
      if (input.query) {
        try {
          expression = new RegExp(input.query, input.ignoreCase === false ? '' : 'i')
        } catch (err) {
          throw Object.assign(
            new Error(`Invalid regex query: ${err instanceof Error ? err.message : String(err)}`),
            { code: 'validation', retryable: true },
          )
        }
      }

      const filterTextLines = (displayPath: string, lines: string[]): ServerLogSearchMatch[] => {
        if (!expression) return []
        const hits: ServerLogSearchMatch[] = []
        for (let i = 0; i < lines.length; i += 1) {
          expression.lastIndex = 0
          if (!expression.test(lines[i]!)) continue
          hits.push({
            file: displayPath,
            line: i + 1,
            text: lines[i]!.slice(0, 400),
            ...(contextLines > 0
              ? {
                  contextBefore: lines.slice(Math.max(0, i - contextLines), i).map((l) => l.slice(0, 400)),
                  contextAfter: lines.slice(i + 1, i + 1 + contextLines).map((l) => l.slice(0, 400)),
                }
              : {}),
          })
        }
        return hits
      }

      if (target === 'together') {
        if (!services.dedicatedRental) {
          throw Object.assign(new Error('Together dedicated server service is not available.'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        let serviceId = input.serviceId
        if (!serviceId) {
          const list = await services.dedicatedRental.listDedicatedRentalServices().catch(() => [])
          if (list.length === 1) serviceId = list[0]!.serviceId
        }
        if (!serviceId) {
          throw Object.assign(new Error('serviceId is required for Together log search.'), {
            code: 'validation',
            retryable: true,
          })
        }
        const diag = await services.dedicatedRental.getDedicatedRentalDiagnostics(serviceId)
        const buckets: Array<{ name: string; lines: string[] }> = []
        if (source === 'all' || source === 'crash_reports') {
          for (const report of diag.crashReports) {
            if (input.fileName && report.name !== input.fileName) continue
            buckets.push({ name: `crash-reports/${report.name}`, lines: report.content.split(/\r?\n/) })
          }
        }
        if ((source === 'all' || source === 'hs_err') && diag.hsErrLog) {
          buckets.push({ name: diag.hsErrLog.name, lines: diag.hsErrLog.content.split(/\r?\n/) })
        }
        if (source === 'all' || source === 'latest') {
          const latest = diag.latestLogTail?.length ? diag.latestLogTail : diag.consoleTail
          if (latest.length) buckets.push({ name: 'logs/latest.log', lines: latest })
        }
        if ((source === 'all' || source === 'debug') && diag.debugLogTail?.length) {
          buckets.push({ name: 'logs/debug.log', lines: diag.debugLogTail })
        }
        if (!expression) {
          return {
            target: 'together',
            serviceId,
            files: buckets.map((b) => ({ file: b.name, lines: b.lines.slice(-tailLines), totalLines: b.lines.length })),
          }
        }
        const allMatches = buckets.flatMap((b) => filterTextLines(b.name, b.lines))
        return {
          target: 'together',
          serviceId,
          query: input.query,
          matches: allMatches.slice(offset, offset + limit),
          totalMatched: allMatches.length,
          hasMore: offset + limit < allMatches.length,
        }
      }

      if (target === 'remote') {
        if (!services.remoteServer?.getDiagnostics) {
          throw Object.assign(new Error('Remote server diagnostics are not available.'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        const snap = await services.remoteServer.getDiagnostics(instancePath, {
          lines: tailLines,
          crashReportName: input.fileName,
        })
        const buckets: Array<{ name: string; lines: string[] }> = []
        if (source === 'all' || source === 'crash_reports') {
          for (const report of snap.crashReports) {
            if (!report.content) continue
            if (input.fileName && report.name !== input.fileName) continue
            buckets.push({ name: `crash-reports/${report.name}`, lines: report.content.split(/\r?\n/) })
          }
        }
        if ((source === 'all' || source === 'hs_err') && snap.hsErrLog?.content) {
          buckets.push({ name: snap.hsErrLog.name, lines: snap.hsErrLog.content.split(/\r?\n/) })
        }
        if ((source === 'all' || source === 'latest') && snap.latestLogTail.length) {
          buckets.push({ name: 'logs/latest.log', lines: snap.latestLogTail })
        }
        if ((source === 'all' || source === 'debug') && snap.debugLogTail?.length) {
          buckets.push({ name: 'logs/debug.log', lines: snap.debugLogTail })
        }
        if ((source === 'all' || source === 'journal') && snap.journalTail?.length) {
          buckets.push({ name: 'systemd/journal', lines: snap.journalTail })
        }
        if (!expression) {
          return {
            target: 'remote',
            connected: snap.connected,
            files: buckets.map((b) => ({ file: b.name, lines: b.lines.slice(-tailLines), totalLines: b.lines.length })),
          }
        }
        const allMatches = buckets.flatMap((b) => filterTextLines(b.name, b.lines))
        return {
          target: 'remote',
          query: input.query,
          matches: allMatches.slice(offset, offset + limit),
          totalMatched: allMatches.length,
          hasMore: offset + limit < allMatches.length,
        }
      }

      // Local server streaming search / tail (supports >2 MiB files & .log.gz!)
      const serverDir = join(instancePath, 'server')
      const candidateFiles: Array<{ filePath: string; displayPath: string }> = []
      const safeFileName = input.fileName ? basename(input.fileName) : undefined
      if (input.fileName && safeFileName !== input.fileName) {
        throw Object.assign(new Error(`Invalid fileName: ${input.fileName}`), {
          code: 'validation',
          retryable: true,
        })
      }

      if (source === 'all' || source === 'crash_reports') {
        const crashFiles = await listLocalServerCrashFiles(serverDir)
        for (const cr of crashFiles.crashReports.slice(0, 5)) {
          if (safeFileName && cr.name !== safeFileName) continue
          candidateFiles.push({ filePath: cr.path, displayPath: `server/crash-reports/${cr.name}` })
        }
      }
      if (source === 'all' || source === 'hs_err') {
        const crashFiles = await listLocalServerCrashFiles(serverDir)
        for (const hs of crashFiles.hsErrLogs.slice(0, 3)) {
          if (safeFileName && hs.name !== safeFileName) continue
          candidateFiles.push({ filePath: hs.path, displayPath: `server/${hs.name}` })
        }
      }
      if (source === 'all' || source === 'latest') {
        const p = join(serverDir, 'logs', 'latest.log')
        if ((!safeFileName || safeFileName === 'latest.log') && (await lstat(p).catch(() => undefined))?.isFile()) {
          candidateFiles.push({ filePath: p, displayPath: 'server/logs/latest.log' })
        }
      }
      if (source === 'all' || source === 'debug') {
        const p = join(serverDir, 'logs', 'debug.log')
        if ((!safeFileName || safeFileName === 'debug.log') && (await lstat(p).catch(() => undefined))?.isFile()) {
          candidateFiles.push({ filePath: p, displayPath: 'server/logs/debug.log' })
        }
      }
      if (source === 'rotated') {
        const logsDir = join(serverDir, 'logs')
        const entries = (await readdir(logsDir).catch(() => [] as string[])).filter((f) => /\.log\.gz$/i.test(f))
        const withStats = await Promise.all(
          entries.map(async (name) => {
            const full = join(logsDir, name)
            const st = await lstat(full).catch(() => undefined)
            return st?.isFile() ? { name, full, mtimeMs: st.mtimeMs } : undefined
          }),
        )
        const sorted = withStats.filter((x): x is NonNullable<typeof x> => Boolean(x)).sort((a, b) => b.mtimeMs - a.mtimeMs)
        for (const item of sorted.slice(0, 5)) {
          if (safeFileName && item.name !== safeFileName) continue
          candidateFiles.push({ filePath: item.full, displayPath: `server/logs/${item.name}` })
        }
      }

      if (!expression) {
        const files = await Promise.all(
          candidateFiles.slice(0, 5).map(async (f) => {
            const tailed = await readTailLinesFromFile(f.filePath, tailLines).catch(() => undefined)
            return {
              file: f.displayPath,
              sizeBytes: tailed?.sizeBytes ?? 0,
              truncated: tailed?.truncated ?? false,
              lines: tailed?.lines ?? [],
            }
          }),
        )
        return { target: 'local', files }
      }

      const matches: ServerLogSearchMatch[] = []
      let totalMatched = 0
      let hasMore = false
      let truncatedScan = false
      for (const f of candidateFiles) {
        const remaining = limit - matches.length
        const res = await searchLinesInFile({
          filePath: f.filePath,
          displayPath: f.displayPath,
          expression,
          contextLines,
          limit: Math.max(1, remaining),
          offset: Math.max(0, offset - totalMatched),
        }).catch(() => undefined)
        if (!res) continue
        totalMatched += res.totalMatched
        if (res.truncatedScan) truncatedScan = true
        for (const m of res.matches) {
          if (matches.length < limit) matches.push(m)
          else hasMore = true
        }
        if (res.hasMore) hasMore = true
        if (matches.length >= limit && hasMore) break
      }
      return {
        target: 'local',
        query: input.query,
        scannedFiles: candidateFiles.map((f) => f.displayPath),
        matches,
        totalMatched,
        hasMore,
        truncatedScan,
      }
    },

    async inspectServerMods(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      scope?: 'server' | 'client' | 'both'
      query?: string
      clientOnlyOnly?: boolean
      limit?: number
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const scope = input.scope ?? 'server'
      const limit = Math.max(1, Math.min(200, Math.floor(input.limit ?? 50)))
      const dirs: Array<{ label: 'server' | 'client'; dir: string }> = []
      if (scope === 'server' || scope === 'both') {
        dirs.push({ label: 'server', dir: join(instancePath, 'server', 'mods') })
      }
      if (scope === 'client' || scope === 'both') {
        dirs.push({ label: 'client', dir: join(instancePath, 'mods') })
      }

      const results: Array<InspectedServerMod & { folder: 'server' | 'client' }> = []
      for (const { label, dir } of dirs) {
        const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => /\.jar$/i.test(f))
        for (const fileName of files) {
          const inspected = await inspectModJar(join(dir, fileName), input.query).catch(() => undefined)
          if (!inspected) continue
          if (input.clientOnlyOnly && !inspected.clientOnlySuspect) continue
          if (input.query && (!inspected.matchedEntries || inspected.matchedEntries.length === 0)) continue
          results.push({ ...inspected, folder: label })
        }
      }

      return {
        scope,
        query: input.query,
        totalMatched: results.length,
        mods: results.slice(0, limit),
      }
    },

    async waitForServerReady(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      target?: 'auto' | 'local' | 'remote' | 'together'
      serviceId?: string
      timeoutMs?: number
      signal?: AbortSignal
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const target: 'local' | 'remote' | 'together' =
        input.target && input.target !== 'auto' ? input.target : input.serviceId ? 'together' : 'local'
      const timeoutMs = Math.max(2000, Math.min(300_000, Math.floor(input.timeoutMs ?? 90_000)))
      const startedAt = Date.now()
      const deadline = startedAt + timeoutMs
      const readyRegex = /Done \([^)]+\)! For help, type "help"/i

      if (target === 'together') {
        if (!services.dedicatedRental) {
          throw Object.assign(new Error('Together dedicated server service is not available.'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        let serviceId = input.serviceId
        if (!serviceId) {
          const list = await services.dedicatedRental.listDedicatedRentalServices().catch(() => [])
          if (list.length === 1) serviceId = list[0]!.serviceId
        }
        if (!serviceId) {
          throw Object.assign(new Error('serviceId is required for Together wait.'), {
            code: 'validation',
            retryable: true,
          })
        }
        while (Date.now() < deadline) {
          if (input.signal?.aborted) {
            throw Object.assign(new Error('Cancelled'), { code: 'cancelled', retryable: false })
          }
          const detail = await services.dedicatedRental.getDedicatedRentalService(serviceId)
          const stage = detail.activeAllocation?.stage
          if (stage === 'ready') {
            return {
              target: 'together',
              status: 'ready',
              stage,
              hostname: detail.service.hostname,
              elapsedMs: Date.now() - startedAt,
            }
          }
          if (stage === 'failed' || (!detail.activeAllocation && (detail.service.activeAllocationId === null || detail.service.activeAllocationId === undefined))) {
            const diag = await services.dedicatedRental.getDedicatedRentalDiagnostics(serviceId).catch(() => undefined)
            const analysis = diag
              ? analyzeServerCrashEvidence({
                  crashReportText: diag.crashReports[0]?.content,
                  crashReportName: diag.crashReports[0]?.name,
                  hsErrText: diag.hsErrLog?.content,
                  latestLogText: diag.latestLogTail?.join('\n'),
                  consoleText: diag.consoleTail?.join('\n'),
                  exitCode: typeof diag.exitCode === 'number' ? diag.exitCode : undefined,
                  signal: diag.signal ?? undefined,
                  oomKilled: diag.oomKilled,
                })
              : undefined
            return {
              target: 'together',
              status: 'crashed',
              stage: stage ?? 'released',
              lastError: diag?.lastError ?? detail.activeAllocation?.lastError,
              elapsedMs: Date.now() - startedAt,
              analysis,
            }
          }
          await new Promise((r) => setTimeout(r, 3000))
        }
        return { target: 'together', status: 'timeout', elapsedMs: Date.now() - startedAt }
      }

      if (target === 'remote') {
        if (!services.remoteServer?.getStatus || !services.remoteServer?.tailLog) {
          throw Object.assign(new Error('Remote server status/log polling is not available.'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        while (Date.now() < deadline) {
          if (input.signal?.aborted) {
            throw Object.assign(new Error('Cancelled'), { code: 'cancelled', retryable: false })
          }
          const st = (await services.remoteServer.getStatus(instancePath)) as { connected?: boolean; serviceActive?: boolean }
          const tail = await services.remoteServer.tailLog(instancePath, 80).catch(() => '')
          if (st.serviceActive && readyRegex.test(tail)) {
            return { target: 'remote', status: 'ready', elapsedMs: Date.now() - startedAt }
          }
          if (st.connected && st.serviceActive === false) {
            const snap = services.remoteServer.getDiagnostics
              ? await services.remoteServer.getDiagnostics(instancePath, { lines: 120 }).catch(() => undefined)
              : undefined
            const analysis = analyzeServerCrashEvidence({
              crashReportText: snap?.crashReports.find((r) => r.content)?.content,
              latestLogText: snap?.latestLogTail.join('\n') ?? tail,
              consoleText: snap?.journalTail?.join('\n'),
            })
            return {
              target: 'remote',
              status: 'crashed',
              elapsedMs: Date.now() - startedAt,
              errorTail: tail.split(/\r?\n/).slice(-30),
              analysis,
            }
          }
          await new Promise((r) => setTimeout(r, 2500))
        }
        return { target: 'remote', status: 'timeout', elapsedMs: Date.now() - startedAt }
      }

      // Local server wait
      const serverDir = join(instancePath, 'server')
      const latestLogPath = join(serverDir, 'logs', 'latest.log')
      const crashBaseline = (await listLocalServerCrashFiles(serverDir)).crashReports[0]?.mtimeMs ?? 0

      let exitedPayload: { code?: number; signal?: string } | undefined
      const onExit = (payload: { pid: number; code?: number; signal?: string }) => {
        exitedPayload = { code: payload.code, signal: payload.signal }
      }
      services.processes.on?.('minecraft-exit', onExit)
      try {
        while (Date.now() < deadline) {
          if (input.signal?.aborted) {
            throw Object.assign(new Error('Cancelled'), { code: 'cancelled', retryable: false })
          }
          const procs = (await services.processes.getGameProcesses()).filter(
            (p) => p.options.gameDirectory === instancePath && p.side === 'server',
          )
          const logRead = await readTailLinesFromFile(latestLogPath, 120, 64 * 1024).catch(() => undefined)
          const logText = logRead?.lines.join('\n') ?? ''

          if (procs.length > 0 && readyRegex.test(logText)) {
            return {
              target: 'local',
              status: 'ready',
              pid: procs[0]!.pid,
              elapsedMs: Date.now() - startedAt,
              tail: logRead?.lines.slice(-15) ?? [],
            }
          }

          if (procs.length === 0 || exitedPayload) {
            const afterCrash = await listLocalServerCrashFiles(serverDir)
            const newestCrash = afterCrash.crashReports[0]
            const crashReportText =
              newestCrash && newestCrash.mtimeMs >= crashBaseline - 5000
                ? (await readTailLinesFromFile(newestCrash.path, 300, 24 * 1024).catch(() => undefined))?.lines.join('\n')
                : undefined
            const analysis = analyzeServerCrashEvidence({
              crashReportText,
              crashReportName: newestCrash?.name,
              latestLogText: logText,
              exitCode: exitedPayload?.code,
              signal: exitedPayload?.signal,
            })
            return {
              target: 'local',
              status: 'crashed',
              elapsedMs: Date.now() - startedAt,
              exitCode: exitedPayload?.code,
              signal: exitedPayload?.signal,
              latestCrashReport: newestCrash ? { name: newestCrash.name, content: crashReportText } : undefined,
              errorTail: (logRead?.lines ?? []).slice(-35),
              analysis,
            }
          }
          await new Promise((r) => setTimeout(r, 1500))
        }
        const finalLog = await readTailLinesFromFile(latestLogPath, 40, 32 * 1024).catch(() => undefined)
        return {
          target: 'local',
          status: 'timeout',
          elapsedMs: Date.now() - startedAt,
          tail: finalLog?.lines ?? [],
        }
      } finally {
        services.processes.removeListener?.('minecraft-exit', onExit)
      }
    },

    async backupServerWorld(input: { instanceId?: ReturnType<typeof asInstanceId>; label?: string }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const serverDir = join(instancePath, 'server')
      const propsContent = await readFile(join(serverDir, 'server.properties'), 'utf8').catch(() => '')
      const levelNameMatch = propsContent.match(/^\s*level-name\s*=\s*(.+)$/m)
      const levelName = levelNameMatch?.[1]?.trim() || 'world'
      const worldPath = join(serverDir, levelName)
      const worldStat = await lstat(worldPath).catch(() => undefined)
      if (!worldStat || !worldStat.isDirectory()) {
        throw Object.assign(new Error(`Server world directory not found: server/${levelName}`), {
          code: 'not_found',
          retryable: false,
        })
      }

      const backupDir = join(serverDir, 'backups')
      await mkdir(backupDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const safeLabel = (input.label ?? 'manual').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 40)
      const backupFileName = `${levelName}-${stamp}-${safeLabel}.tar.gz`
      const backupPath = join(backupDir, backupFileName)

      const tarPack = pack()
      const gzip = createGzip({ level: 6 })
      const out = createWriteStream(backupPath)
      const pipePromise = pipeline(tarPack, gzip, out)

      const addDir = async (dir: string) => {
        const entries = await readdir(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.name === 'session.lock') continue
          const full = join(dir, entry.name)
          const rel = `${levelName}/${relative(worldPath, full).replace(/\\/g, '/')}`
          if (entry.isDirectory()) {
            await addDir(full)
          } else if (entry.isFile()) {
            const st = await stat(full)
            await new Promise<void>((resolve, reject) => {
              const entryStream = tarPack.entry({ name: rel, size: st.size, mtime: st.mtime }, (err) => {
                if (err) reject(err)
                else resolve()
              })
              createReadStream(full).on('error', reject).pipe(entryStream)
            })
          }
        }
      }

      try {
        await addDir(worldPath)
        tarPack.finalize()
        await pipePromise
      } catch (err) {
        tarPack.destroy()
        throw err
      }
      const backupStat = await stat(backupPath)
      return {
        ok: true as const,
        backupPath: `server/backups/${backupFileName}`,
        sizeBytes: backupStat.size,
        worldPath: `server/${levelName}`,
      }
    },

    async startServer(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      nogui?: boolean
      version?: string
      signal?: AbortSignal
    }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const instance = state.all[instancePath]
      if (!instance) {
        throw Object.assign(new Error(`Instance not found: ${instancePath}`), { code: 'not_found', retryable: false })
      }
      const eulaAccepted = services.options?.getEULA
        ? await services.options.getEULA(instancePath).catch(() => false)
        : false
      if (!eulaAccepted) {
        return {
          ok: false,
          error: 'EULA not accepted. The user must explicitly agree before launching the server.',
        }
      }
      let version = input.version
      if (version && services.localVersions?.resolveServerVersion) {
        try {
          await services.localVersions.resolveServerVersion(version)
        } catch {
          version = undefined
        }
      }
      if (!version) {
        version = await services.versions.install({
          type: 'server',
          runtime: instance.runtime ?? {},
          path: instancePath,
        })
        if (version && services.localVersions?.refreshServerVersion) {
          await services.localVersions.refreshServerVersion(version).catch(() => undefined)
        }
      }
      const before = (await services.processes.getGameProcesses()).filter(
        (p) => p.options.gameDirectory === instancePath && p.side === 'server',
      ).length
      await services.commands.dispatch(
        'instance.launch',
        {
          instance: instancePath,
          modCount: 0,
          side: 'server',
          nogui: input.nogui !== false,
          ...(version ? { version } : {}),
        },
        { mode: 'cli', signal: input.signal },
      )
      for (let i = 0; i < 8; i++) {
        await new Promise((resolve) => setTimeout(resolve, 400))
        if (input.signal?.aborted) break
        const current = (await services.processes.getGameProcesses()).filter(
          (p) => p.options.gameDirectory === instancePath && p.side === 'server',
        ).length
        if (current <= before) {
          return {
            ok: false,
            version,
            error: 'The server process exited immediately. Inspect launches/latest or server logs.',
          }
        }
      }
      return { ok: true, version }
    },

    async stopServer(input: { instanceId?: ReturnType<typeof asInstanceId>; force?: boolean }) {
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const running = (await services.processes.getGameProcesses()).find(
        (p) => p.options.gameDirectory === instancePath && p.side === 'server',
      )
      if (!running) {
        throw Object.assign(new Error(`No running server process found for instance: ${instancePath}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      await services.processes.kill(running.pid, input.force)
      return { ok: true as const }
    },

    async sendServerConsoleCommand(input: {
      instanceId?: ReturnType<typeof asInstanceId>
      command: string
      pid?: number
    }) {
      const command = input.command.trim()
      if (!command) {
        throw Object.assign(new Error('Console command cannot be empty.'), { code: 'validation', retryable: false })
      }
      if (/[\r\n]/.test(command)) {
        throw Object.assign(new Error('Console command must be a single line.'), { code: 'validation', retryable: false })
      }
      if (command.length > 500) {
        throw Object.assign(new Error('Console command exceeds the 500-character limit.'), { code: 'validation', retryable: false })
      }
      if (!services.processes.sendServerCommand) {
        throw Object.assign(new Error('Sending local server console commands is not supported on this host.'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const state = await services.instances.getSharedInstancesState()
      const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
      if (!instancePath) {
        throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
      }
      const serverProcesses = (await services.processes.getGameProcesses()).filter(
        (p) => p.options.gameDirectory === instancePath && p.side === 'server',
      )
      if (serverProcesses.length === 0) {
        throw Object.assign(
          new Error(`No running local server process found for instance: ${instancePath}. Start the server with server_start first.`),
          { code: 'conflict', retryable: false },
        )
      }
      const target = input.pid !== undefined
        ? serverProcesses.find((p) => p.pid === input.pid)
        : serverProcesses[0]
      if (!target) {
        throw Object.assign(
          new Error(`PID ${input.pid} is not a running local server process for instance: ${instancePath}.`),
          { code: 'conflict', retryable: false },
        )
      }
      const ok = await services.processes.sendServerCommand(target.pid, command)
      if (!ok) {
        throw Object.assign(
          new Error(`Failed to write command to local server stdin (PID ${target.pid}). The server may be shutting down or stdin is closed.`),
          { code: 'unavailable', retryable: true },
        )
      }
      return { ok: true as const, pid: target.pid, command }
    },

    ...(services.remoteServer
      ? {
          async testRemoteServer(input: { instanceId?: ReturnType<typeof asInstanceId> }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              return {
                error:
                  'No remote server is configured for this instance. Ask the user to fill in the connection details in Base Setting > Remote Server Admin first.',
              }
            }
            return services.remoteServer!.testConnection(instancePath)
          },
          async runRemoteService(input: {
            instanceId?: ReturnType<typeof asInstanceId>
            action: 'install' | 'uninstall' | 'start' | 'stop' | 'restart'
          }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              return {
                error:
                  'No remote server is configured for this instance. Ask the user to fill in the connection details in Base Setting > Remote Server Admin first.',
              }
            }
            switch (input.action) {
              case 'install':
                return services.remoteServer!.installService(instancePath)
              case 'uninstall':
                return services.remoteServer!.uninstallService(instancePath)
              case 'start':
                return services.remoteServer!.startService(instancePath)
              case 'stop':
                return services.remoteServer!.stopService(instancePath)
              case 'restart':
                return services.remoteServer!.restartService(instancePath)
            }
          },
          async getRemoteServerStatus(input: { instanceId?: ReturnType<typeof asInstanceId> }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              return {
                error:
                  'No remote server is configured for this instance. Ask the user to fill in the connection details in Base Setting > Remote Server Admin first.',
              }
            }
            if (!services.remoteServer!.getStatus) {
              throw Object.assign(new Error('Remote server status is not supported on this host.'), {
                code: 'unavailable',
                retryable: false,
              })
            }
            return services.remoteServer!.getStatus(instancePath)
          },
          async readRemoteServerLogs(input: {
            instanceId?: ReturnType<typeof asInstanceId>
            lines?: number
            source?: 'latest' | 'debug' | 'journal' | 'crash_report' | 'hs_err'
            fileName?: string
          }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              throw Object.assign(
                new Error('No remote server is configured for this instance. Configure it in Base Setting > Remote Server Admin first.'),
                { code: 'conflict', retryable: false },
              )
            }
            const lines = Math.max(1, Math.min(500, Math.floor(input.lines ?? 100)))
            if (input.source && input.source !== 'latest') {
              if (!services.remoteServer!.readDiagnosticLog) {
                throw Object.assign(new Error(`Reading remote ${input.source} is not supported on this host.`), {
                  code: 'unavailable',
                  retryable: false,
                })
              }
              const res = await services.remoteServer!.readDiagnosticLog(instancePath, {
                source: input.source,
                fileName: input.fileName,
                lines,
              })
              return { lines, source: res.source, fileName: res.fileName, truncated: res.truncated, content: res.content }
            }
            if (!services.remoteServer!.tailLog) {
              throw Object.assign(new Error('Reading remote server logs is not supported on this host.'), {
                code: 'unavailable',
                retryable: false,
              })
            }
            const content = await services.remoteServer!.tailLog(instancePath, lines)
            return { lines, source: 'latest', fileName: 'logs/latest.log', content }
          },
          async sendRemoteServerConsoleCommand(input: { instanceId?: ReturnType<typeof asInstanceId>; command: string }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              throw Object.assign(
                new Error('No remote server is configured for this instance. Configure it in Base Setting > Remote Server Admin first.'),
                { code: 'conflict', retryable: false },
              )
            }
            if (!services.remoteServer!.sendCommand) {
              throw Object.assign(new Error('Sending remote server console commands is not supported on this host.'), {
                code: 'unavailable',
                retryable: false,
              })
            }
            const res = await services.remoteServer!.sendCommand(instancePath, input.command)
            return { ...res, command: input.command.trim() }
          },
          async readRemoteServerFile(input: { instanceId?: ReturnType<typeof asInstanceId>; file: string }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              throw Object.assign(
                new Error('No remote server is configured for this instance. Configure it in Base Setting > Remote Server Admin first.'),
                { code: 'conflict', retryable: false },
              )
            }
            if (!services.remoteServer!.readRemoteFile) {
              throw Object.assign(new Error('Reading remote server files is not supported on this host.'), {
                code: 'unavailable',
                retryable: false,
              })
            }
            const content = await services.remoteServer!.readRemoteFile(instancePath, input.file)
            return { file: input.file, content }
          },
          async writeRemoteServerFile(input: {
            instanceId?: ReturnType<typeof asInstanceId>
            file: string
            content: string
          }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              throw Object.assign(
                new Error('No remote server is configured for this instance. Configure it in Base Setting > Remote Server Admin first.'),
                { code: 'conflict', retryable: false },
              )
            }
            if (!services.remoteServer!.writeRemoteFile) {
              throw Object.assign(new Error('Writing remote server files is not supported on this host.'), {
                code: 'unavailable',
                retryable: false,
              })
            }
            await services.remoteServer!.writeRemoteFile(instancePath, input.file, input.content)
            return { ok: true as const, file: input.file }
          },
          async deployRemoteServer(input: {
            instanceId?: ReturnType<typeof asInstanceId>
            previewOnly?: boolean
            policies?: Partial<Record<'config' | 'mods' | 'world' | 'extra', 'mirror' | 'overlay' | 'initialize' | 'preserve'>>
            signal?: AbortSignal
          }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            const instance = state.all[instancePath]
            if (!instance?.remoteServer) {
              throw Object.assign(
                new Error('No remote server is configured for this instance. Configure it in Base Setting > Remote Server Admin first.'),
                { code: 'conflict', retryable: false },
              )
            }
            if (!services.remoteServer!.previewServerDeployment || !services.remoteServer!.uploadServer) {
              throw Object.assign(new Error('Remote server deployment is not supported on this host.'), {
                code: 'unavailable',
                retryable: false,
              })
            }

            const serverConfig = (instance.serverConfig ?? {}) as {
              deployment?: {
                config?: { policy?: 'mirror' | 'overlay' | 'initialize' | 'preserve'; files?: string[] }
                mods?: { policy?: 'mirror' | 'overlay' | 'initialize' | 'preserve' }
                world?: { policy?: 'mirror' | 'overlay' | 'initialize' | 'preserve' }
                extra?: { policy?: 'mirror' | 'overlay' | 'initialize' | 'preserve'; files?: string[] }
              }
            }
            const policies = {
              config: input.policies?.config ?? serverConfig.deployment?.config?.policy ?? 'mirror',
              mods: input.policies?.mods ?? serverConfig.deployment?.mods?.policy ?? 'mirror',
              world: input.policies?.world ?? serverConfig.deployment?.world?.policy ?? 'initialize',
              extra: input.policies?.extra ?? serverConfig.deployment?.extra?.policy ?? 'preserve',
            }

            // Collect files from `<instancePath>/server` matching BaseSettingServerRemote.vue categorization
            const serverRoot = join(instancePath, 'server')
            const configFilter = serverConfig.deployment?.config?.files
              ? new Set(serverConfig.deployment.config.files)
              : undefined
            const extraFilter = serverConfig.deployment?.extra?.files
              ? new Set(serverConfig.deployment.extra.files)
              : undefined
            const files: Array<{ path: string; size: number; hashes: Record<string, string>; category: 'config' | 'mods' | 'world' | 'extra' }> = []
            const walk = async (dir: string, relPrefix: string) => {
              let entries
              try {
                entries = await readdir(dir, { withFileTypes: true })
              } catch {
                return
              }
              for (const entry of entries) {
                const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
                const full = join(dir, entry.name)
                if (entry.isDirectory()) {
                  if (rel === 'logs' || rel === 'crash-reports' || rel === 'libraries' || rel === 'versions') continue
                  await walk(full, rel)
                } else if (entry.isFile()) {
                  let category: 'config' | 'mods' | 'world' | 'extra' = 'extra'
                  if (rel.startsWith('mods/')) category = 'mods'
                  else if (rel.startsWith('world/')) category = 'world'
                  else if (
                    rel.startsWith('config/') ||
                    rel === 'server.properties' ||
                    rel === 'eula.txt' ||
                    rel === 'ops.json' ||
                    rel === 'whitelist.json' ||
                    rel === 'banned-ips.json' ||
                    rel === 'banned-players.json'
                  ) {
                    category = 'config'
                  }
                  if (category === 'config' && configFilter && configFilter.size > 0 && !configFilter.has(rel)) continue
                  if (category === 'extra' && extraFilter && extraFilter.size > 0 && !extraFilter.has(rel)) continue
                  const info = await stat(full).catch(() => undefined)
                  files.push({ path: rel, size: info?.size ?? 0, hashes: {}, category })
                }
              }
            }
            await walk(serverRoot, '')

            const plan = { policies, files }
            const preview = await services.remoteServer!.previewServerDeployment(instancePath, plan)
            if (input.previewOnly) {
              return { ok: true as const, previewOnly: true, preview, fileCount: files.length, policies }
            }

            let version = instance.version
            if (!version) {
              version = await services.versions.install({
                type: 'server',
                runtime: instance.runtime ?? {},
                path: instancePath,
              })
            }
            const launchOptions = {
              version,
              gameDirectory: instancePath,
              side: 'server',
              java: instance.java || '',
            }
            await services.remoteServer!.uploadServer(instancePath, launchOptions, plan)
            return { ok: true as const, previewOnly: false, version, preview, fileCount: files.length, policies }
          },
        }
      : {}),

    ...(services.dedicatedRental
      ? {
          async getDedicatedRentalCatalog() {
            return services.dedicatedRental!.getDedicatedRentalCatalog()
          },
          async listDedicatedRentalServices() {
            return services.dedicatedRental!.listDedicatedRentalServices()
          },
          async getDedicatedRentalService(serviceId: string) {
            return services.dedicatedRental!.getDedicatedRentalService(serviceId)
          },
          async createDedicatedRentalService(input: {
            offerId: string
            offerVersion: number
            name?: string
            subdomain?: string
            idempotencyKey?: string
          }) {
            return services.dedicatedRental!.createDedicatedRentalService({
              offerId: input.offerId,
              offerVersion: input.offerVersion,
              name: input.name,
              subdomain: input.subdomain,
              idempotencyKey: input.idempotencyKey || randomUUID(),
            })
          },
          async updateDedicatedRentalService(serviceId: string, input: DedicatedRentalUpdateInput) {
            return services.dedicatedRental!.updateDedicatedRentalService(serviceId, input)
          },
          async deployInstanceToDedicatedRental(input: {
            serviceId: string
            instanceId?: ReturnType<typeof asInstanceId>
            onlineMode?: boolean
            motd?: string
            maxPlayers?: number
            selectedModPaths?: string[]
            excludeMods?: string[]
          }) {
            const state = await services.instances.getSharedInstancesState()
            const instancePath = input.instanceId ?? state.path ?? state.instances[0]?.path
            if (!instancePath) {
              throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
            }
            let selectedModPaths = input.selectedModPaths
            if (!selectedModPaths && input.excludeMods && input.excludeMods.length > 0 && services.mods?.getInstalledMods) {
              const installed = await services.mods.getInstalledMods(instancePath)
              const excludeTokens = new Set(
                input.excludeMods.map((x) =>
                  x.trim().toLowerCase().replace(/^\.\//, '').replace(/^(?:server\/)?mods\//, ''),
                ),
              )
              const filtered = installed
                .filter((mod) => {
                  if (!mod.enabled) return false
                  const fn = mod.fileName.toLowerCase()
                  if (excludeTokens.has(fn) || excludeTokens.has(`mods/${fn}`)) return false
                  const meta = mod.metadata as {
                    fabric?: Array<{ id?: string }> | { id?: string }
                    forge?: Array<{ modid?: string }>
                    neoforge?: Array<{ modId?: string }>
                    quilt?: { quilt_loader?: { id?: string } }
                  } | undefined
                  const ids: string[] = []
                  if (Array.isArray(meta?.fabric)) ids.push(...meta.fabric.map((m) => m.id ?? ''))
                  else if (meta?.fabric?.id) ids.push(meta.fabric.id)
                  if (Array.isArray(meta?.forge)) ids.push(...meta.forge.map((m) => m.modid ?? ''))
                  if (Array.isArray(meta?.neoforge)) ids.push(...meta.neoforge.map((m) => m.modId ?? ''))
                  if (meta?.quilt?.quilt_loader?.id) ids.push(meta.quilt.quilt_loader.id)
                  return !ids.some((id) => id && excludeTokens.has(id.toLowerCase()))
                })
                .map((mod) => `mods/${mod.fileName}`)
              selectedModPaths = filtered
              if (services.instances.editInstance) {
                const instance = state.all[instancePath]
                const existingServerConfig =
                  instance?.serverConfig && typeof instance.serverConfig === 'object'
                    ? (instance.serverConfig as Record<string, unknown>)
                    : {}
                await services.instances
                  .editInstance({
                    instancePath,
                    serverConfig: {
                      ...existingServerConfig,
                      mods: filtered,
                    },
                  })
                  .catch(() => undefined)
              }
            }
            return services.dedicatedRental!.deployInstanceToDedicatedRental({
              serviceId: input.serviceId,
              instancePath,
              onlineMode: input.onlineMode,
              motd: input.motd,
              maxPlayers: input.maxPlayers,
              selectedModPaths,
            })
          },
          async startDedicatedRentalService(input: { serviceId: string; idempotencyKey?: string }) {
            return services.dedicatedRental!.startDedicatedRentalService(
              input.serviceId,
              input.idempotencyKey || randomUUID(),
            )
          },
          async advanceDedicatedRentalService(input: {
            serviceId: string
            action: 'reconcile' | 'bootstrap' | 'release'
            forceEmergency?: boolean
          }) {
            switch (input.action) {
              case 'reconcile':
                return services.dedicatedRental!.reconcileDedicatedRentalService(input.serviceId)
              case 'bootstrap':
                return services.dedicatedRental!.bootstrapDedicatedRentalService(input.serviceId)
              case 'release':
                if (input.forceEmergency) throw new Error('emergency_release_disabled')
                return services.dedicatedRental!.releaseDedicatedRentalService(input.serviceId)
            }
          },
          async stopDedicatedRentalService({ serviceId, generation }: { serviceId: string; generation: number }) {
            if (!Number.isSafeInteger(generation) || generation < 1) throw new Error('invalid_generation')
            return services.dedicatedRental!.stopDedicatedRentalService(
              serviceId,
              `stop-${serviceId}-g${generation}`,
              generation,
            )
          },
          async getDedicatedRentalConsole(serviceId: string) {
            return services.dedicatedRental!.getDedicatedRentalConsole(serviceId)
          },
          async getDedicatedRentalDiagnostics(serviceId: string) {
            return services.dedicatedRental!.getDedicatedRentalDiagnostics(serviceId)
          },
          async sendDedicatedRentalConsoleCommand(input: { serviceId: string; command: string }) {
            return services.dedicatedRental!.sendDedicatedRentalConsoleCommand(
              input.serviceId,
              input.command,
            )
          },
          async getDedicatedRentalWorldDownload(serviceId: string) {
            return services.dedicatedRental!.getDedicatedRentalWorldDownload(serviceId)
          },
          async resetDedicatedRentalWorld(serviceId: string) {
            return services.dedicatedRental!.resetDedicatedRentalWorld(serviceId)
          },
          async cancelDedicatedRentalService(serviceId: string) {
            return services.dedicatedRental!.cancelDedicatedRentalService(serviceId)
          },
        }
      : {}),

    ...(services.multiplayer
      ? {
          async getMultiplayerStatus() {
            const raw = (await services.multiplayer!.getPeerState()) as Record<string, any>
            const sanitizeIceServer = (s: any) => {
              if (!s || typeof s !== 'object') return undefined
              return { urls: s.urls }
            }
            const rawConns = Array.isArray(raw.connections) ? raw.connections : []
            const connections = rawConns.map((c: any) => ({
              id: c?.id,
              remoteId: c?.remoteId,
              userName: c?.userInfo?.name,
              initiator: Boolean(c?.initiator),
              connectionState: c?.connectionState,
              iceGatheringState: c?.iceGatheringState,
              signalingState: c?.signalingState,
              ping: c?.ping,
              selectedCandidate: c?.selectedCandidate
                ? {
                    local: c.selectedCandidate.local
                      ? {
                          type: c.selectedCandidate.local.type,
                          transport: c.selectedCandidate.local.transport,
                        }
                      : undefined,
                    remote: c.selectedCandidate.remote
                      ? {
                          type: c.selectedCandidate.remote.type,
                          transport: c.selectedCandidate.remote.transport,
                        }
                      : undefined,
                  }
                : undefined,
              iceServer: sanitizeIceServer(c?.iceServer),
              triedIceServers: Array.isArray(c?.triedIceServers)
                ? c.triedIceServers.map((s: any) => (typeof s === 'string' ? s : s?.urls)).filter(Boolean)
                : [],
            }))
            const turnservers = Array.isArray(raw.turnservers)
              ? raw.turnservers.map((t: any) => ({
                  name: t?.name,
                  urls: t?.urls,
                  region: t?.region,
                }))
              : []
            return {
              group: raw.group,
              groupRole: raw.groupRole,
              groupStatus: raw.groupStatus,
              groupState: raw.groupState,
              groupError: raw.groupError,
              groupMembers: Array.isArray(raw.groupMembers)
                ? raw.groupMembers.map((m: any) => ({ id: m?.id, name: m?.name }))
                : [],
              groupMaxPeers: raw.groupMaxPeers,
              natType: raw.natType,
              natDeviceInfo: raw.natDeviceInfo
                ? {
                    friendlyName: raw.natDeviceInfo.friendlyName,
                    manufacturer: raw.natDeviceInfo.manufacturer,
                    modelName: raw.natDeviceInfo.modelName,
                  }
                : undefined,
              ips: Array.isArray(raw.ips) ? raw.ips : [],
              exposedPorts: Array.isArray(raw.exposedPorts) ? raw.exposedPorts : [],
              validIceServers: Array.isArray(raw.validIceServers) ? raw.validIceServers : [],
              icsServersPings: raw.icsServersPings ?? {},
              turnservers,
              connections,
            }
          },
          async getMultiplayerNetworkDiagnostics(input?: { refreshNat?: boolean }) {
            if (input?.refreshNat && services.multiplayer!.refreshNatType) {
              await services.multiplayer!.refreshNatType().catch(() => undefined)
            }
            const osMod = await import('node:os')
            const ifaces = osMod.networkInterfaces()
            const interfaces: Array<{ name: string; family: string; address: string; internal: boolean }> = []
            for (const [name, list] of Object.entries(ifaces)) {
              for (const item of list ?? []) {
                interfaces.push({
                  name,
                  family: String(item.family),
                  address: item.address,
                  internal: item.internal,
                })
              }
            }
            const redactProxyUrl = (rawUrl?: string) => {
              if (!rawUrl) return undefined
              try {
                const u = new URL(rawUrl)
                return `${u.protocol}//${u.host}`
              } catch {
                return '(configured)'
              }
            }
            const envProxy = {
              HTTP_PROXY: redactProxyUrl(process.env.HTTP_PROXY || process.env.http_proxy),
              HTTPS_PROXY: redactProxyUrl(process.env.HTTPS_PROXY || process.env.https_proxy),
              ALL_PROXY: redactProxyUrl(process.env.ALL_PROXY || process.env.all_proxy),
            }
            const launcherSettings = services.multiplayer!.getNetworkSettings?.()
            const sanitizedSettings = launcherSettings
              ? {
                  httpProxyEnabled: Boolean(launcherSettings.httpProxyEnabled),
                  httpProxy: redactProxyUrl(launcherSettings.httpProxy),
                  multiplayerTransport: launcherSettings.multiplayerTransport,
                }
              : undefined
            const together = services.multiplayer!.getTogetherOverview
              ? await services.multiplayer!.getTogetherOverview().catch(() => undefined)
              : undefined
            return {
              platform: process.platform,
              arch: process.arch,
              interfaces,
              envProxy,
              launcherSettings: sanitizedSettings,
              togetherHomeActive: together?.subscription?.status === 'active',
              turnRelayAllowance: together?.allowances?.turnEgressBytes,
              aiEscalationsAllowance: together?.allowances?.aiEscalations,
            }
          },
          async readMultiplayerLogs(input?: { tailLines?: number; filter?: string }) {
            const tailLines = Math.max(1, Math.min(300, Math.round(input?.tailLines ?? 100)))
            const logsDir = services.multiplayer!.getLogsDir
              ? await services.multiplayer!.getLogsDir()
              : undefined
            if (!logsDir) {
              return { path: '', lines: [], totalLines: 0, truncated: false }
            }
            const logPath = join(logsDir, 'multiplayer.log')
            let rawText = ''
            try {
              const fsMod = await import('node:fs/promises')
              rawText = await fsMod.readFile(logPath, 'utf-8')
            } catch {
              return { path: logPath, lines: [], totalLines: 0, truncated: false }
            }
            let allLines = rawText.split(/\r?\n/).filter((l) => l.length > 0)
            if (input?.filter) {
              const needle = input.filter.toLowerCase()
              allLines = allLines.filter((l) => l.toLowerCase().includes(needle))
            }
            const totalLines = allLines.length
            const truncated = totalLines > tailLines
            const lines = truncated ? allLines.slice(-tailLines) : allLines
            return { path: logPath, lines, totalLines, truncated }
          },
        }
      : {}),

    ...createWave2BTools(services),
  }
}

type InstalledModEntry = NonNullable<
  Awaited<ReturnType<NonNullable<NonNullable<XmclControlServices['mods']>['getInstalledMods']>>>
>[number]

type ModUpgradePolicy = 'modrinth' | 'curseforge' | 'curseforgeOnly' | 'modrinthOnly'

type ModUpgradePlan =
  | {
      source: 'modrinth'
      version: ProjectVersion
      mod: InstalledModEntry
      filePath: string
    }
  | {
      source: 'curseforge'
      file: CurseforgeFile
      mod: InstalledModEntry
      filePath: string
    }

function javaCompatibilityLabel(compatible: number | undefined) {
  if (compatible === undefined) return 'unknown' as const
  if (compatible === JavaCompatibleState.Matched) return 'matched' as const
  if (compatible === JavaCompatibleState.MayIncompatible) return 'may-incompatible' as const
  if (compatible === JavaCompatibleState.VeryLikelyIncompatible) return 'very-likely-incompatible' as const
  return 'unknown' as const
}

function getModDisplayName(mod: InstalledModEntry): string {
  if (mod.name) return mod.name
  const fabric = mod.metadata.fabric as { name?: string } | Array<{ name?: string }> | undefined
  if (Array.isArray(fabric) && fabric[0]?.name) return fabric[0].name
  if (fabric && !Array.isArray(fabric) && fabric.name) return fabric.name
  const forge = mod.metadata.forge as { modList?: Array<{ name?: string }>; modsToml?: Array<{ displayName?: string }> } | undefined
  if (forge?.modsToml?.[0]?.displayName) return forge.modsToml[0].displayName
  if (forge?.modList?.[0]?.name) return forge.modList[0].name
  const neoforge = mod.metadata.neoforge as { modsToml?: Array<{ displayName?: string }> } | undefined
  if (neoforge?.modsToml?.[0]?.displayName) return neoforge.modsToml[0].displayName
  const quilt = mod.metadata.quilt as { quilt_loader?: { metadata?: { name?: string } } } | undefined
  if (quilt?.quilt_loader?.metadata?.name) return quilt.quilt_loader.metadata.name
  return mod.fileName
}

function getModVersionString(mod: InstalledModEntry): string {
  if (mod.version) return mod.version
  const fabric = mod.metadata.fabric as { version?: string } | Array<{ version?: string }> | undefined
  if (Array.isArray(fabric) && fabric[0]?.version) return fabric[0].version
  if (fabric && !Array.isArray(fabric) && fabric.version) return fabric.version
  const forge = mod.metadata.forge as { modList?: Array<{ version?: string }>; modsToml?: Array<{ version?: string }> } | undefined
  if (forge?.modsToml?.[0]?.version) return forge.modsToml[0].version
  if (forge?.modList?.[0]?.version) return forge.modList[0].version
  const neoforge = mod.metadata.neoforge as { modsToml?: Array<{ version?: string }> } | undefined
  if (neoforge?.modsToml?.[0]?.version) return neoforge.modsToml[0].version
  const quilt = mod.metadata.quilt as { quilt_loader?: { version?: string } } | undefined
  if (quilt?.quilt_loader?.version) return quilt.quilt_loader.version
  return ''
}

function getRuntimeModrinthLoaders(runtime: {
  fabricLoader?: string
  forge?: string
  quiltLoader?: string
  neoForged?: string
}): string[] {
  const loaders: string[] = []
  if (runtime.neoForged) loaders.push('neoforge')
  if (runtime.forge) loaders.push('forge')
  if (runtime.fabricLoader) loaders.push('fabric')
  if (runtime.quiltLoader) loaders.push('quilt')
  return loaders
}

function getRuntimeCurseforgeLoaderType(runtime: {
  fabricLoader?: string
  forge?: string
  quiltLoader?: string
  neoForged?: string
}): number {
  if (runtime.neoForged) return 6
  if (runtime.forge) return 1
  if (runtime.fabricLoader) return 4
  if (runtime.quiltLoader) return 5
  return 0
}

function getJavaComponentForMajor(majorVersion: number): string {
  if (majorVersion <= 8) return 'jre-legacy'
  if (majorVersion <= 16) return 'java-runtime-alpha'
  if (majorVersion === 17) return 'java-runtime-gamma'
  return 'java-runtime-delta'
}

function createWave2BTools(services: XmclControlServices): Partial<LauncherPort> {
  type UpgradeCacheEntry = {
    optionsKey: string
    modSignature: string
    plans: ModUpgradePlan[]
  }
  const upgradeCache = new Map<string, UpgradeCacheEntry>()

  async function resolveInstanceContext(instanceId?: string) {
    const state = await services.instances.getSharedInstancesState()
    const instancePath = instanceId ?? state.path ?? state.instances[0]?.path
    if (!instancePath) {
      throw Object.assign(new Error('No active instance found'), { code: 'not_found', retryable: false })
    }
    const inst = state.all[instancePath] ?? state.instances.find((item) => item.path === instancePath)
    if (!inst) {
      throw Object.assign(new Error(`Instance not found: ${instancePath}`), { code: 'not_found', retryable: false })
    }
    const runtime = (inst.runtime ?? {}) as {
      minecraft?: string
      fabricLoader?: string
      forge?: string
      quiltLoader?: string
      neoForged?: string
      optifine?: string
      labyMod?: string
    }
    return {
      instancePath,
      version: inst.version ?? '',
      java: inst.java,
      runtime,
    }
  }

  async function resolveMatchedLocalVersion(runtime: {
    minecraft?: string
    fabricLoader?: string
    forge?: string
    quiltLoader?: string
    neoForged?: string
    optifine?: string
    labyMod?: string
  }, selectedVersion: string) {
    if (!services.localVersions) return undefined
    const state = await services.localVersions.getLocalVersions()
    const matched = findMatchedVersion(
      state.local as unknown as VersionHeader[],
      selectedVersion,
      {
        minecraft: runtime.minecraft ?? '',
        forge: runtime.forge,
        fabricLoader: runtime.fabricLoader,
        quiltLoader: runtime.quiltLoader,
        neoForged: runtime.neoForged,
        optifine: runtime.optifine,
        labyMod: runtime.labyMod,
      },
    )
    if (!matched) return undefined
    if (services.localVersions.resolveLocalVersion) {
      try {
        return await services.localVersions.resolveLocalVersion(matched.id)
      } catch {
        return undefined
      }
    }
    return { id: matched.id, minecraftVersion: matched.minecraft }
  }

  async function diagnoseJavaImpl(instanceId?: string) {
    if (!services.java) {
      throw Object.assign(new Error('Java service is not available'), { code: 'unavailable', retryable: false })
    }
    const ctx = await resolveInstanceContext(instanceId)
    const [javaState, resolvedVersion] = await Promise.all([
      services.java.getJavaState(),
      resolveMatchedLocalVersion(ctx.runtime, ctx.version),
    ])
    const allJavas = javaState.all as JavaRecord[]
    const globalJava = services.java.getGlobalJava?.() || undefined
    const auto = getAutoSelectedJava(
      allJavas,
      ctx.runtime.minecraft ?? '',
      ctx.runtime.forge,
      resolvedVersion as Parameters<typeof getAutoSelectedJava>[3],
      globalJava,
    )
    const resolveJavaFn = services.java.resolveJava
      ? (p: string) => services.java!.resolveJava!(p)
      : async (p: string) => allJavas.find((j) => j.path === p)
    const resolved = await getAutoOrManuallJava(auto, resolveJavaFn, ctx.java)
    const selected = resolved.java || resolved.auto.java
    let issue: 'none' | 'invalid' | 'incompatible' | 'missing' = 'none'
    if (ctx.java) {
      if (!selected?.valid) {
        issue = 'invalid'
      } else if (resolved.quality !== undefined && resolved.quality !== JavaCompatibleState.Matched) {
        issue = 'incompatible'
      }
    } else if (!selected) {
      issue = 'missing'
    }
    return {
      available: true,
      issue,
      noJavaFound: !!resolved.auto.noJava,
      requiredMajorVersion: resolved.auto.javaVersion?.majorVersion,
      compatibility: javaCompatibilityLabel(resolved.quality),
      selectedJava: selected
        ? {
            path: selected.path,
            version: selected.version,
            majorVersion: selected.majorVersion,
            valid: selected.valid,
          }
        : null,
      installedJavas: allJavas.map((j) => ({
        path: j.path,
        version: j.version,
        majorVersion: j.majorVersion,
        valid: j.valid,
      })),
    }
  }

  async function diagnoseInstanceImpl(instanceId?: string) {
    const ctx = await resolveInstanceContext(instanceId)
    const resolved = await resolveMatchedLocalVersion(ctx.runtime, ctx.version)
    const issues: string[] = []
    let missingLibraries = 0
    let missingAssets = 0

    if (!resolved) {
      issues.push('version is not resolved')
    } else {
      if (!ctx.java && services.java) {
        const javaState = await services.java.getJavaState()
        const selected = getAutoSelectedJava(
          javaState.all as JavaRecord[],
          ctx.runtime.minecraft ?? resolved.minecraftVersion,
          ctx.runtime.forge,
          resolved as Parameters<typeof getAutoSelectedJava>[3],
          services.java.getGlobalJava?.() || undefined,
        )
        if (!selected.java && selected.javaVersion) {
          issues.push(`required Java ${selected.javaVersion.majorVersion} is not installed`)
        }
      }
      if (services.versions.diagnose) {
        const diag = await services.versions.diagnose({ version: resolved.id, side: 'client' })
        if (diag) {
          missingLibraries = diag.libraries?.length ?? 0
          missingAssets = diag.assets?.length ?? 0
          if (diag.jar) issues.push(`minecraft jar missing or corrupted (${diag.jar})`)
          if (diag.forge) issues.push(`forge is not installed (${diag.forge.version})`)
          if (diag.optifine) {
            const label = typeof diag.optifine === 'string' ? diag.optifine : `${diag.optifine.type}_${diag.optifine.patch}`
            issues.push(`optifine is not installed (${label})`)
          }
          if (diag.profile) issues.push('mod-loader install profile must run')
          if (diag.assetsIndex) issues.push('assets index missing or corrupted')
          if (missingLibraries) issues.push(`${missingLibraries} libraries missing or corrupted`)
          if (missingAssets) issues.push(`${missingAssets} assets missing`)
        }
      }
    }

    return {
      available: true,
      instance: ctx.instancePath,
      runtime: ctx.runtime,
      selectedVersion: ctx.version,
      resolvedVersion: resolved?.id,
      healthy: issues.length === 0,
      issues,
      counts: {
        libraries: missingLibraries,
        assets: missingAssets,
      },
    }
  }

  async function computeMissingModDependencies(
    instancePath: string,
    runtime: {
      minecraft?: string
      fabricLoader?: string
      forge?: string
      quiltLoader?: string
      neoForged?: string
    },
    signal?: AbortSignal,
  ): Promise<{ installations: Array<[InstanceFile, InstalledModEntry]>; error?: string }> {
    if (!services.mods?.getInstalledMods) {
      throw Object.assign(new Error('Installed mods service is not available'), { code: 'unavailable', retryable: false })
    }
    if (services.mods.refreshMetadata) {
      await services.mods.refreshMetadata(instancePath).catch(() => undefined)
    }
    const allMods = await services.mods.getInstalledMods(instancePath)
    const mods = allMods.filter((m) => m.enabled)
    const result: Array<[InstanceFile, InstalledModEntry]> = []
    const errors: string[] = []

    const checkModrinth = async () => {
      if (!services.catalog?.getProjectVersionsByHash) return
      const modrinthTarget = mods.filter((m) => m.metadata.modrinth?.projectId && m.hash)
      if (modrinthTarget.length === 0) return
      const hashes = modrinthTarget.map((m) => m.hash!)
      const versions = (await services.catalog.getProjectVersionsByHash(hashes, 'sha1', signal)) as Record<
        string,
        {
          project_id: string
          dependencies: Array<{ project_id?: string | null; version_id?: string | null; dependency_type: string }>
        }
      >
      const installedProjectIds = new Set(modrinthTarget.map((m) => m.metadata.modrinth!.projectId))
      const missing = collectMissingModrinthDependencies(installedProjectIds, versions)
      const deps: Record<string, string> = {}
      const reverseDeps: Record<string, string> = {}
      for (const item of missing) {
        deps[item.projectId] = item.versionId ?? ''
        reverseDeps[item.projectId] = item.requiredByProjectId
      }

      const depVersions = Object.values(deps).filter(Boolean)
      if (depVersions.length > 0 && services.catalog.getProjectVersionsById) {
        const toInstall = (await services.catalog.getProjectVersionsById(depVersions, signal)) as ProjectVersion[]
        for (const v of toInstall) {
          delete deps[v.project_id]
          const sourceDep = reverseDeps[v.project_id]
          const mod = modrinthTarget.find((m) => m.metadata.modrinth?.projectId === sourceDep)
          if (mod) {
            result.push([getInstanceFileFromModrinthVersion(v), mod])
          }
        }
      }

      const loaders = getRuntimeModrinthLoaders(runtime)
      const depProjects = Object.keys(deps)
      await Promise.allSettled(
        depProjects.map(async (projectId) => {
          const versionsList = await services.catalog!.getProjectVersions(
            projectId,
            {
              loaders: loaders.length > 0 ? [loaders[0]] : undefined,
              gameVersions: runtime.minecraft ? [runtime.minecraft] : undefined,
            },
            signal,
          )
          if (versionsList[0]) {
            const sourceDep = reverseDeps[projectId]
            const mod = modrinthTarget.find((m) => m.metadata.modrinth?.projectId === sourceDep)
            if (mod) {
              result.push([getInstanceFileFromModrinthVersion(versionsList[0]), mod])
            }
          }
        }),
      )
    }

    const checkCurseforge = async () => {
      const cf = services.curseforge
      if (!cf?.getFiles || (cf.hasApiKey && !cf.hasApiKey())) return
      const fileIds = mods
        .map((m) => (!m.metadata.modrinth ? m.metadata.curseforge?.fileId : undefined))
        .filter((id): id is number => typeof id === 'number')
      if (fileIds.length === 0) return
      const files = (await cf.getFiles(fileIds, signal)) as Array<{
        modId: number
        dependencies: Array<{ modId: number; relationType: number }>
      }>
      const installedModIds = new Set(
        mods
          .map((m) => m.metadata.curseforge?.projectId)
          .filter((id): id is number => typeof id === 'number'),
      )
      const missing = collectMissingCurseforgeDependencies(installedModIds, files)
      const reverseDeps = Object.fromEntries(missing.map((item) => [item.modId, item.requiredByModId])) as Record<
        number,
        number
      >
      const loader = getRuntimeCurseforgeLoaderType(runtime)
      await Promise.allSettled(
        missing.map(async (item) => {
          const { data } = await cf.getModFiles(
            {
              modId: item.modId,
              modLoaderType: loader || undefined,
              gameVersion: runtime.minecraft || undefined,
              pageSize: 1,
            },
            signal,
          )
          if (data[0]) {
            const sourceDep = reverseDeps[item.modId]
            const mod = mods.find((m) => m.metadata.curseforge?.projectId === sourceDep)
            if (mod) {
              result.push([getInstanceFileFromCurseforgeFile(data[0] as unknown as CurseforgeFile), mod])
            }
          }
        }),
      )
    }

    const settled = await Promise.allSettled([checkModrinth(), checkCurseforge()])
    for (const s of settled) {
      if (s.status === 'rejected') {
        errors.push(s.reason instanceof Error ? s.reason.message : String(s.reason))
      }
    }

    type WrappedModTarget = {
      enabled: boolean
      fileName: string
      path: string
      hash?: string
      modrinth?: { projectId: string; versionId?: string }
      curseforge?: { projectId: number; fileId?: number }
      __raw: InstalledModEntry
    }

    const deduped = deduplicateModDependencyInstallations<WrappedModTarget>(
      result.map(([file, mod]) => [
        file,
        {
          enabled: mod.enabled,
          fileName: mod.fileName,
          path: mod.path ?? `mods/${mod.fileName}`,
          hash: mod.hash,
          modrinth: mod.metadata.modrinth,
          curseforge: mod.metadata.curseforge,
          __raw: mod,
        },
      ]),
      mods.map((mod) => ({
        enabled: mod.enabled,
        fileName: mod.fileName,
        path: mod.path ?? `mods/${mod.fileName}`,
        hash: mod.hash,
        modrinth: mod.metadata.modrinth,
        curseforge: mod.metadata.curseforge,
      })),
    ).map(([file, wrapped]) => [file, wrapped.__raw] as [InstanceFile, InstalledModEntry])

    return {
      installations: deduped,
      ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
    }
  }

  function buildModSignature(
    runtime: {
      minecraft?: string
      fabricLoader?: string
      forge?: string
      quiltLoader?: string
      neoForged?: string
    },
    mods: InstalledModEntry[],
  ): string {
    const rt = `${runtime.minecraft ?? ''}|${runtime.fabricLoader ?? ''}|${runtime.forge ?? ''}|${runtime.quiltLoader ?? ''}|${runtime.neoForged ?? ''}`
    const modParts = mods
      .map((m) => `${m.fileName}:${m.hash ?? ''}:${m.metadata.modrinth?.versionId ?? ''}:${m.metadata.curseforge?.fileId ?? ''}`)
      .sort()
      .join(',')
    return `${rt}::${modParts}`
  }

  async function computeModUpgradePlans(
    instancePath: string,
    runtime: {
      minecraft?: string
      fabricLoader?: string
      forge?: string
      quiltLoader?: string
      neoForged?: string
    },
    options: {
      policy: ModUpgradePolicy
      skipVersion: boolean
      releaseOnly: boolean
    },
    signal?: AbortSignal,
  ): Promise<{ plans: ModUpgradePlan[]; modSignature: string; error?: string }> {
    if (!services.mods?.getInstalledMods) {
      throw Object.assign(new Error('Installed mods service is not available'), { code: 'unavailable', retryable: false })
    }
    if (services.mods.refreshMetadata) {
      await services.mods.refreshMetadata(instancePath).catch(() => undefined)
    }
    const allMods = await services.mods.getInstalledMods(instancePath)
    const activeMods = allMods.filter((m) => !m.fileName.endsWith('.disabled'))
    const modSignature = buildModSignature(runtime, activeMods)
    const pool = new Set(activeMods)
    const result: Record<string, ModUpgradePlan> = {}
    const errors: string[] = []

    const select = (predicate: (mod: InstalledModEntry) => boolean) => {
      const selected: InstalledModEntry[] = []
      for (const mod of pool) {
        if (predicate(mod)) {
          selected.push(mod)
          pool.delete(mod)
        }
      }
      return selected
    }

    const checkModrinth = async () => {
      if (!services.catalog?.getLatestVersionsFromHashes) return
      let targets = select((m) => !!m.metadata.modrinth?.projectId && !!m.hash)
      if (targets.length === 0) return

      let hashes = targets.map((m) => m.hash!)
      if (options.skipVersion && services.catalog.getProjectVersionsByHash && runtime.minecraft) {
        const vers = (await services.catalog.getProjectVersionsByHash(hashes, 'sha1', signal)) as Record<
          string,
          { project_id: string; game_versions: string[] }
        >
        const shouldIgnore = new Set<string>()
        for (const v of Object.values(vers)) {
          if (!v.game_versions.includes(runtime.minecraft)) {
            shouldIgnore.add(v.project_id)
          }
        }
        targets = targets.filter((m) => !shouldIgnore.has(m.metadata.modrinth!.projectId))
        hashes = targets.map((m) => m.hash!)
      }
      if (hashes.length === 0) return

      const loaders = getRuntimeModrinthLoaders(runtime)
      const gameVersions = runtime.minecraft ? [runtime.minecraft] : undefined
      const byProjectId = new Map(targets.map((m) => [m.metadata.modrinth!.projectId, m]))
      const updates = (await services.catalog.getLatestVersionsFromHashes(
        hashes,
        {
          algorithm: 'sha1',
          gameVersions,
          loaders: loaders.length > 0 ? loaders : undefined,
        },
        signal,
      )) as Record<string, ProjectVersion>

      await Promise.allSettled(
        Object.values(updates).map(async (version) => {
          const mod = byProjectId.get(version.project_id)
          if (!mod) return
          let resolved: ProjectVersion | undefined = version
          if (options.releaseOnly && version.version_type !== 'release') {
            const versions = await services.catalog!.getProjectVersions(
              mod.metadata.modrinth!.projectId,
              { loaders: loaders.length > 0 ? loaders : undefined, gameVersions },
              signal,
            )
            resolved = versions.find((v) => v.version_type === 'release')
          }
          if (resolved && resolved.id !== mod.metadata.modrinth?.versionId) {
            result[mod.metadata.modrinth!.projectId] = {
              source: 'modrinth',
              version: resolved,
              mod,
              filePath: basename(mod.path ?? mod.fileName),
            }
          }
        }),
      )
    }

    const checkCurseforge = async () => {
      const cf = services.curseforge
      if (!cf || (cf.hasApiKey && !cf.hasApiKey())) return
      let targets = select((m) => typeof m.metadata.curseforge?.projectId === 'number')
      if (targets.length === 0) return

      if (options.skipVersion && cf.getFiles && runtime.minecraft) {
        const fileIds = targets
          .map((m) => m.metadata.curseforge?.fileId)
          .filter((id): id is number => typeof id === 'number')
        if (fileIds.length > 0) {
          const files = (await cf.getFiles(fileIds, signal)) as Array<{
            id: number
            modId: number
            gameVersions: string[]
          }>
          const ignoredFileIds = new Set<number>()
          const ignoredModIds = new Set<number>()
          for (const f of files) {
            if (!f.gameVersions.includes(runtime.minecraft)) {
              ignoredFileIds.add(f.id)
              ignoredModIds.add(f.modId)
            }
          }
          targets = targets.filter((m) => {
            const cfMeta = m.metadata.curseforge!
            if (typeof cfMeta.fileId === 'number' && ignoredFileIds.has(cfMeta.fileId)) return false
            if (ignoredModIds.has(cfMeta.projectId)) return false
            return true
          })
        }
      }

      const modLoaderType = getRuntimeCurseforgeLoaderType(runtime)
      const batch = 8
      for (let i = 0; i < targets.length; i += batch) {
        await Promise.allSettled(
          targets.slice(i, i + batch).map(async (mod) => {
            const projectId = mod.metadata.curseforge!.projectId
            const files = await cf.getModFiles(
              {
                modId: projectId,
                gameVersion: runtime.minecraft || undefined,
                modLoaderType: modLoaderType || undefined,
              },
              signal,
            )
            const candidates = options.releaseOnly
              ? files.data.filter((f) => f.releaseType === 1)
              : files.data
            if (candidates.length > 0) {
              const file = candidates[0] as unknown as CurseforgeFile
              if (file.id !== mod.metadata.curseforge?.fileId) {
                const planKey = mod.metadata.modrinth?.projectId ?? String(projectId)
                if (!result[planKey]) {
                  result[planKey] = {
                    source: 'curseforge',
                    file,
                    mod,
                    filePath: basename(mod.path ?? mod.fileName),
                  }
                }
              }
            }
          }),
        )
      }
    }

    try {
      if (options.policy === 'curseforge') {
        await checkCurseforge()
        await checkModrinth()
      } else if (options.policy === 'modrinth') {
        await checkModrinth()
        await checkCurseforge()
      } else if (options.policy === 'curseforgeOnly') {
        await checkCurseforge()
      } else if (options.policy === 'modrinthOnly') {
        await checkModrinth()
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }

    return {
      plans: Object.values(result),
      modSignature,
      ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
    }
  }

  return {
    async diagnoseJava(input) {
      return diagnoseJavaImpl(input.instanceId)
    },

    async installJava(input) {
      const ctx = await resolveInstanceContext(input.instanceId)
      let target: { majorVersion: number; component: string } | undefined
      if (typeof input.majorVersion === 'number') {
        target = {
          majorVersion: input.majorVersion,
          component: getJavaComponentForMajor(input.majorVersion),
        }
      } else {
        const [javaState, resolvedVersion] = await Promise.all([
          services.java ? services.java.getJavaState() : Promise.resolve({ all: [] }),
          resolveMatchedLocalVersion(ctx.runtime, ctx.version),
        ])
        const auto = getAutoSelectedJava(
          javaState.all as JavaRecord[],
          ctx.runtime.minecraft ?? '',
          ctx.runtime.forge,
          resolvedVersion as Parameters<typeof getAutoSelectedJava>[3],
          services.java?.getGlobalJava?.() || undefined,
        )
        target = auto.javaVersion
      }
      if (!target) {
        return { error: 'selected instance has no resolved Java requirement' }
      }
      const installed = services.versions.installJava
        ? await services.versions.installJava({ type: 'java', target })
        : await (services.versions.install as unknown as (req: {
            type: 'java'
            target: { majorVersion: number; component: string }
          }) => Promise<Java>)({
            type: 'java',
            target,
          })
      if (services.java?.refreshLocalJava) {
        await services.java.refreshLocalJava(true).catch(() => undefined)
      }
      return {
        ok: true,
        sourcePreference: 'globalPreferredJavaVendor',
        requiredMajorVersion: target.majorVersion,
        path: installed.path,
        version: installed.version,
        majorVersion: installed.majorVersion,
      }
    },

    async diagnoseInstance(input) {
      return diagnoseInstanceImpl(input.instanceId)
    },

    async repairInstance(input) {
      const ctx = await resolveInstanceContext(input.instanceId)
      const before = await diagnoseInstanceImpl(ctx.instancePath)
      const installed = await services.versions.installInstance({
        type: 'instance',
        instancePath: ctx.instancePath,
        runtime: ctx.runtime,
        selectedVersion: ctx.version || undefined,
      })
      if (installed.version && installed.version !== before.resolvedVersion && services.instances.editInstance) {
        await services.instances.editInstance({
          instancePath: ctx.instancePath,
          version: installed.version,
        })
      }
      const after = await diagnoseInstanceImpl(ctx.instancePath)
      return {
        ok: true,
        before,
        after,
      }
    },

    async checkModDependencies(input) {
      const ctx = await resolveInstanceContext(input.instanceId)
      const { installations, error } = await computeMissingModDependencies(
        ctx.instancePath,
        ctx.runtime,
        input.signal,
      )
      return {
        missing: installations.map(([file, mod]) => ({
          file: file.path,
          requiredBy: getModDisplayName(mod),
        })),
        ...(error ? { error } : {}),
      }
    },

    async installModDependencies(input) {
      const ctx = await resolveInstanceContext(input.instanceId)
      const { installations, error } = await computeMissingModDependencies(
        ctx.instancePath,
        ctx.runtime,
        input.signal,
      )
      const files = installations.map(([file]) => file)
      if (files.length === 0) {
        return {
          installed: 0,
          note: 'No missing dependencies.',
          ...(error ? { error } : {}),
        }
      }
      const installedMods = services.mods?.getInstalledMods
        ? await services.mods.getInstalledMods(ctx.instancePath).catch(() => [])
        : []
      const incomingPaths = new Set(files.map((f) => f.path))
      const oldFiles = getReplacedModFiles(files, installedMods).filter((f) => !incomingPaths.has(f.path))
      const manifest = await services.install.stageInstanceFiles({
        path: ctx.instancePath,
        oldFiles,
        files,
      })
      return {
        staged: files.length,
        files: files.map((f) => f.path),
        manifest,
        guidance: STAGED_INSTALL_GUIDANCE,
      }
    },

    async scanUnusedMods(input) {
      if (!services.mods?.getInstalledMods) {
        throw Object.assign(new Error('Installed mods service is not available'), { code: 'unavailable', retryable: false })
      }
      const ctx = await resolveInstanceContext(input.instanceId)
      if (services.mods.refreshMetadata) {
        await services.mods.refreshMetadata(ctx.instancePath).catch(() => undefined)
      }
      const allMods = await services.mods.getInstalledMods(ctx.instancePath)
      const enabledMods = allMods.filter((m) => m.enabled)
      const activeLoaders = getRuntimeModrinthLoaders(ctx.runtime)

      // Build provider -> mod map and dependent set across active loaders
      const dependedIds = new Set<string>()
      const modProvides = new Map<InstalledModEntry, Set<string>>()
      const allowedLoaderSet = activeLoaders.length > 0 ? new Set(activeLoaders) : undefined
      for (const mod of enabledMods) {
        const resourceLike: ModResourceLike = {
          metadata: mod.metadata as ModResourceLike['metadata'],
        }
        const provides = new Set<string>()
        for (const provideId of Object.keys(getModProvides(resourceLike))) {
          provides.add(provideId.toLowerCase())
        }
        const depsByLoader = getModDependencies(resourceLike)
        for (const [loader, deps] of Object.entries(depsByLoader)) {
          if (allowedLoaderSet && !allowedLoaderSet.has(loader)) continue
          for (const dep of deps) {
            if (dep.modId) dependedIds.add(dep.modId.toLowerCase())
          }
        }
        if (mod.modId) provides.add(mod.modId.toLowerCase())
        modProvides.set(mod, provides)
      }

      const orphan = enabledMods.filter((mod) => {
        const provides = modProvides.get(mod)
        if (!provides || provides.size === 0) return true
        for (const id of provides) {
          if (dependedIds.has(id)) return false
        }
        return true
      })

      const modrinthMods = orphan.filter((m) => !!m.metadata.modrinth?.projectId)
      const curseforgeMods = orphan.filter((m) => !m.metadata.modrinth?.projectId && typeof m.metadata.curseforge?.projectId === 'number')
      const omit = new Set<string | number>()
      const errors: string[] = []

      if (modrinthMods.length > 0 && services.catalog?.getProjects) {
        try {
          const projects = (await services.catalog.getProjects(
            modrinthMods.map((m) => m.metadata.modrinth!.projectId),
            input.signal,
          )) as Array<{ id: string; categories?: string[] }>
          for (const p of projects) {
            if (Array.isArray(p.categories) && p.categories.includes('library')) {
              omit.add(p.id)
            }
          }
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error))
        }
      }

      if (
        curseforgeMods.length > 0 &&
        services.curseforge?.getMods &&
        (!services.curseforge.hasApiKey || services.curseforge.hasApiKey())
      ) {
        try {
          const projects = (await services.curseforge.getMods(
            curseforgeMods.map((m) => m.metadata.curseforge!.projectId),
            input.signal,
          )) as Array<{ id: number; categories?: Array<{ id: number }> }>
          for (const p of projects) {
            if (Array.isArray(p.categories) && p.categories.some((c) => c.id === 421 || c.id === 6945)) {
              omit.add(p.id)
            }
          }
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error))
        }
      }

      const unused = orphan
        .filter((m) => {
          const key = m.metadata.modrinth?.projectId ?? m.metadata.curseforge?.projectId
          return key !== undefined && omit.has(key)
        })
        .map((m) => ({
          path: `mods/${basename(m.path ?? m.fileName)}`,
        }))

      return {
        unused,
        ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
      }
    },

    async checkModUpdates(input) {
      const ctx = await resolveInstanceContext(input.instanceId)
      const options = {
        policy: (input.policy ?? 'modrinth') as ModUpgradePolicy,
        skipVersion: input.skipVersion ?? false,
        releaseOnly: input.releaseOnly ?? true,
      }
      const { plans, modSignature, error } = await computeModUpgradePlans(
        ctx.instancePath,
        ctx.runtime,
        options,
        input.signal,
      )
      const optionsKey = `${options.policy}:${options.skipVersion}:${options.releaseOnly}`
      upgradeCache.set(ctx.instancePath, { optionsKey, modSignature, plans })
      return {
        updates: plans.map((plan) => ({
          mod: getModDisplayName(plan.mod),
          from: getModVersionString(plan.mod),
          to:
            plan.source === 'modrinth'
              ? plan.version.version_number || plan.version.name
              : plan.file.displayName || plan.file.fileName,
          source: plan.source,
        })),
        ...(error ? { error } : {}),
      }
    },

    async stageModUpdates(input) {
      const ctx = await resolveInstanceContext(input.instanceId)
      const hasExplicitOptions =
        input.policy !== undefined || input.skipVersion !== undefined || input.releaseOnly !== undefined
      const cached = upgradeCache.get(ctx.instancePath)
      let plans: ModUpgradePlan[] | undefined

      if (!hasExplicitOptions && cached && services.mods?.getInstalledMods) {
        const currentMods = (await services.mods.getInstalledMods(ctx.instancePath)).filter(
          (m) => !m.fileName.endsWith('.disabled'),
        )
        const currentSig = buildModSignature(ctx.runtime, currentMods)
        if (currentSig === cached.modSignature) {
          plans = cached.plans
        }
      }

      if (!plans) {
        const options = {
          policy: (input.policy ?? 'modrinth') as ModUpgradePolicy,
          skipVersion: input.skipVersion ?? false,
          releaseOnly: input.releaseOnly ?? true,
        }
        const computed = await computeModUpgradePlans(ctx.instancePath, ctx.runtime, options, input.signal)
        plans = computed.plans
      }

      if (plans.length === 0) {
        return { upgraded: 0, note: 'No updates available.' }
      }

      if (input.mods && input.mods.length > 0) {
        const wanted = new Set(
          input.mods.map((m) => m.trim().toLowerCase().replace(/^mods\//, '').replace(/\.disabled$/i, '')),
        )
        plans = plans.filter((plan) => {
          const fn = plan.filePath.toLowerCase()
          const display = getModDisplayName(plan.mod).toLowerCase()
          const provides = Object.keys(
            getModProvides({ metadata: plan.mod.metadata } as ModResourceLike),
          ).map((id) => id.toLowerCase())
          return wanted.has(fn) || wanted.has(display) || provides.some((id) => wanted.has(id))
        })
        if (plans.length === 0) {
          return { upgraded: 0, note: `No available updates matched filter: ${input.mods.join(', ')}` }
        }
      }

      const oldFiles: InstanceFile[] = []
      const files: InstanceFile[] = []
      for (const plan of plans) {
        oldFiles.push({
          path: `mods/${plan.filePath}`,
          hashes: plan.mod.hash ? { sha1: plan.mod.hash } : {},
          size: plan.mod.size ?? 0,
        })
        if (plan.source === 'modrinth') {
          files.push(getInstanceFileFromModrinthVersion(plan.version))
        } else {
          files.push(getInstanceFileFromCurseforgeFile(plan.file))
        }
      }

      const manifest = await services.install.stageInstanceFiles({
        path: ctx.instancePath,
        oldFiles,
        files,
      })
      upgradeCache.delete(ctx.instancePath)

      return {
        staged: files.length,
        mods: plans.map((plan) => getModDisplayName(plan.mod)),
        manifest,
        guidance: STAGED_INSTALL_GUIDANCE,
      }
    },

    gameDataPath: services.getGameDataPath,

    async listLocalSkins() {
      if (!services.localSkins) return { skins: [], equippedSkinIds: {} }
      const st = await services.localSkins.getState()
      return {
        skins: st.skins.map(s => ({
          id: s.id,
          name: s.name,
          url: s.url,
          slim: s.slim,
          dateAdded: s.dateAdded,
        })),
        equippedSkinIds: { ...st.equippedSkinIds },
      }
    },

    async resolvePlayerSkin(input) {
      if (!services.localSkins?.resolveSkin) {
        throw new Error('Player skin lookup service is not available.')
      }
      const rawAuth = input.authority?.trim()
      const lower = rawAuth?.toLowerCase()
      let authority = AUTHORITY_MICROSOFT
      if (!rawAuth || lower === 'mojang' || lower === 'microsoft' || lower === 'official' || rawAuth === AUTHORITY_MICROSOFT) {
        authority = AUTHORITY_MICROSOFT
      } else if (lower === 'littleskin' || lower === 'little-skin') {
        authority = 'https://littleskin.cn/api/yggdrasil'
      } else if (lower === 'ely' || lower === 'elyby' || lower === 'ely.by') {
        authority = 'https://authserver.ely.by/api/authlib-injector'
      } else {
        authority = rawAuth
      }
      const resolved = await services.localSkins.resolveSkin(authority, input.username)
      return {
        url: resolved.url,
        slim: resolved.slim,
        authority,
      }
    },

    async saveLocalSkin(input) {
      if (!services.localSkins) throw new Error('Local skin closet service is not available.')
      const saved = await services.localSkins.addSkin(input)
      return {
        id: saved.id,
        name: saved.name,
        url: saved.url,
        slim: saved.slim,
        dateAdded: saved.dateAdded,
      }
    },

    async updateLocalSkin(input) {
      if (!services.localSkins) throw new Error('Local skin closet service is not available.')
      const updated = await services.localSkins.updateSkin(input.id, { name: input.name, slim: input.slim })
      return {
        id: updated.id,
        name: updated.name,
        url: updated.url,
        slim: updated.slim,
        dateAdded: updated.dateAdded,
      }
    },

    async removeLocalSkin(input) {
      if (!services.localSkins) throw new Error('Local skin closet service is not available.')
      await services.localSkins.removeSkin(input.id)
      return { ok: true as const }
    },

    async setEquippedLocalSkin(input) {
      if (!services.localSkins) throw new Error('Local skin closet service is not available.')
      await services.localSkins.setEquippedSkin(input.account, input.id)
      return { ok: true as const }
    },

    async getAccountSkinDetails(input) {
      if (!services.users) return []
      const state = await services.users.getUserState()
      const out: Array<{
        userId: string
        username: string
        authority: string
        profileId: string
        profileName: string
        skinUrl?: string
        slim: boolean
        uploadable: boolean
        invalidated?: boolean
      }> = []
      for (const user of Object.values(state.users)) {
        if (input?.userId && user.id !== input.userId && user.username.toLowerCase() !== input.userId.toLowerCase()) {
          continue
        }
        const profileId = user.selectedProfile || Object.keys(user.profiles ?? {})[0] || ''
        const profile = profileId ? user.profiles?.[profileId] : undefined
        const uploadableList = profile?.uploadable ?? (
          user.authority === AUTHORITY_MICROSOFT || user.authority === AUTHORITY_DEV
            ? ['skin', 'cape']
            : []
        )
        const uploadable = uploadableList.includes('skin')
        out.push({
          userId: user.id,
          username: user.username,
          authority: user.authority,
          profileId,
          profileName: profile?.name ?? user.username,
          skinUrl: profile?.textures?.SKIN?.url,
          slim: profile?.textures?.SKIN?.metadata?.model === 'slim',
          uploadable,
          invalidated: user.invalidated,
        })
      }
      return out
    },

    async uploadAccountSkin(input) {
      if (!services.users?.uploadSkin) {
        throw new Error('Account skin upload is not supported in this runtime.')
      }
      const state = await services.users.getUserState()
      const allUsers = Object.values(state.users)
      if (allUsers.length === 0) {
        throw new Error('No Minecraft user account is signed in. Sign in to an account (Microsoft, Yggdrasil/LittleSkin, or Offline) first before uploading a skin.')
      }
      let target = allUsers[0]!
      if (input.userId) {
        const needle = input.userId.toLowerCase()
        const found = allUsers.find(
          u => u.id.toLowerCase() === needle
            || u.username.toLowerCase() === needle
            || Object.values(u.profiles ?? {}).some(p => p.name?.toLowerCase() === needle),
        )
        if (!found) {
          throw new Error(`Minecraft account not found: "${input.userId}". Available accounts: ${allUsers.map(u => `${u.username} (${u.id})`).join(', ')}`)
        }
        target = found
      }
      const profileId = input.gameProfileId || target.selectedProfile || Object.keys(target.profiles ?? {})[0]
      const profile = profileId ? target.profiles?.[profileId] : undefined
      if (!profileId || !profile) {
        throw new Error(`Account "${target.username}" has no active game profile.`)
      }
      const isOffline = target.authority === AUTHORITY_DEV || target.authority === 'offline'
      const uploadableList = profile.uploadable ?? (
        target.authority === AUTHORITY_MICROSOFT || isOffline ? ['skin', 'cape'] : []
      )
      const uploadable = uploadableList.includes('skin')
      if (!uploadable) {
        throw new Error(`Account "${target.username}" (${target.authority}) does not support skin upload.`)
      }
      if (target.invalidated && !isOffline) {
        throw new Error(`Account "${target.username}" session has expired. Please refresh/re-login this account in XMCL before uploading a skin.`)
      }
      await services.users.uploadSkin({
        userId: target.id,
        gameProfileId: profileId,
        skin: {
          url: input.skinUrl,
          slim: input.slim,
        },
      })
      return {
        ok: true as const,
        userId: target.id,
        profileId,
        profileName: profile.name ?? target.username,
        authority: target.authority,
        slim: input.slim,
      }
    },
  }
}
