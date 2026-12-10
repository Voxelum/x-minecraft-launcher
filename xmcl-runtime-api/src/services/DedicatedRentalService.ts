import type { ServiceKey } from './Service'

export interface DedicatedRentalOffer {
  offerId: string
  version: number
  displayName: string
  provider: 'lightnode'
  regionCode: string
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
  sshPort: number
  sshHostFingerprint?: string
  sshPinnedAt?: string
  enrollmentConsumed?: boolean
  savedRevisionId?: string
  lastError?: string | null
  lastHeartbeatAt?: string
  leaseExpiresAt: string
  usage: DedicatedRentalUsage
  createdAt: string
  readyAt?: string
  stoppedAt?: string
  releasedAt?: string
  updatedAt: string
}

export interface DedicatedRentalServiceRecord {
  serviceId: string
  accountId: string
  name: string
  offer: DedicatedRentalOffer
  status: 'active' | 'cancelled'
  generation: number
  activeAllocationId?: string | null
  canonical?: DedicatedRentalCanonicalSnapshot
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
  listDedicatedRentalOffers(): Promise<DedicatedRentalOffer[]>
  listDedicatedRentalServices(): Promise<DedicatedRentalServiceRecord[]>
  getDedicatedRentalService(serviceId: string): Promise<DedicatedRentalServiceDetail>
  createDedicatedRentalService(input: {
    offerId: string
    offerVersion: number
    name?: string
    idempotencyKey: string
  }): Promise<DedicatedRentalServiceRecord>
  startDedicatedRentalService(
    serviceId: string,
    idempotencyKey: string,
  ): Promise<DedicatedRentalAllocation>
  reconcileDedicatedRentalService(serviceId: string): Promise<DedicatedRentalReconcileResult>
  bootstrapDedicatedRentalService(serviceId: string): Promise<DedicatedRentalBootstrapResult>
  stopDedicatedRentalService(
    serviceId: string,
    idempotencyKey: string,
  ): Promise<DedicatedRentalAllocation>
  releaseDedicatedRentalService(
    serviceId: string,
    forceEmergency?: boolean,
  ): Promise<DedicatedRentalReleaseResult>
}

export const DedicatedRentalServiceKey: ServiceKey<DedicatedRentalService> =
  'DedicatedRentalService'
