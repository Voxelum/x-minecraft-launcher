import type { ServiceKey } from './Service'

export interface DedicatedRentalOffer {
  offerId: string
  version: number
  displayName: string
  tier?: 'camp' | 'lodge' | 'village'
  description?: string
  recommendedPlayers?: string
  provider: 'azure-aci' | 'lightnode' | (string & {})
  billingMode?: 'hourly' | 'monthly_flat'
  regionCode: string
  regionName?: string
  regionGroup?: string
  continent?: 'asia' | 'europe' | 'north-america' | 'south-america' | string
  availabilityStatus?: 'available' | 'coming_soon'
  zoneCode: string
  packageCode: string
  vcpu: number
  memoryGiB: number
  maxStorageGiB: number
  currency: string
  monthlyBaseMinor: number
  hourlyMinor: number
  minimumSeconds: number
}

export interface DedicatedRentalCatalog {
  offers: DedicatedRentalOffer[]
  dnsBaseDomain?: string
  recommendedRegionCode?: string
  clientCountry?: string
}

export type DedicatedRentalAllocationStage =
  | 'creating'
  | 'bootstrapping'
  | 'enrolled'
  | 'ready'
  | 'stopping'
  | 'saved'
  | 'releasing'
  | 'released'
  | 'failed'

export interface DedicatedRentalCanonicalSnapshot {
  revisionId: string
  allocationId: string
  generation: number
  blobKey: string
  sha256: string
  sizeBytes: number
  committedAt: string
}

export interface DedicatedRentalUsage {
  reachedReadiness: boolean
  actualSeconds: number
  minimumAdjustmentSeconds: number
  exactNumerator: string
  denominator: 3600
  chargedMinor: number
  finalized: boolean
}

export interface DedicatedRentalAllocation {
  allocationId: string
  serviceId: string
  accountId: string
  generation: number
  offer: DedicatedRentalOffer
  stage: DedicatedRentalAllocationStage
  desiredState: 'running' | 'stop'
  authorizationId: string
  reservedMinor: number
  instanceName: string
  instanceId?: string
  createTaskUUID?: string
  deleteTaskUUID?: string
  ip?: string
  mcPort: number
  sshPort?: number
  sshHostFingerprint?: string
  sshPinnedAt?: string
  enrollmentConsumed?: boolean
  savedRevisionId?: string
  lastError?: string | null
  lastHeartbeatAt?: string
  onlinePlayers?: number
  onlinePlayerNames?: string[]
  idleSince?: string
  stopReason?: string
  consoleTail?: string[]
  leaseExpiresAt: string
  graceStartedAt?: string
  graceExpiresAt?: string
  usage: DedicatedRentalUsage
  createdAt: string
  readyAt?: string
  stoppedAt?: string
  releasedAt?: string
  updatedAt: string
}

export type DedicatedRentalLoaderKind = 'vanilla' | 'fabric' | 'forge' | 'neoforge' | 'quilt' | 'paper'

export interface DedicatedRentalRemoteModRef {
  provider: 'modrinth' | 'curseforge'
  projectId: string
  fileId: string
  path: string
  filename?: string
  sha256?: string
}

export interface DedicatedRentalResolvedMod {
  provider: 'modrinth' | 'curseforge'
  projectId: string
  fileId: string
  path: string
  url: string
  sha256?: string
  sha512?: string
  sha1?: string
  sizeBytes?: number
}

export interface DedicatedRentalModpackConfig {
  minecraftVersion: string
  loader: {
    kind: DedicatedRentalLoaderKind
    version?: string
    jarUrl: string
    jarSha256?: string
    jarSha1?: string
  }
  bundleBlobKey?: string
  bundleSha256?: string
  bundleSizeBytes?: number
  remoteMods: DedicatedRentalResolvedMod[]
  onlineMode?: boolean
  motd?: string
  maxPlayers?: number
  viewDistance?: number
  difficulty?: string
  gamemode?: string
  pvp?: boolean
  whitelistEnabled?: boolean
  updatedAt: string
}

export interface DedicatedRentalLocalMigrationSummary {
  hasServerConfig: boolean
  eulaAccepted: boolean
  selectedModCount?: number
  motd?: string
  maxPlayers?: number
  onlineMode?: boolean
  configFileCount: number
  localServerWorld?: {
    path: string
    name: string
    sizeBytes: number
  }
  saves: Array<{
    path: string
    name: string
    sizeBytes: number
  }>
}

export interface DedicatedRentalWorldUploadResult {
  service: DedicatedRentalServiceRecord
  sizeBytes: number
  sha256: string
  revisionId?: string
}

