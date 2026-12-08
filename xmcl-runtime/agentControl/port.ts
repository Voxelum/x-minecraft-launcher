import type { AgentMarketProjectListPresentation, InstanceId } from '@xmcl/runtime-api'
import type { DependencyPlan } from './dependencies'

export interface LauncherProcess {
  pid: number
  side: string
  /** True only after process stdout showed a window-ready marker. A game can already be logging while this is false. */
  ready: boolean
  phase: 'running' | 'window-ready'
  /** True when latest.log was written after this process was launched through this port. */
  logUpdated: boolean
}

export interface InstanceSummary {
  id: InstanceId
  name: string
  minecraft: string
  fabricLoader: string
  forge: string
  quiltLoader: string
  neoForged: string
  version: string
}

export interface AccountSummary {
  id: string
  username: string
  authority: string
  profileId: string
  profileName: string
  /** True for the account launch uses when user is omitted. */
  launchWillUse: boolean
}

export interface ModrinthVersionChoice {
  versionId: string
  versionNumber: string
  gameVersions: string[]
  loaders: string[]
  /** Pass this to install_plan, install_stage, and the other install tools. */
  ref: string
  installRef?: string
}

export interface CurseforgeFileSummary {
  fileId: number
  projectId: number
  fileName: string
  displayName: string
  gameVersions: string[]
  releaseType: number
  fileDate: string
  /** Pass this to install_plan, install_stage, and the other install tools. */
  ref: string
  installRef?: string
}

export type InstallResourceKind = 'mod' | 'resourcepack' | 'shaderpack' | 'save'

export type ToggleResourceKind = 'mod' | 'resourcepack' | 'shaderpack'

export type ToggleResourceAction = 'enable' | 'disable' | 'remove'

export interface SystemInfoSummary {
  operatingSystem: {
    name?: string
    platform: string
    release: string
    arch: string
  }
  cpu: {
    model: string
    logicalCores: number
    speedMHz: number
  }
  memory: {
    totalBytes: number
    freeBytes: number
  }
  disk?: {
    totalBytes: number
    freeBytes: number
  }
  gpus?: Array<{
    active?: boolean
    vendorId?: number
    deviceId?: number
    name?: string
    driverVendor?: string
    driverVersion?: string
  }>
}

export interface JavaSummary {
  path: string
  version: string
  majorVersion: number
  valid: boolean
}

export interface ResourcePackSummary {
  fileName: string
  name: string
  path: string
  enabled?: boolean
}

export type ModrinthProjectType = 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'datapack'

export interface ShaderPackSummary {
  fileName: string
  name: string
  path: string
  enabled?: boolean
}

export interface SaveSummary {
  name: string
  path: string
  mode?: number
  cheat?: boolean
  gameVersion?: string
  lastPlayed?: number
}

export interface VersionMetadataEntry {
  id: string
  type?: string
  stable?: boolean
  releaseTime?: string
}

export interface VersionMetadataResult {
  kind: 'minecraft' | 'fabric' | 'forge' | 'quilt' | 'neoforge'
  latest?: string
  versions: VersionMetadataEntry[]
}

export interface LocalVersionSummary {
  id: string
  minecraft: string
  forge?: string
  fabric?: string
  quilt?: string
  neoForged?: string
}

export type LaunchEvidenceName = 'game.log' | 'debug.log' | 'crash-report.txt' | 'launcher-output.log'

export interface LaunchHistorySummary {
  launchId: string
  side: string
  version: string
  state: string
  exitCode?: number
  startedAt: number
  endedAt?: number
  evidenceFiles: string[]
}

export interface LaunchEvidenceResult {
  launchId: string
  evidence: LaunchEvidenceName
  lines: string[]
  truncated: boolean
  returned: number
}

export interface CustomCssState {
  css: string
  enabled: boolean
}

