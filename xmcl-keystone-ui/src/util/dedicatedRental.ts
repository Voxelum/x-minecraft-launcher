import type {
  DedicatedRentalAllocation,
  DedicatedRentalAllocationStage,
  DedicatedRentalService,
  DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

export function formatDedicatedServerAddress(
  allocation?: Pick<DedicatedRentalAllocation, 'ip' | 'mcPort'>,
): string {
  if (!allocation?.ip) return ''
  return allocation.mcPort && allocation.mcPort !== 25565
    ? `${allocation.ip}:${allocation.mcPort}`
    : allocation.ip
}

export function isDedicatedServerTransitional(stage?: DedicatedRentalAllocationStage): boolean {
  return (
    stage === 'creating' ||
    stage === 'bootstrapping' ||
    stage === 'enrolled' ||
    stage === 'stopping' ||
    stage === 'saved' ||
    stage === 'releasing'
  )
}

export function formatDedicatedMoney(currency: string, amountMinor: number, locale: string): string {
  const fractionDigits =
    new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    amountMinor / 10 ** fractionDigits,
  )
}

export async function advanceDedicatedServerStep(
  serviceApi: Pick<
    DedicatedRentalService,
    'reconcileDedicatedRentalService' | 'bootstrapDedicatedRentalService' | 'releaseDedicatedRentalService'
  >,
  record: DedicatedRentalServiceRecord,
  bootstrappedAllocationIds: Set<string>,
): Promise<void> {
  const alloc = record.activeAllocation
  if (!alloc) return
  if (alloc.stage === 'creating') {
    await serviceApi.reconcileDedicatedRentalService(record.serviceId)
    return
  }
  if (alloc.stage === 'bootstrapping') {
    if (!alloc.ip) {
      await serviceApi.reconcileDedicatedRentalService(record.serviceId)
      return
    }
    if (!bootstrappedAllocationIds.has(alloc.allocationId)) {
      bootstrappedAllocationIds.add(alloc.allocationId)
      try {
        await serviceApi.bootstrapDedicatedRentalService(record.serviceId)
      } catch (err) {
        bootstrappedAllocationIds.delete(alloc.allocationId)
        throw err
      }
    }
    return
  }
  if (alloc.stage === 'saved') {
    await serviceApi.releaseDedicatedRentalService(record.serviceId)
    return
  }
  if (alloc.stage === 'releasing') {
    await serviceApi.reconcileDedicatedRentalService(record.serviceId)
  }
}
