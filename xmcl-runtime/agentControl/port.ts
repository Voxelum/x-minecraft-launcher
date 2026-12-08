import type { InstanceId } from '@xmcl/runtime-api'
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
    java?: string
    minMemory?: number
    maxMemory?: number
  }): Promise<InstanceSummary & { resolved?: Array<{ field: string; from: string; version: string }> }>
  deleteInstance(id: InstanceId, deleteFiles: boolean): Promise<void>
  listAccounts(): Promise<AccountSummary[]>
  searchModrinth(input: {
    query: string
    instanceId?: InstanceId
    projectType?: ModrinthProjectType
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    query: string
    context: { minecraft: string; loaders: string[] }
    total: number
    hits: Array<{
      projectId: string
      slug: string
      title: string
      description: string
      projectType: string
      best: ModrinthVersionChoice | null
    }>
  }>
  listModrinthVersions(input: {
    project: string
    instanceId?: InstanceId
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    project: string
    context: { minecraft: string; loaders: string[] }
    versions: ModrinthVersionChoice[]
  }>
  searchCurseforge?(input: {
    query: string
    instanceId?: InstanceId
    classId?: number
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    query: string
    classId: number
    context: { minecraft: string; loaders: string[] }
    total: number
    hits: Array<{
      projectId: number
      slug: string
      name: string
      summary: string
      classId?: number
      downloadCount: number
      latestFiles: CurseforgeFileSummary[]
    }>
  }>
  listCurseforgeFiles?(input: {
    projectId: number
    instanceId?: InstanceId
    limit?: number
    signal?: AbortSignal
  }): Promise<{
    projectId: number
    context: { minecraft: string; loaders: string[] }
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
}
