import type {
  AgentMarketProjectListPresentation,
  DedicatedRentalAllocation,
  DedicatedRentalBootstrapResult,
  DedicatedRentalCatalog,
  DedicatedRentalConsoleCommandResult,
  DedicatedRentalConsoleSnapshot,
  DedicatedRentalDeployInstanceResult,
  DedicatedRentalDiagnosticsSnapshot,
  DedicatedRentalReconcileResult,
  DedicatedRentalReleaseResult,
  DedicatedRentalServiceDetail,
  DedicatedRentalServiceRecord,
  DedicatedRentalUpdateInput,
  DedicatedRentalWorldDownloadResult,
  InstanceId,
} from '@xmcl/runtime-api'
import type { DependencyPlan } from './dependencies'
import type { HttpFetchInput, HttpFetchResult } from './httpFetch'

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

export interface LocalSkinSummary {
  id: string
  name: string
  url: string
  slim: boolean
  dateAdded: number
}

export interface AccountSkinDetails {
  userId: string
  username: string
  authority: string
  profileId: string
  profileName: string
  skinUrl?: string
  slim: boolean
  uploadable: boolean
  invalidated?: boolean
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
    vmOptions?: string[]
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
  }): Promise<{
    staged: boolean
    policy: 'required' | 'none'
    files: string[]
    oldFiles?: string[]
    guidance?: string
    plan: DependencyPlan
  }>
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
    name?: string
    names?: string[]
    action: ToggleResourceAction
  }): Promise<{
    ok: boolean
    kind: ToggleResourceKind
    action: ToggleResourceAction
    fileName?: string
    path?: string
    stagedRemoval?: boolean
    toggled?: Array<{ fileName: string; path: string }>
    notFound?: string[]
    count?: number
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

  // Allowlisted HTTP fetch & VFS removal
  httpFetch?(input: HttpFetchInput & { signal?: AbortSignal }): Promise<HttpFetchResult>
  vfsRm?(input: {
    instanceId?: InstanceId
    path: string
    changesRoot: string
    forbiddenRoots?: readonly string[]
    signal?: AbortSignal
  }): Promise<Record<string, unknown>>

  // Local versions / world / game
  refreshVersion?(input: {
    id?: string
    side?: 'client' | 'server'
  }): Promise<{ ok: true; kind: 'client' | 'server'; refreshed: string; count: number }>
  deleteVersion?(input: { id: string }): Promise<{ ok: true; deleted: string }>
  openVersion?(input: { id?: string }): Promise<{ ok: boolean; version: string | null }>
  linkServerWorld?(input: {
    instanceId?: InstanceId
    saveName: string
  }): Promise<{ ok: true; linked: string }>
  waitForGame?(input: {
    instanceId?: InstanceId
    pid?: number
    waitFor?: 'exit' | 'ready'
    timeoutMs?: number
    signal?: AbortSignal
  }): Promise<Record<string, unknown>>
  diagnoseClient?(input: {
    instanceId?: InstanceId
    lines?: number
    crashReportName?: string
    launchId?: string
  }): Promise<Record<string, unknown>>
  searchClientLogs?(input: {
    instanceId?: InstanceId
    source?: 'all' | 'latest' | 'debug' | 'crash_reports' | 'hs_err' | 'rotated'
    fileName?: string
    query?: string
    ignoreCase?: boolean
    contextLines?: number
    tailLines?: number
    limit?: number
    offset?: number
  }): Promise<Record<string, unknown>>

  // Local server & remote server
  deployServerMods?(input: {
    instanceId?: InstanceId
    files?: string[]
    excludeMods?: string[]
    compatible?: boolean
  }): Promise<{ ok?: true; deployed: number; excluded?: string[]; files?: string[]; note?: string }>
  diagnoseServer?(input: {
    instanceId?: InstanceId
    target?: 'auto' | 'local' | 'remote' | 'together'
    serviceId?: string
    lines?: number
    crashReportName?: string
  }): Promise<Record<string, unknown>>
  searchServerLogs?(input: {
    instanceId?: InstanceId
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
  }): Promise<Record<string, unknown>>
  inspectServerMods?(input: {
    instanceId?: InstanceId
    scope?: 'server' | 'client' | 'both'
    query?: string
    clientOnlyOnly?: boolean
    limit?: number
  }): Promise<Record<string, unknown>>
  waitForServerReady?(input: {
    instanceId?: InstanceId
    target?: 'auto' | 'local' | 'remote' | 'together'
    serviceId?: string
    timeoutMs?: number
    signal?: AbortSignal
  }): Promise<Record<string, unknown>>
  backupServerWorld?(input: {
    instanceId?: InstanceId
    label?: string
  }): Promise<{ ok: true; backupPath: string; sizeBytes: number; worldPath: string }>
  startServer?(input: {
    instanceId?: InstanceId
    nogui?: boolean
    version?: string
    signal?: AbortSignal
  }): Promise<{ ok?: boolean; version?: string; error?: string }>
  stopServer?(input: {
    instanceId?: InstanceId
    force?: boolean
  }): Promise<{ ok: true }>
  sendServerConsoleCommand?(input: {
    instanceId?: InstanceId
    command: string
    pid?: number
  }): Promise<{ ok: true; pid: number; command: string }>
  testRemoteServer?(input: { instanceId?: InstanceId }): Promise<unknown>
  runRemoteService?(input: {
    instanceId?: InstanceId
    action: 'install' | 'uninstall' | 'start' | 'stop' | 'restart'
  }): Promise<unknown>
  getRemoteServerStatus?(input: { instanceId?: InstanceId }): Promise<unknown>
  readRemoteServerLogs?(input: {
    instanceId?: InstanceId
    lines?: number
    source?: 'latest' | 'debug' | 'journal' | 'crash_report' | 'hs_err'
    fileName?: string
  }): Promise<{ lines: number; source?: string; fileName?: string; truncated?: boolean; content: string }>
  sendRemoteServerConsoleCommand?(input: {
    instanceId?: InstanceId
    command: string
  }): Promise<{ ok: boolean; message?: string; command?: string }>
  readRemoteServerFile?(input: { instanceId?: InstanceId; file: string }): Promise<{ file: string; content: string }>
  writeRemoteServerFile?(input: {
    instanceId?: InstanceId
    file: string
    content: string
  }): Promise<{ ok: true; file: string }>
  deployRemoteServer?(input: {
    instanceId?: InstanceId
    previewOnly?: boolean
    policies?: Partial<Record<'config' | 'mods' | 'world' | 'extra', 'mirror' | 'overlay' | 'initialize' | 'preserve'>>
    signal?: AbortSignal
  }): Promise<unknown>

  // Java & Instance diagnostics/repair
  diagnoseJava?(input: { instanceId?: InstanceId }): Promise<Record<string, unknown>>
  installJava?(input: {
    instanceId?: InstanceId
    majorVersion?: number
  }): Promise<Record<string, unknown>>
  diagnoseInstance?(input: { instanceId?: InstanceId }): Promise<Record<string, unknown>>
  repairInstance?(input: { instanceId?: InstanceId }): Promise<Record<string, unknown>>

  // Mod maintenance
  checkModDependencies?(input: {
    instanceId?: InstanceId
    signal?: AbortSignal
  }): Promise<{ missing: Array<{ file: string; requiredBy: string }>; error?: string }>
  installModDependencies?(input: {
    instanceId?: InstanceId
    signal?: AbortSignal
  }): Promise<Record<string, unknown>>
  scanUnusedMods?(input: {
    instanceId?: InstanceId
    signal?: AbortSignal
  }): Promise<{ unused: Array<{ path: string }>; error?: string }>
  checkModUpdates?(input: {
    instanceId?: InstanceId
    policy?: 'modrinth' | 'curseforge' | 'curseforgeOnly' | 'modrinthOnly'
    skipVersion?: boolean
    releaseOnly?: boolean
    signal?: AbortSignal
  }): Promise<{
    updates: Array<{ mod: string; from: string; to: string; source: 'modrinth' | 'curseforge' }>
    error?: string
  }>
  stageModUpdates?(input: {
    instanceId?: InstanceId
    policy?: 'modrinth' | 'curseforge' | 'curseforgeOnly' | 'modrinthOnly'
    skipVersion?: boolean
    releaseOnly?: boolean
    mods?: string[]
    signal?: AbortSignal
  }): Promise<Record<string, unknown>>

  /** Game data root path (contains `versions/`, `assets/`, `resourcepacks/`) for inspecting vanilla & mod assets. */
  gameDataPath?(): string

  // Player skins (Local Closet + Account Skin Upload)
  listLocalSkins?(): Promise<{ skins: LocalSkinSummary[]; equippedSkinIds: Record<string, string> }>
  resolvePlayerSkin?(input: { username: string; authority?: string }): Promise<{ url: string; slim: boolean; authority: string }>
  saveLocalSkin?(input: { name: string; source: string; slim: boolean }): Promise<LocalSkinSummary>
  updateLocalSkin?(input: { id: string; name?: string; slim?: boolean }): Promise<LocalSkinSummary>
  removeLocalSkin?(input: { id: string }): Promise<{ ok: true }>
  setEquippedLocalSkin?(input: { account: string; id: string }): Promise<{ ok: true }>
  getAccountSkinDetails?(input?: { userId?: string }): Promise<AccountSkinDetails[]>
  uploadAccountSkin?(input: {
    userId?: string
    gameProfileId?: string
    skinUrl: string
    slim: boolean
  }): Promise<{ ok: true; userId: string; profileId: string; profileName: string; authority: string; slim: boolean }>

  // Dedicated Rental Servers (Together Cloud Dedicated Servers)
  getDedicatedRentalCatalog?(): Promise<DedicatedRentalCatalog>
  listDedicatedRentalServices?(): Promise<DedicatedRentalServiceRecord[]>
  getDedicatedRentalService?(serviceId: string): Promise<DedicatedRentalServiceDetail>
  createDedicatedRentalService?(input: {
    offerId: string
    offerVersion: number
    name?: string
    subdomain?: string
    idempotencyKey?: string
  }): Promise<DedicatedRentalServiceRecord>
  updateDedicatedRentalService?(
    serviceId: string,
    input: DedicatedRentalUpdateInput,
  ): Promise<DedicatedRentalServiceRecord>
  deployInstanceToDedicatedRental?(input: {
    serviceId: string
    instanceId?: InstanceId
    onlineMode?: boolean
    motd?: string
    maxPlayers?: number
    selectedModPaths?: string[]
    excludeMods?: string[]
  }): Promise<DedicatedRentalDeployInstanceResult>
  startDedicatedRentalService?(input: {
    serviceId: string
    idempotencyKey?: string
  }): Promise<DedicatedRentalAllocation>
  advanceDedicatedRentalService?(input: {
    serviceId: string
    action: 'reconcile' | 'bootstrap' | 'release'
    forceEmergency?: boolean
  }): Promise<DedicatedRentalReconcileResult | DedicatedRentalBootstrapResult | DedicatedRentalReleaseResult>
  stopDedicatedRentalService?(input: {
    serviceId: string
    idempotencyKey?: string
  }): Promise<DedicatedRentalAllocation>
  getDedicatedRentalConsole?(serviceId: string): Promise<DedicatedRentalConsoleSnapshot>
  getDedicatedRentalDiagnostics?(serviceId: string): Promise<DedicatedRentalDiagnosticsSnapshot>
  sendDedicatedRentalConsoleCommand?(input: {
    serviceId: string
    command: string
  }): Promise<DedicatedRentalConsoleCommandResult>
  getDedicatedRentalWorldDownload?(serviceId: string): Promise<DedicatedRentalWorldDownloadResult>
  resetDedicatedRentalWorld?(serviceId: string): Promise<DedicatedRentalServiceRecord>
  cancelDedicatedRentalService?(serviceId: string): Promise<DedicatedRentalServiceRecord>

  // Together Home P2P / Multiplayer Diagnostics (read-only)
  getMultiplayerStatus?(): Promise<Record<string, unknown>>
  getMultiplayerNetworkDiagnostics?(input?: { refreshNat?: boolean }): Promise<Record<string, unknown>>
  readMultiplayerLogs?(input?: { tailLines?: number; filter?: string }): Promise<{
    path: string
    lines: string[]
    totalLines: number
    truncated: boolean
  }>
}