export interface LauncherPort {
  listInstances(): Promise<InstanceSummary[]>
  instanceRoot(id: InstanceId): string | undefined
  createInstance(input: {
    name: string
    minecraft?: string
    fabricLoader?: string
    forge?: string
    quiltLoader?: string
    neoForged?: string
  }): Promise<InstanceSummary & { resolved?: Array<{ field: string; from: string; version: string }> }>
  editInstance?(input: {
    instanceId: InstanceId
    name?: string
    minecraft?: string
    fabricLoader?: string
    forge?: string
    quiltLoader?: string
    neoForged?: string
    clearOtherLoaders?: boolean
    noLoader?: boolean
    java?: string
    minMemory?: number
    maxMemory?: number
  }): Promise<InstanceSummary & { resolved?: Array<{ field: string; from: string; version: string }> }>
  duplicateInstance?(id: InstanceId): Promise<{ instanceId: InstanceId; from: InstanceId }>
  deleteInstance(id: InstanceId, deleteFiles: boolean): Promise<void>
  listAccounts(): Promise<AccountSummary[]>
  searchModrinth(input: {
    query: string
    instanceId?: InstanceId
    projectType?: ModrinthProjectType
    gameVersion?: string
    loader?: 'forge' | 'neoforge' | 'fabric' | 'quilt'
    all?: boolean
    categories?: string[]
    license?: string
    environment?: 'client' | 'server'
    index?: 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated'
    page?: number
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    query: string
    context: { minecraft: string; loaders: string[] }
    total: number
    page?: number
    pageSize?: number
    totalPages?: number
    hits: Array<{
      projectId: string
      slug: string
      title: string
      description: string
      projectType: string
      best: ModrinthVersionChoice | null
      installRef?: string
    }>
    presentation?: AgentMarketProjectListPresentation
  }>
  listModrinthVersions(input: {
    project: string
    instanceId?: InstanceId
    gameVersion?: string
    loader?: 'forge' | 'neoforge' | 'fabric' | 'quilt'
    all?: boolean
    featured?: boolean
    page?: number
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    project: string
    context: { minecraft: string; loaders: string[] }
    total?: number
    page?: number
    pageSize?: number
    versions: ModrinthVersionChoice[]
  }>
  searchCurseforge?(input: {
    query: string
    instanceId?: InstanceId
    classId?: number
    category?: number
    slug?: string
    gameVersion?: string
    loader?: 'forge' | 'neoforge' | 'fabric' | 'quilt'
    all?: boolean
    sort?: number
    order?: 'asc' | 'desc'
    page?: number
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    query: string
    classId: number
    context: { minecraft: string; loaders: string[] }
    total: number
    page?: number
    pageSize?: number
    totalPages?: number
    hits: Array<{
      projectId: number
      slug: string
      name: string
      summary: string
      classId?: number
      downloadCount: number
      latestFiles: CurseforgeFileSummary[]
    }>
    presentation?: AgentMarketProjectListPresentation
  }>
  listCurseforgeFiles?(input: {
    projectId: number
    instanceId?: InstanceId
    gameVersion?: string
    loader?: 'forge' | 'neoforge' | 'fabric' | 'quilt'
    all?: boolean
    page?: number
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    projectId: number
    context: { minecraft: string; loaders: string[] }
    page?: number
    pageSize?: number
    files: CurseforgeFileSummary[]
  }>
  planMarket(input: {
    instanceId: InstanceId
    ref: string
    includeOptional?: string[]
    signal?: AbortSignal
  }): Promise<DependencyPlan>
  stageMarket(input: {
    instanceId: InstanceId
    ref: string
    kind?: InstallResourceKind
    dependencies?: 'required' | 'none'
    includeOptional?: string[]
    signal?: AbortSignal
  }): Promise<{ staged: boolean; policy: 'required' | 'none'; files: string[]; plan: DependencyPlan }>
  installStatus(
    instanceId: InstanceId,
  ): Promise<{ pending: boolean; files: string[]; oldFiles: string[] }>
  discardInstall?(instanceId: InstanceId): Promise<{ discarded: boolean }>
  applyInstall(
    instanceId: InstanceId,
    signal: AbortSignal,
    side?: 'client' | 'server' | 'both',
  ): Promise<{
    applied: number
    side?: 'client' | 'server' | 'both'
    server?: { copied: string[]; skipped: Array<{ path: string; reason: string; environment?: string }> }
  }>
  importModpack(modpackPath: string, signal: AbortSignal): Promise<{ instanceId: InstanceId }>
  installRuntime(
    instanceId: InstanceId,
    signal: AbortSignal,
    side?: 'client' | 'server',
  ): Promise<{ version: string; side: 'client' | 'server' }>
  launch(
    instanceId: InstanceId,
    signal: AbortSignal,
    options?: { side?: 'client' | 'server'; user?: string },
  ): Promise<{ pid: number }>
  listProcesses(instanceId: InstanceId): Promise<LauncherProcess[]>
  stopProcess(instanceId: InstanceId, pid: number, force?: boolean): Promise<void>
  readLog(
    instanceId: InstanceId,
    name: string,
    side?: 'client' | 'server',
  ): Promise<{ exists: boolean; content: string }>
  diagnoseMods?(instanceId: InstanceId): Promise<{
    status: 'compatible' | 'issues' | 'pending'
    checkedMods: number
    incompatibilities: Array<{
      mod: string
      dependency: string
      installedVersion?: string
      required: string | string[]
      compatible: boolean | 'maybe'
      optional?: boolean
    }>
    loaderIncompatibilities: Array<{
      mod: string
      file: string
      supportedLoaders: string[]
    }>
    duplicates: Array<{
      mod: string
      files: string[]
    }>
    guidance: string[]
  }>
  listJava?(): Promise<JavaSummary[]>
  listResourcePacks?(instanceId: InstanceId): Promise<ResourcePackSummary[]>
  listShaderPacks?(instanceId: InstanceId): Promise<ShaderPackSummary[]>
  listSaves?(instanceId: InstanceId): Promise<SaveSummary[]>
  getCustomCss?(): Promise<CustomCssState>
  setCustomCss?(input: { css?: string; enabled?: boolean }): Promise<CustomCssState>
  toggleResource?(input: {
    instanceId: InstanceId
    kind: ToggleResourceKind
    name: string
    action: ToggleResourceAction
  }): Promise<{
    ok: boolean
    kind: ToggleResourceKind
    action: ToggleResourceAction
    fileName?: string
    path?: string
    stagedRemoval?: boolean
  }>
  getSystemInfo?(): Promise<SystemInfoSummary>
  getVersionMetadata?(input: {
    kind: 'minecraft' | 'fabric' | 'forge' | 'quilt' | 'neoforge'
    instanceId?: InstanceId
    minecraft?: string
    type?: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
    includeSnapshots?: boolean
    refresh?: boolean
    limit?: number
  }): Promise<VersionMetadataResult>
  listLocalVersions?(): Promise<LocalVersionSummary[]>
  listLaunches?(instanceId: InstanceId): Promise<LaunchHistorySummary[]>
  readLaunchEvidence?(input: {
    instanceId: InstanceId
    launchId: string
    evidence: LaunchEvidenceName
    tailLines?: number
  }): Promise<LaunchEvidenceResult>
  importWorld?(input: {
    instanceId: InstanceId
    path: string
    name?: string
  }): Promise<{ path: string }>
  exportWorld?(input: {
    instanceId: InstanceId
    world: string
    destination: string
    zip?: boolean
  }): Promise<{ destination: string; zip: boolean }>
  cloneWorld?(input: {
    instanceId: InstanceId
    world: string
    name?: string
    destinationInstanceId?: InstanceId
  }): Promise<{ world: string; name?: string; destinationInstanceId: InstanceId }>
}
