import { describe, expect, it, vi } from 'vitest'
import type { DedicatedRentalServiceRecord } from '@xmcl/runtime-api'
import {
  advanceDedicatedServerStep,
  formatDedicatedMoney,
  formatDedicatedServerAddress,
  isDedicatedServerTransitional,
  isValidDedicatedSubdomain,
  resolveDedicatedOfferTierMeta,
  suggestDefaultSubdomain,
} from './dedicatedRental'

const offer = {
  offerId: 'dedicated-tpe-4g',
  version: 1,
  displayName: 'Dedicated 2 vCPU / 4 GiB (Taipei II)',
  provider: 'lightnode' as const,
  regionCode: 'cn-taiwan-2',
  zoneCode: 'cn-taiwan-2-a',
  packageCode: 'intel-c2m4-bgp-t2000-s50-d100',
  vcpu: 2,
  memoryGiB: 4,
  maxStorageGiB: 10,
  currency: 'USD',
  monthlyBaseMinor: 499,
  hourlyMinor: 25,
  minimumSeconds: 3600,
}

function makeRecord(
  stage: NonNullable<DedicatedRentalServiceRecord['activeAllocation']>['stage'],
  ip?: string,
): DedicatedRentalServiceRecord {
  return {
    serviceId: 'dsvc_1',
    accountId: 'acct_1',
    name: 'Taipei SMP',
    offer,
    status: 'active',
    generation: 1,
    currentPeriodStartedAt: '2026-12-10T00:00:00Z',
    currentPeriodEndsAt: '2027-01-10T00:00:00Z',
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
    activeAllocation: {
      allocationId: 'dalloc_1',
      serviceId: 'dsvc_1',
      accountId: 'acct_1',
      generation: 1,
      offer,
      stage,
      desiredState: stage === 'stopping' || stage === 'saved' || stage === 'releasing' ? 'stop' : 'running',
      authorizationId: 'auth_1',
      reservedMinor: 50,
      instanceName: 'xmcl-d1-g1-dalloc1',
      ip,
      mcPort: 25565,
      sshPort: 22,
      leaseExpiresAt: '2026-12-10T02:00:00Z',
      usage: {
        reachedReadiness: false,
        actualSeconds: 0,
        minimumAdjustmentSeconds: 0,
        exactNumerator: '0',
        denominator: 3600,
        chargedMinor: 0,
        finalized: false,
      },
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
  }
}

describe('dedicatedRental UI helpers', () => {
  it('formats server address and ISO currency minor units', () => {
    expect(formatDedicatedServerAddress({ ip: '130.94.36.106', mcPort: 25565 })).toBe('130.94.36.106')
    expect(formatDedicatedServerAddress({ ip: '130.94.36.106', mcPort: 25566 })).toBe('130.94.36.106:25566')
    expect(
      formatDedicatedServerAddress(
        { ip: '130.94.36.106', mcPort: 25565 },
        { hostname: 'ci010.play-staging.xmcl.app' },
      ),
    ).toBe('ci010.play-staging.xmcl.app')
    expect(
      formatDedicatedServerAddress(
        { ip: '130.94.36.106', mcPort: 25566 },
        { hostname: 'ci010.play-staging.xmcl.app' },
      ),
    ).toBe('ci010.play-staging.xmcl.app:25566')
    expect(formatDedicatedServerAddress(undefined)).toBe('')
    expect(formatDedicatedMoney('USD', 499, 'en-US')).toBe('$4.99')
    expect(isDedicatedServerTransitional('bootstrapping')).toBe(true)
    expect(isDedicatedServerTransitional('ready')).toBe(false)
  })

  it('suggests valid default subdomains from game account names with safe fallbacks', () => {
    // Standard ASCII username
    expect(suggestDefaultSubdomain('Ci010', 'uuid-123456')).toBe('ci010')
    // Underscores and spaces converted to hyphens
    expect(suggestDefaultSubdomain('Steve_The_Builder 99', 'uuid-123456')).toBe('steve-the-builder-99')
    // Purely Chinese / unsupported chars fall back deterministically
    const cjk = suggestDefaultSubdomain('我的世界玩家', 'acct-abcdef1234')
    expect(cjk).toBe('player-acctab')
    expect(isValidDedicatedSubdomain(cjk)).toBe(true)
    // Too-short username falls back deterministically
    const shortName = suggestDefaultSubdomain('ab', 'seed-999999')
    expect(shortName).toBe('player-seed99')
    expect(isValidDedicatedSubdomain(shortName)).toBe(true)
    // Reserved word falls back deterministically
    const reserved = suggestDefaultSubdomain('admin', 'user-xyz789')
    expect(reserved).toBe('player-userxy')
    expect(isValidDedicatedSubdomain(reserved)).toBe(true)
    // Empty inputs still produce a valid deterministic label
    const empty = suggestDefaultSubdomain('', '')
    expect(empty).toMatch(/^player-[a-z0-9]{6}$/)
    expect(isValidDedicatedSubdomain(empty)).toBe(true)
  })

  it('advances creating -> bootstrapping (once) -> saved -> releasing', async () => {
    const reconcileDedicatedRentalService = vi.fn().mockResolvedValue({})
    const bootstrapDedicatedRentalService = vi.fn().mockResolvedValue({})
    const releaseDedicatedRentalService = vi.fn().mockResolvedValue({})
    const api = {
      reconcileDedicatedRentalService,
      bootstrapDedicatedRentalService,
      releaseDedicatedRentalService,
    }
    const bootstrapped = new Set<string>()

    await advanceDedicatedServerStep(api, makeRecord('creating'), bootstrapped)
    await advanceDedicatedServerStep(api, makeRecord('bootstrapping', '1.2.3.4'), bootstrapped)
    await advanceDedicatedServerStep(api, makeRecord('bootstrapping', '1.2.3.4'), bootstrapped)
    await advanceDedicatedServerStep(api, makeRecord('saved', '1.2.3.4'), bootstrapped)
    await advanceDedicatedServerStep(api, makeRecord('releasing', '1.2.3.4'), bootstrapped)

    expect(reconcileDedicatedRentalService).toHaveBeenCalledTimes(2)
    expect(bootstrapDedicatedRentalService).toHaveBeenCalledTimes(1)
    expect(releaseDedicatedRentalService).toHaveBeenCalledTimes(1)
  })

  it('resolves short Camp / Lodge / Village tier titles without Together prefix', () => {
    expect(
      resolveDedicatedOfferTierMeta({
        offerId: 'together-camp-tpe',
        tier: 'camp',
        displayName: 'Together Camp (Taipei II)',
        regionCode: 'cn-taiwan-2',
      }),
    ).toEqual({ tier: 'camp', shortTitle: 'Camp', regionLabel: 'Taipei II' })

    expect(
      resolveDedicatedOfferTierMeta({
        offerId: 'together-lodge-tpe',
        displayName: 'Together Lodge (Taipei II)',
        regionCode: 'cn-taiwan-2',
      }),
    ).toEqual({ tier: 'lodge', shortTitle: 'Lodge', regionLabel: 'Taipei II' })

    expect(
      resolveDedicatedOfferTierMeta({
        offerId: 'together-village-tpe',
        tier: 'village',
        displayName: 'Together Village (Taipei II)',
        regionCode: 'cn-taiwan-2',
      }),
    ).toEqual({ tier: 'village', shortTitle: 'Village', regionLabel: 'Taipei II' })

    expect(
      resolveDedicatedOfferTierMeta({
        offerId: 'dedicated-tpe-4g',
        displayName: 'Together Custom Plan (Tokyo)',
        regionCode: 'jp-tokyo-1',
      }),
    ).toEqual({ tier: 'custom', shortTitle: 'Custom Plan', regionLabel: 'Tokyo' })
  })
})