export interface DedicatedRentalDeployInstanceResult {
  service: DedicatedRentalServiceRecord
  minecraftVersion: string
  loaderKind: DedicatedRentalLoaderKind
  loaderVersion?: string
  remoteModCount: number
  bundledModCount: number
  bundledConfigCount: number
  bundleSizeBytes: number
  skippedClientOnlyMods: string[]
  usedLocalModSelection?: boolean
}

export interface DedicatedRentalUpdateInput {
  name?: string
  subdomain?: string
  idleAutoStopMinutes?: number
  onlineMode?: boolean
  motd?: string
  maxPlayers?: number
  viewDistance?: number
  difficulty?: string
  gamemode?: string
  pvp?: boolean
  whitelistEnabled?: boolean
}

export interface DedicatedRentalConsoleSnapshot {
  allocationId?: string
  stage?: string
  lines: string[]
  onlinePlayers?: number
  onlinePlayerNames?: string[]
  lastError?: string | null
}

export interface DedicatedRentalDiagnosticFile {
  name: string
  sizeBytes?: number
  updatedAt?: string
  content: string
  truncated?: boolean
}

export interface DedicatedRentalDiagnosticsSnapshot {
  allocationId?: string
  capturedAt?: string
  stage?: string
  reason?: string
  lastError?: string | null
  stopReason?: string | null
  exitCode?: number | null
  signal?: string | null
  oomKilled?: boolean
  consoleTail: string[]
  latestLogTail?: string[]
  debugLogTail?: string[]
  crashReports: DedicatedRentalDiagnosticFile[]
  hsErrLog?: DedicatedRentalDiagnosticFile | null
  mods?: string[]
}

export interface DedicatedRentalConsoleCommandResult {
  ok: true
  commandId: string
}

export interface DedicatedRentalRecoveryDownload {
  source: 'recovery'
  revisionId: string
}

export interface DedicatedRentalWorldDownloadResult {
  source?: 'canonical' | 'recovery' | 'previous'
  url: string
  revisionId: string
  sizeBytes: number
  sha256: string
  committedAt: string
  expiresAt: string
}

export interface DedicatedRentalFundingSummary {
  poolAvailableMinor: number
  poolReservedMinor: number
  currency: string
  estimatedHoursFromPool: number
  shareCode?: string
  shareEnabled: boolean
  totalContributedMinor: number
  contributionCount: number
}

export interface DedicatedRentalFundingLinkResult {
  shareEnabled: boolean
  shareCode?: string
  shareOrigin?: string
  poolAvailableMinor?: number
  poolReservedMinor?: number
  currency?: string
  estimatedHoursFromPool?: number
  totalContributedMinor?: number
  contributionCount?: number
}

export interface DedicatedRentalServiceRecord {
  serviceId: string
  accountId: string
  name: string
  subdomain?: string
  hostname?: string
  offer: DedicatedRentalOffer
  status: 'active' | 'cancelled' | 'past_due'
  generation: number
  idleAutoStopMinutes?: number
  saveStatus?: 'saving' | 'recovery_required' | 'saved'
  activeAllocationId?: string | null
  canonical?: DedicatedRentalCanonicalSnapshot
  recoverySnapshot?: DedicatedRentalCanonicalSnapshot
  modpack?: DedicatedRentalModpackConfig
  funding?: DedicatedRentalFundingSummary
  currentPeriodStartedAt: string
  currentPeriodEndsAt: string
  createdAt: string
  updatedAt: string
  activeAllocation?: DedicatedRentalAllocation
}

export interface DedicatedRentalServiceDetail {
  service: DedicatedRentalServiceRecord
  activeAllocation?: DedicatedRentalAllocation
}

export interface DedicatedRentalReconcileResult {
  allocationId: string
  providerFound: boolean
  instanceId?: string
  status?: string
  pendingStatus?: string
  ip?: string | null
  stage: DedicatedRentalAllocationStage
  charged?: { currency: string; amountMinor: number }
  releasedReservation?: { currency: string; amountMinor: number }
}

export interface DedicatedRentalBootstrapResult {
  ok: true
  allocationId: string
  ip: string
  pinnedHostFingerprint: string
}

export interface DedicatedRentalReleaseResult {
  ok: true
  allocationId: string
  confirmedAbsent: boolean
  stage: DedicatedRentalAllocationStage
  charged?: { currency: string; amountMinor: number }
  releasedReservation?: { currency: string; amountMinor: number }
}

export interface DedicatedRentalService {
  getDedicatedRentalCatalog(): Promise<DedicatedRentalCatalog>
  listDedicatedRentalServices(): Promise<DedicatedRentalServiceRecord[]>
  getDedicatedRentalService(serviceId: string): Promise<DedicatedRentalServiceDetail>
  createDedicatedRentalService(input: {
    offerId: string
    offerVersion: number
    name?: string
    subdomain?: string
    idempotencyKey: string
  }): Promise<DedicatedRentalServiceRecord>
  updateDedicatedRentalSubdomain(
    serviceId: string,
    subdomain: string,
  ): Promise<DedicatedRentalServiceRecord>
  updateDedicatedRentalService(
    serviceId: string,
    input: DedicatedRentalUpdateInput,
  ): Promise<DedicatedRentalServiceRecord>
  cancelDedicatedRentalService(serviceId: string): Promise<DedicatedRentalServiceRecord>
  getDedicatedRentalConsole(serviceId: string): Promise<DedicatedRentalConsoleSnapshot>
  getDedicatedRentalDiagnostics(serviceId: string): Promise<DedicatedRentalDiagnosticsSnapshot>
  sendDedicatedRentalConsoleCommand(
    serviceId: string,
    command: string,
  ): Promise<DedicatedRentalConsoleCommandResult>
  getDedicatedRentalWorldDownload(serviceId: string, recovery?: DedicatedRentalRecoveryDownload): Promise<DedicatedRentalWorldDownloadResult>
  resetDedicatedRentalWorld(serviceId: string): Promise<DedicatedRentalServiceRecord>
  startDedicatedRentalService(
    serviceId: string,
    idempotencyKey: string,
  ): Promise<DedicatedRentalAllocation>
  reconcileDedicatedRentalService(serviceId: string): Promise<DedicatedRentalReconcileResult>
  bootstrapDedicatedRentalService(serviceId: string): Promise<DedicatedRentalBootstrapResult>
  stopDedicatedRentalService(
    serviceId: string,
    idempotencyKey: string,
    /** Pin the request to the run shown to the user. Omitted by legacy callers. */
    generation?: number,
  ): Promise<DedicatedRentalAllocation>
  releaseDedicatedRentalService(
    serviceId: string,
    forceEmergency?: boolean,
  ): Promise<DedicatedRentalReleaseResult>
  getDedicatedRentalFundingLink(serviceId: string): Promise<DedicatedRentalFundingLinkResult>
  enableDedicatedRentalFundingLink(
    serviceId: string,
    options?: { rotate?: boolean },
  ): Promise<DedicatedRentalFundingLinkResult>
  disableDedicatedRentalFundingLink(serviceId: string): Promise<DedicatedRentalFundingLinkResult>
  /**
   * Inspects local server configuration (`instance.serverConfig`, `server/world`,
   * `saves/*`, `config/*`, `server/eula.txt`) to preview what will migrate when
   * switching an instance from localhost to XMCL Together.
   */
  inspectLocalServerMigration(instancePath: string): Promise<DedicatedRentalLocalMigrationSummary>
  /**
   * Archives a local world directory (`server/world` or `saves/<name>`) as `.tar.gz`
   * containing `world/...` and uploads it to the stopped Together dedicated server.
   */
  uploadDedicatedRentalWorld(input: {
    serviceId: string
    sourcePath: string
  }): Promise<DedicatedRentalWorldUploadResult>
  /**
   * Builds a lean `.xmcl-server-bundle` ZIP from a local launcher instance:
   * - Known Modrinth / CurseForge mods with public download URLs are omitted from
   *   the ZIP and sent as trusted `(provider, projectId, fileId, path)` references
   *   so the cloud VM downloads them directly from official CDNs.
   * - Local/custom mods, CurseForge opt-out mods, and server configs (`config/`,
   *   `defaultconfigs/`, `kubejs/`, `scripts/`, `datapacks/`, etc.) are packed into
   *   the lean ZIP and uploaded to Azure Blob SAS.
   * - When `selectedModPaths` is provided (e.g. from `instance.serverConfig.mods`),
   *   only those verified server mods are deployed instead of scanning every mod.
   */
  deployInstanceToDedicatedRental(input: {
    serviceId: string
    instancePath: string
    onlineMode?: boolean
    motd?: string
    maxPlayers?: number
    selectedModPaths?: string[]
  }): Promise<DedicatedRentalDeployInstanceResult>
}

export const DedicatedRentalServiceKey: ServiceKey<DedicatedRentalService> =
  'DedicatedRentalService'
