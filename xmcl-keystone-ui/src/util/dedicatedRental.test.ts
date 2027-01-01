import { describe, expect, it, vi } from 'vitest'
import type { DedicatedRentalOffer, DedicatedRentalServiceRecord } from '@xmcl/runtime-api'
import {
  advanceDedicatedServerStep,
  buildDedicatedFundingShareUrl,
  calculateStarterPackTotalMinor,
  createDedicatedIdempotencyKey,
  DEDICATED_PLAYER_COUNT_RANGES,
  DEDICATED_REGION_COORDINATES,
  DEDICATED_STARTER_PACK_PRESETS_MINOR,
  DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
  DEFAULT_DEDICATED_PLAYER_TIER,
  estimateDedicatedHoursFromMinor,
  estimateDedicatedMonthlySavingsForWeeklyHours,
  estimateDedicatedMonthlyTotalForWeeklyHours,
  extractDedicatedErrorCode,
  formatDedicatedMoney,
  formatDedicatedRentalError,
  formatDedicatedServerAddress,
  formatEstimatedHours,
  formatGraceCountdown,
  getDedicatedPlayerCountOptions,
  getDedicatedRegionMapCoord,
  canCancelRental,
  hasDownloadableRentalWorld,
  hasConfirmedRentalWorld,
  hasRecoveryCopy,
  isRentalLive,
  rentalAllocationEnded,
  sameLiveRental,
  shouldPollRental,
  estimateRentalCost,
  getDedicatedStagePresentation,
  getDedicatedTierPresentation,
  groupDedicatedOffersByRegion,
  inferNearestDedicatedRegion,
  isDedicatedOfferHourly,
  isDedicatedServerTransitional,
  isInsufficientBalanceError,
  isValidDedicatedSubdomain,
  mapLocaleToWaffoLanguage,
  mapLocaleToWebLocale,
  resolveDedicatedOfferForPlayerTier,
  resolveDedicatedOfferTierMeta,
  resolveDedicatedTierLimits,
  suggestDefaultSubdomain,
} from './dedicatedRental'
import { isWaffoCheckoutUrl } from './multiplayerTogether'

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

function makeOffer(input: Partial<DedicatedRentalOffer> & Pick<DedicatedRentalOffer, 'offerId' | 'displayName' | 'regionCode'>): DedicatedRentalOffer {
  return {
    offerId: input.offerId,
    version: input.version ?? 1,
    displayName: input.displayName,
    tier: input.tier,
    description: input.description,
    recommendedPlayers: input.recommendedPlayers,
    provider: 'lightnode',
    regionCode: input.regionCode,
    regionName: input.regionName,
    regionGroup: input.regionGroup,
    continent: input.continent,
    availabilityStatus: input.availabilityStatus,
    zoneCode: input.zoneCode ?? `${input.regionCode}-a`,
    packageCode: input.packageCode ?? `${input.offerId}-pkg`,
    vcpu: input.vcpu ?? 2,
    memoryGiB: input.memoryGiB ?? 4,
    maxStorageGiB: input.maxStorageGiB ?? 10,
    currency: input.currency ?? 'USD',
    monthlyBaseMinor: input.monthlyBaseMinor ?? 499,
    hourlyMinor: input.hourlyMinor ?? 25,
    minimumSeconds: input.minimumSeconds ?? 3600,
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
    expect(suggestDefaultSubdomain('Ci010', 'uuid-123456')).toBe('ci010')
    expect(suggestDefaultSubdomain('Steve_The_Builder 99', 'uuid-123456')).toBe('steve-the-builder-99')
    const cjk = suggestDefaultSubdomain('我的世界玩家', 'acct-abcdef1234')
    expect(cjk).toBe('player-acctab')
    expect(isValidDedicatedSubdomain(cjk)).toBe(true)
    const shortName = suggestDefaultSubdomain('ab', 'seed-999999')
    expect(shortName).toBe('player-seed99')
    expect(isValidDedicatedSubdomain(shortName)).toBe(true)
    const reserved = suggestDefaultSubdomain('admin', 'user-xyz789')
    expect(reserved).toBe('player-userxy')
    expect(isValidDedicatedSubdomain(reserved)).toBe(true)
    const empty = suggestDefaultSubdomain('', '')
    expect(empty).toMatch(/^player-[a-z0-9]{6}$/)
    expect(isValidDedicatedSubdomain(empty)).toBe(true)
  })

  it('shares concurrent rental steps across panels and retries failed bootstrap', async () => {
    const api = {
      reconcileDedicatedRentalService: vi.fn().mockResolvedValue({}),
      bootstrapDedicatedRentalService: vi.fn().mockRejectedValueOnce(new Error('retry')).mockResolvedValue({}),
      releaseDedicatedRentalService: vi.fn().mockResolvedValue({}),
    }
    const bootstrap = () => advanceDedicatedServerStep(api, makeRecord('bootstrapping', '1.2.3.4'))
    await expect(Promise.all([bootstrap(), bootstrap()])).rejects.toThrow('retry')
    expect(api.bootstrapDedicatedRentalService).toHaveBeenCalledTimes(1)
    await bootstrap()
    await bootstrap()
    expect(api.bootstrapDedicatedRentalService).toHaveBeenCalledTimes(2)
    const release = () => advanceDedicatedServerStep(api, makeRecord('saved', '1.2.3.4'))
    await Promise.all([release(), release()])
    expect(api.releaseDedicatedRentalService).toHaveBeenCalledTimes(1)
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

    await advanceDedicatedServerStep(api, makeRecord('creating'))
    await advanceDedicatedServerStep(api, makeRecord('bootstrapping', '1.2.3.4'))
    await advanceDedicatedServerStep(api, makeRecord('bootstrapping', '1.2.3.4'))
    await advanceDedicatedServerStep(api, makeRecord('saved', '1.2.3.4'))
    await advanceDedicatedServerStep(api, makeRecord('releasing', '1.2.3.4'))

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
        offerId: 'dedicated-frankfurt-4g',
        displayName: 'Together Camp (Frankfurt Legacy Label)',
        regionCode: 'de-fra-1',
        regionName: 'Frankfurt',
      }),
    ).toEqual({ tier: 'camp', shortTitle: 'Camp', regionLabel: 'Frankfurt' })
  })

  it('keeps single-region backward compatibility when grouping legacy offers', () => {
    const legacyOffers: DedicatedRentalOffer[] = [
      makeOffer({ offerId: 'camp-tpe', displayName: 'Together Camp (Taipei II)', regionCode: 'cn-taiwan-2', hourlyMinor: 20 }),
      makeOffer({ offerId: 'lodge-tpe', displayName: 'Together Lodge (Taipei II)', regionCode: 'cn-taiwan-2', hourlyMinor: 30 }),
      makeOffer({ offerId: 'village-tpe', displayName: 'Together Village (Taipei II)', regionCode: 'cn-taiwan-2', hourlyMinor: 40 }),
    ]

    const groups = groupDedicatedOffersByRegion(legacyOffers)
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({
      regionCode: 'cn-taiwan-2',
      regionName: 'Taipei II',
      available: true,
      minHourlyMinor: 20,
      currency: 'USD',
    })
    expect(groups[0].offers.map((o) => o.offerId)).toEqual(['camp-tpe', 'lodge-tpe', 'village-tpe'])
  })

  it('groups multi-region offers preserving region order and canonical tier sorting', () => {
    const regions = [
      { code: 'cn-taiwan-2', name: 'Taipei II', group: 'East Asia', continent: 'asia', base: 20, available: true },
      { code: 'de-fra-1', name: 'Frankfurt', group: 'Europe', continent: 'europe', base: 22, available: false },
      { code: 'us-dc-1', name: 'Washington, D.C.', group: 'North America', continent: 'north-america', base: 24, available: true },
      { code: 'sg-sin-1', name: 'Singapore', group: 'Southeast Asia & India', continent: 'asia', base: 23, available: true },
      { code: 'br-sao-1', name: 'São Paulo', group: 'South America', continent: 'south-america', base: 26, available: false },
    ] as const

    const shuffledTiers = ['village', 'camp', 'lodge'] as const
    const offers: DedicatedRentalOffer[] = []
    for (const region of regions) {
      for (const tier of shuffledTiers) {
        offers.push(
          makeOffer({
            offerId: `${tier}-${region.code}`,
            displayName: `Together ${tier[0].toUpperCase()}${tier.slice(1)} (${region.name})`,
            tier,
            regionCode: region.code,
            regionName: region.name,
            regionGroup: region.group,
            continent: region.continent,
            hourlyMinor: region.base + (tier === 'camp' ? 0 : tier === 'lodge' ? 10 : 20),
            monthlyBaseMinor: 500 + region.base,
            availabilityStatus: region.available ? 'available' : 'coming_soon',
          }),
        )
      }
    }

    const groups = groupDedicatedOffersByRegion(offers)
    expect(groups).toHaveLength(5)
    expect(groups.map((g) => g.regionCode)).toEqual(regions.map((r) => r.code))

    expect(groups[0]).toMatchObject({
      regionName: 'Taipei II',
      regionGroup: 'East Asia',
      continent: 'asia',
      available: true,
      minHourlyMinor: 20,
    })
    expect(groups[1]).toMatchObject({
      regionName: 'Frankfurt',
      available: false,
      minHourlyMinor: 22,
    })
    expect(groups[4]).toMatchObject({
      regionName: 'São Paulo',
      available: false,
      minHourlyMinor: 26,
    })

    for (const group of groups) {
      expect(group.offers.map((o) => o.tier)).toEqual(['camp', 'lodge', 'village'])
    }
  })

  it('infers nearest dedicated region with server recommendation > timezone > locale > fallback precedence', () => {
    const allFive = [
      'cn-taiwan-2',
      'sgp-singapore-1',
      'ger-frankfurt-1',
      'us-siliconvalley-2',
      'br-saopaulo-1',
    ]

    // Priority 1: Backend geo recommendation wins over timezone/locale
    expect(
      inferNearestDedicatedRegion({
        recommendedRegionCode: 'ger-frankfurt-1',
        timeZone: 'Asia/Shanghai',
        locale: 'zh-CN',
        availableRegionCodes: allFive,
      }),
    ).toBe('ger-frankfurt-1')

    // Unavailable server recommendation falls through to timezone
    expect(
      inferNearestDedicatedRegion({
        recommendedRegionCode: 'jp-tokyo-1',
        timeZone: 'Asia/Tokyo',
        availableRegionCodes: allFive,
      }),
    ).toBe('cn-taiwan-2')

    // Priority 2: Timezone hotspot mapping across all 5 global regions
    expect(inferNearestDedicatedRegion({ timeZone: 'Asia/Shanghai', availableRegionCodes: allFive })).toBe('cn-taiwan-2')
    expect(inferNearestDedicatedRegion({ timeZone: 'Asia/Taipei', availableRegionCodes: allFive })).toBe('cn-taiwan-2')
    expect(inferNearestDedicatedRegion({ timeZone: 'Asia/Tokyo', availableRegionCodes: allFive })).toBe('cn-taiwan-2')
    expect(inferNearestDedicatedRegion({ timeZone: 'Asia/Kolkata', availableRegionCodes: allFive })).toBe('sgp-singapore-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'Asia/Singapore', availableRegionCodes: allFive })).toBe('sgp-singapore-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'Australia/Sydney', availableRegionCodes: allFive })).toBe('sgp-singapore-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'Europe/Berlin', availableRegionCodes: allFive })).toBe('ger-frankfurt-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'Europe/Moscow', availableRegionCodes: allFive })).toBe('ger-frankfurt-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'Asia/Dubai', availableRegionCodes: allFive })).toBe('ger-frankfurt-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'America/New_York', availableRegionCodes: allFive })).toBe('us-siliconvalley-2')
    expect(inferNearestDedicatedRegion({ timeZone: 'America/Los_Angeles', availableRegionCodes: allFive })).toBe('us-siliconvalley-2')
    expect(inferNearestDedicatedRegion({ timeZone: 'America/Sao_Paulo', availableRegionCodes: allFive })).toBe('br-saopaulo-1')
    expect(inferNearestDedicatedRegion({ timeZone: 'America/Argentina/Buenos_Aires', availableRegionCodes: allFive })).toBe('br-saopaulo-1')

    // Priority 3: Locale / languages fallback when timezone is missing or unknown
    expect(inferNearestDedicatedRegion({ locale: 'zh-CN', availableRegionCodes: allFive })).toBe('cn-taiwan-2')
    expect(inferNearestDedicatedRegion({ locale: 'pt-BR', availableRegionCodes: allFive })).toBe('br-saopaulo-1')
    expect(inferNearestDedicatedRegion({ locale: 'en-IN', availableRegionCodes: allFive })).toBe('sgp-singapore-1')
    expect(inferNearestDedicatedRegion({ locale: 'de-DE', availableRegionCodes: allFive })).toBe('ger-frankfurt-1')
    expect(inferNearestDedicatedRegion({ languages: ['en-US'], availableRegionCodes: allFive })).toBe('us-siliconvalley-2')

    // Priority 4: Fallback when matched region is unavailable
    expect(
      inferNearestDedicatedRegion({
        timeZone: 'America/Sao_Paulo',
        availableRegionCodes: ['cn-taiwan-2', 'us-siliconvalley-2'],
      }),
    ).toBe('cn-taiwan-2')
    expect(inferNearestDedicatedRegion({})).toBe('cn-taiwan-2')
  })

  it('provides accurate equirectangular SVG map coordinates for all 5 regions and continent fallbacks', () => {
    for (const code of Object.keys(DEDICATED_REGION_COORDINATES)) {
      const coord = getDedicatedRegionMapCoord(code)
      expect(coord.x).toBeGreaterThan(0)
      expect(coord.x).toBeLessThan(1000)
      expect(coord.y).toBeGreaterThan(0)
      expect(coord.y).toBeLessThan(480)
    }
    // Geographic west-to-east ordering: Silicon Valley < Sao Paulo < Frankfurt < Singapore < Taipei
    expect(getDedicatedRegionMapCoord('us-siliconvalley-2').x).toBeLessThan(getDedicatedRegionMapCoord('br-saopaulo-1').x)
    expect(getDedicatedRegionMapCoord('br-saopaulo-1').x).toBeLessThan(getDedicatedRegionMapCoord('ger-frankfurt-1').x)
    expect(getDedicatedRegionMapCoord('ger-frankfurt-1').x).toBeLessThan(getDedicatedRegionMapCoord('sgp-singapore-1').x)
    expect(getDedicatedRegionMapCoord('sgp-singapore-1').x).toBeLessThan(getDedicatedRegionMapCoord('cn-taiwan-2').x)

    // Unknown region falls back by continent
    const euFallback = getDedicatedRegionMapCoord('eu-custom-1', 'europe')
    expect(euFallback.x).toBeGreaterThan(450)
    expect(euFallback.x).toBeLessThan(650)
  })

  it('estimates monthly total for example weekly play hours (4 weeks/month)', () => {
    expect(DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS).toBe(8)
    // Camp Silicon Valley: $3.99 + 32 × $0.21 = $10.71
    expect(estimateDedicatedMonthlyTotalForWeeklyHours({ monthlyBaseMinor: 399, hourlyMinor: 21 })).toBe(1071)
    // Camp Taipei II: $3.99 + 32 × $0.26 = $12.31
    expect(estimateDedicatedMonthlyTotalForWeeklyHours({ monthlyBaseMinor: 399, hourlyMinor: 26 })).toBe(1231)
    // Lodge Silicon Valley: $3.99 + 32 × $0.34 = $14.87
    expect(estimateDedicatedMonthlyTotalForWeeklyHours({ monthlyBaseMinor: 399, hourlyMinor: 34 })).toBe(1487)
    // Village Silicon Valley: $3.99 + 32 × $0.51 = $20.31
    expect(estimateDedicatedMonthlyTotalForWeeklyHours({ monthlyBaseMinor: 399, hourlyMinor: 51 })).toBe(2031)
    // Custom weekly hours override
    expect(estimateDedicatedMonthlyTotalForWeeklyHours({ monthlyBaseMinor: 399, hourlyMinor: 25 }, 6)).toBe(999)
  })

  it('estimates monthly savings vs. typical fixed-monthly server hosts for hourly offers', () => {
    // Camp Silicon Valley: $17.90 - $10.71 = $7.19
    expect(
      estimateDedicatedMonthlySavingsForWeeklyHours({
        offerId: 'together-camp-us-sv',
        tier: 'camp',
        displayName: 'Together Camp (Silicon Valley)',
        monthlyBaseMinor: 399,
        hourlyMinor: 21,
      }),
    ).toBe(719)
    // Camp Taipei II: $17.90 - $12.31 = $5.59
    expect(
      estimateDedicatedMonthlySavingsForWeeklyHours({
        offerId: 'together-camp-tpe',
        tier: 'camp',
        displayName: 'Together Camp (Taipei II)',
        monthlyBaseMinor: 399,
        hourlyMinor: 26,
      }),
    ).toBe(559)
    // Lodge Silicon Valley: $23.80 - $14.87 = $8.93
    expect(
      estimateDedicatedMonthlySavingsForWeeklyHours({
        offerId: 'together-lodge-us-sv',
        tier: 'lodge',
        displayName: 'Together Lodge (Silicon Valley)',
        monthlyBaseMinor: 399,
        hourlyMinor: 34,
      }),
    ).toBe(893)
    // Village Silicon Valley: $35.00 - $20.31 = $14.69
    expect(
      estimateDedicatedMonthlySavingsForWeeklyHours({
        offerId: 'together-village-us-sv',
        tier: 'village',
        displayName: 'Together Village (Silicon Valley)',
        monthlyBaseMinor: 399,
        hourlyMinor: 51,
      }),
    ).toBe(1469)
    // Monthly flat offers return 0 savings
    expect(
      estimateDedicatedMonthlySavingsForWeeklyHours({
        offerId: 'together-camp-flat',
        tier: 'camp',
        displayName: 'Together Camp',
        monthlyBaseMinor: 1790,
        hourlyMinor: 0,
        billingMode: 'monthly_flat',
      }),
    ).toBe(0)
  })

  it('resolves tier limits for camp, lodge, village, memory fallback, and undefined', () => {
    expect(resolveDedicatedTierLimits(undefined)).toEqual({ maxPlayers: 10, maxViewDistance: 10 })
    expect(resolveDedicatedTierLimits({ offerId: 'together-camp-tpe', tier: 'camp', displayName: 'Together Camp', memoryGiB: 4 })).toEqual({ maxPlayers: 10, maxViewDistance: 10 })
    expect(resolveDedicatedTierLimits({ offerId: 'together-lodge-tpe', tier: 'lodge', displayName: 'Together Lodge', memoryGiB: 8 })).toEqual({ maxPlayers: 20, maxViewDistance: 12 })
    expect(resolveDedicatedTierLimits({ offerId: 'together-village-tpe', tier: 'village', displayName: 'Together Village', memoryGiB: 16 })).toEqual({ maxPlayers: 40, maxViewDistance: 16 })
    expect(resolveDedicatedTierLimits({ offerId: 'custom-16g', displayName: 'Custom', memoryGiB: 16 })).toEqual({ maxPlayers: 40, maxViewDistance: 16 })
    expect(resolveDedicatedTierLimits({ offerId: 'custom-8g', displayName: 'Custom', memoryGiB: 8 })).toEqual({ maxPlayers: 20, maxViewDistance: 12 })
    expect(resolveDedicatedTierLimits({ offerId: 'custom-2g', displayName: 'Custom', memoryGiB: 2 })).toEqual({ maxPlayers: 10, maxViewDistance: 10 })
  })

  it('extracts error codes and formats dedicated rental errors consistently', () => {
    const t = (key: string) => `i18n:${key}`
    expect(extractDedicatedErrorCode({ exception: { code: 'dedicated_start_rate_limited' } })).toBe('dedicated_start_rate_limited')
    expect(extractDedicatedErrorCode({ code: 'subdomain_taken' })).toBe('subdomain_taken')
    expect(extractDedicatedErrorCode(new Error('plain'))).toBeUndefined()

    expect(formatDedicatedRentalError({ exception: { code: 'dedicated_start_rate_limited' } }, t)).toBe('i18n:dedicatedServer.startRateLimited')
    expect(formatDedicatedRentalError({ code: 'world_download_rate_limited' }, t)).toBe('i18n:dedicatedServer.downloadWorldRateLimited')
    expect(formatDedicatedRentalError({ code: 'top_up_below_minimum' }, t)).toBe('i18n:multiplayer.topUpBelowMinimum')
    expect(formatDedicatedRentalError({ code: 'subdomain_taken' }, t)).toBe('i18n:dedicatedServer.subdomainTaken')
    expect(formatDedicatedRentalError({ code: 'reserved_subdomain' }, t)).toBe('i18n:dedicatedServer.subdomainReserved')
    expect(formatDedicatedRentalError({ code: 'subdomain_reserved' }, t)).toBe('i18n:dedicatedServer.subdomainReserved')
    expect(formatDedicatedRentalError({ code: 'invalid_subdomain' }, t)).toBe('i18n:dedicatedServer.subdomainInvalid')
    expect(formatDedicatedRentalError({ code: 'subdomain_invalid' }, t)).toBe('i18n:dedicatedServer.subdomainInvalid')
    expect(formatDedicatedRentalError(new Error('boom'), t, 'dedicatedServer.startError')).toBe('boom')
    expect(formatDedicatedRentalError('', t, 'dedicatedServer.startError')).toBe('i18n:dedicatedServer.startError')
  })

  it('returns consistent tier & stage presentations, idempotency keys, and billing mode check', () => {
    const t = (key: string) => key
    expect(getDedicatedTierPresentation({ offerId: 'together-camp-tpe', tier: 'camp', displayName: 'Camp' })).toEqual({
      color: 'success',
      titleClass: 'text-emerald-400',
    })
    expect(getDedicatedTierPresentation({ offerId: 'together-lodge-tpe', tier: 'lodge', displayName: 'Lodge' })).toEqual({
      color: 'info',
      titleClass: 'text-sky-400',
    })
    expect(getDedicatedTierPresentation({ offerId: 'together-village-tpe', tier: 'village', displayName: 'Village' })).toEqual({
      color: 'warning',
      titleClass: 'text-amber-400',
    })
    expect(getDedicatedTierPresentation({ offerId: 'custom', displayName: 'Custom' })).toEqual({
      color: 'primary',
      titleClass: 'text-primary',
    })

    expect(getDedicatedStagePresentation(makeRecord('ready', '1.2.3.4'), t)).toEqual({
      color: 'success',
      icon: 'check_circle',
      label: 'dedicatedServer.stage.ready',
      hint: 'dedicatedServer.stageHint.ready',
      canStart: false,
      canStop: true,
    })
    expect(getDedicatedStagePresentation({ activeAllocation: undefined }, t)).toEqual({
      color: 'default',
      icon: 'pause_circle',
      label: 'dedicatedServer.stage.idle',
      hint: 'dedicatedServer.stage.idle',
      canStart: true,
      canStop: false,
    })

    expect(createDedicatedIdempotencyKey('start')).toMatch(/^xmcl-start-/)
    expect(isDedicatedOfferHourly({ billingMode: 'hourly', hourlyMinor: 25 })).toBe(true)
    expect(isDedicatedOfferHourly({ billingMode: 'monthly_flat', hourlyMinor: 25 })).toBe(false)
    expect(isDedicatedOfferHourly({ hourlyMinor: 0 })).toBe(false)
  })

  it('calculates starter pack totals, hour estimates, share URLs, Waffo language, grace countdown, and checkout allowlist', () => {
    expect(DEDICATED_STARTER_PACK_PRESETS_MINOR).toEqual([500, 1000, 2000])
    expect(calculateStarterPackTotalMinor({ monthlyBaseMinor: 399 }, 500)).toBe(899)
    expect(calculateStarterPackTotalMinor({ monthlyBaseMinor: 399 }, 1000)).toBe(1399)
    expect(calculateStarterPackTotalMinor({ monthlyBaseMinor: 399 }, 2000)).toBe(2399)

    expect(estimateDedicatedHoursFromMinor(500, 25)).toBe(20)
    expect(estimateDedicatedHoursFromMinor(500, 22)).toBe(22.7)
    expect(estimateDedicatedHoursFromMinor(0, 25)).toBe(0)
    expect(formatEstimatedHours(20)).toBe('20')
    expect(formatEstimatedHours(22.7)).toBe('22.7')
    expect(formatEstimatedHours(0)).toBe('0')

    expect(mapLocaleToWebLocale('zh-CN')).toBe('zh')
    expect(mapLocaleToWebLocale('zh-HK')).toBe('zh-TW')
    expect(mapLocaleToWebLocale('zh-TW')).toBe('zh-TW')
    expect(mapLocaleToWebLocale('ja-JP')).toBe('jp')
    expect(mapLocaleToWebLocale('en-US')).toBe('en')
    expect(mapLocaleToWaffoLanguage('zh-CN')).toBe('zh-Hans')
    expect(mapLocaleToWaffoLanguage('zh-TW')).toBe('zh-Hant-TW')
    expect(mapLocaleToWaffoLanguage('zh-HK')).toBe('zh-Hant-HK')
    expect(mapLocaleToWaffoLanguage('ja-JP')).toBe('ja-JP')
    expect(mapLocaleToWaffoLanguage('ko')).toBe('ko-KR')
    expect(mapLocaleToWaffoLanguage('ru')).toBe('ru-RU')
    expect(mapLocaleToWaffoLanguage('pt-BR')).toBe('pt-BR')
    expect(mapLocaleToWaffoLanguage('es-ES')).toBe('es-MX')
    expect(mapLocaleToWaffoLanguage('vi')).toBe('vi-VN')
    expect(mapLocaleToWaffoLanguage('id')).toBe('id-ID')
    expect(mapLocaleToWaffoLanguage('pl')).toBe('pl-PL')
    expect(mapLocaleToWaffoLanguage('tr')).toBe('tr-TR')
    expect(mapLocaleToWaffoLanguage('th')).toBe('th-TH')
    expect(mapLocaleToWaffoLanguage('unknown')).toBe('en')

    expect(
      buildDedicatedFundingShareUrl('abc123', { locale: 'zh-CN', dnsBaseDomain: 'play.xmcl.app' }),
    ).toBe('https://www.xmcl.app/zh/together/fund?code=abc123')
    expect(
      buildDedicatedFundingShareUrl('abc123', { locale: 'ja-JP', dnsBaseDomain: 'play.xmcl.app' }),
    ).toBe('https://www.xmcl.app/jp/together/fund?code=abc123')
    expect(
      buildDedicatedFundingShareUrl('abc123', { locale: 'en-US', dnsBaseDomain: 'play-staging.xmcl.app' }),
    ).toBe('https://staging.xmcl.app/en/together/fund?code=abc123')
    expect(
      buildDedicatedFundingShareUrl('abc123', { locale: 'zh-TW', shareOrigin: 'https://staging.xmcl.app' }),
    ).toBe('https://staging.xmcl.app/zh-TW/together/fund?code=abc123')

    const now = Date.parse('2026-12-10T01:00:00Z')
    expect(formatGraceCountdown('2026-12-10T01:04:30Z', now)).toBe('04:30')
    expect(formatGraceCountdown('2026-12-10T00:59:00Z', now)).toBe('00:00')
    expect(formatGraceCountdown(undefined, now)).toBeUndefined()

    expect(isInsufficientBalanceError({ code: 'insufficient_balance' })).toBe(true)
    expect(isInsufficientBalanceError({ code: 'other_error' })).toBe(false)

    expect(isWaffoCheckoutUrl('https://checkout.waffo.ai/pay/123')).toBe(true)
    expect(isWaffoCheckoutUrl('https://pancake.waffo.ai/checkout/123')).toBe(true)
    expect(isWaffoCheckoutUrl('https://evil.example.com/pay/123')).toBe(false)
    expect(isWaffoCheckoutUrl('http://checkout.waffo.ai/pay/123')).toBe(false)
  })

  it('maps Together Lodge player-count tiers with default lodge selection and preserves underlying offerId/version', () => {
    expect(DEFAULT_DEDICATED_PLAYER_TIER).toBe('lodge')
    expect(DEDICATED_PLAYER_COUNT_RANGES).toEqual({
      camp: '2–6',
      lodge: '4–12',
      village: '8–25',
    })

    const regionOffers: DedicatedRentalOffer[] = [
      makeOffer({
        offerId: 'together-village-us-sv',
        version: 3,
        tier: 'village',
        displayName: 'Together Village (Silicon Valley)',
        regionCode: 'us-siliconvalley-2',
        monthlyBaseMinor: 399,
        hourlyMinor: 51,
        vcpu: 8,
        memoryGiB: 16,
      }),
      makeOffer({
        offerId: 'together-camp-us-sv',
        version: 2,
        tier: 'camp',
        displayName: 'Together Camp (Silicon Valley)',
        regionCode: 'us-siliconvalley-2',
        monthlyBaseMinor: 399,
        hourlyMinor: 21,
        vcpu: 2,
        memoryGiB: 4,
      }),
      makeOffer({
        offerId: 'together-lodge-us-sv',
        version: 4,
        tier: 'lodge',
        displayName: 'Together Lodge (Silicon Valley)',
        regionCode: 'us-siliconvalley-2',
        monthlyBaseMinor: 399,
        hourlyMinor: 34,
        vcpu: 4,
        memoryGiB: 8,
      }),
    ]

    const options = getDedicatedPlayerCountOptions(regionOffers)
    expect(options.map((o) => [o.tier, o.rangeLabel, o.maxViewDistance, o.offer.offerId])).toEqual([
      ['camp', '2–6', 10, 'together-camp-us-sv'],
      ['lodge', '4–12', 12, 'together-lodge-us-sv'],
      ['village', '8–25', 16, 'together-village-us-sv'],
    ])

    // Default resolves to lodge (4-12 players) and preserves exact offerId + version
    const defaultOffer = resolveDedicatedOfferForPlayerTier(regionOffers)
    expect(defaultOffer?.offerId).toBe('together-lodge-us-sv')
    expect(defaultOffer?.version).toBe(4)
    expect(estimateDedicatedMonthlyTotalForWeeklyHours(defaultOffer!)).toBe(1487)
    expect(estimateDedicatedMonthlySavingsForWeeklyHours(defaultOffer!)).toBe(893)

    // Switching to camp (2-6) and village (8-25) updates hourly/monthly/savings & preserves offerId
    const campOffer = resolveDedicatedOfferForPlayerTier(regionOffers, 'camp')
    expect(campOffer?.offerId).toBe('together-camp-us-sv')
    expect(campOffer?.version).toBe(2)
    expect(estimateDedicatedMonthlyTotalForWeeklyHours(campOffer!)).toBe(1071)
    expect(estimateDedicatedMonthlySavingsForWeeklyHours(campOffer!)).toBe(719)

    const villageOffer = resolveDedicatedOfferForPlayerTier(regionOffers, 'village')
    expect(villageOffer?.offerId).toBe('together-village-us-sv')
    expect(villageOffer?.version).toBe(3)
    expect(estimateDedicatedMonthlyTotalForWeeklyHours(villageOffer!)).toBe(2031)
    expect(estimateDedicatedMonthlySavingsForWeeklyHours(villageOffer!)).toBe(1469)

    // Graceful fallback when a region lacks the preferred tier
    const partialOffers = regionOffers.filter((o) => o.tier !== 'village')
    expect(resolveDedicatedOfferForPlayerTier(partialOffers, 'village')?.offerId).toBe('together-lodge-us-sv')
    const campOnlyOffers = regionOffers.filter((o) => o.tier === 'camp')
    expect(resolveDedicatedOfferForPlayerTier(campOnlyOffers, 'lodge')?.offerId).toBe('together-camp-us-sv')
    expect(resolveDedicatedOfferForPlayerTier([], 'lodge')).toBeUndefined()
  })
})

it('locks world mutations during saving and recovery even with no allocation', () => {
  for (const saveStatus of ['saving', 'recovery_required'] as const) {
    const state = getDedicatedStagePresentation({ saveStatus }, key => key)
    expect(state.canStart).toBe(false)
    expect(state.hint).toBe('dedicatedServer.saveLocked')
  }
  expect(getDedicatedStagePresentation({ saveStatus: 'saved', generation: 2 }, key => key).canStart).toBe(false)
})

it('keeps recovery distinct from stopping and rejects stale saved generations', () => {
  const service = makeRecord('stopping')
  const recovery = getDedicatedStagePresentation({ ...service, saveStatus: 'recovery_required' }, key => key)
  expect(recovery.label).toBe('dedicatedServer.saveRecovery')
  const canonical = { generation: 1, revisionId: 'old', committedAt: '2026-01-01T00:00:00Z' } as DedicatedRentalServiceRecord['canonical']
  const stale = getDedicatedStagePresentation({ generation: 2, saveStatus: 'saved', canonical }, key => key)
  expect(stale.canStart).toBe(false)
  expect(stale.hint).toBe('dedicatedServer.saveLocked')
  const saved = getDedicatedStagePresentation({ generation: 1, saveStatus: 'saved', canonical }, key => key)
  expect(saved.canStart).toBe(true)
})

it('freezes estimated cost at stop with a billing floor', () => {
  const start = '2026-01-01T00:00:00Z'
  const now = Date.parse(start) + 86400000
  expect(estimateRentalCost(start, '2026-01-01T00:05:00Z', now, 3600, 100)).toBe(100)
  expect(estimateRentalCost(start, '2026-01-01T02:00:00Z', now, 3600, 100)).toBe(200)
})

it('polls a committed rescue through provider cleanup without initiating release or marking it canonical', async () => {
  const service = makeRecord('saved')
  const run = service.activeAllocation!
  service.activeAllocationId = run.allocationId
  service.saveStatus = 'recovery_required'
  service.recoverySnapshot = { generation: 1, allocationId: run.allocationId, revisionId: 'rescue' } as NonNullable<typeof service.recoverySnapshot>
  const api = { reconcileDedicatedRentalService: vi.fn(), bootstrapDedicatedRentalService: vi.fn(), releaseDedicatedRentalService: vi.fn() }
  expect(shouldPollRental(service)).toBe(false)
  run.savedRevisionId = 'rescue'
  for (const stage of ['saved', 'releasing'] as const) {
    run.stage = stage
    expect(shouldPollRental(service)).toBe(true)
    expect(isRentalLive(service)).toBe(false)
    await advanceDedicatedServerStep(api, service)
  }
  expect(api.releaseDedicatedRentalService).not.toHaveBeenCalled()
  expect(api.reconcileDedicatedRentalService).not.toHaveBeenCalled()
  expect(getDedicatedStagePresentation(service, key => key).canStart).toBe(false)
  service.activeAllocationId = null
  service.activeAllocation = undefined
  expect(shouldPollRental(service)).toBe(false)
  expect(canCancelRental(service)).toBe(true)
  service.status = 'cancelled'
  expect(hasRecoveryCopy(service)).toBe(true)
  expect(getDedicatedStagePresentation(service, key => key).hint).toBe('')
  service.generation++
  expect(hasRecoveryCopy(service)).toBe(false)
})

it('does not advertise stale player counts and IPs after stop or a generation change', () => {
  const service = makeRecord('ready', '192.0.2.1')
  expect(isRentalLive(service)).toBe(true)
  expect(sameLiveRental(service, makeRecord('ready', '192.0.2.1'))).toBe(true)
  expect(sameLiveRental(service, makeRecord('ready', '192.0.2.2'))).toBe(false)
  expect(sameLiveRental(service, makeRecord('stopping', '192.0.2.1'))).toBe(false)
  expect(sameLiveRental(service, { ...service, activeAllocationId: 'another' })).toBe(false)
  expect(rentalAllocationEnded([service], [makeRecord('releasing')])).toBe(false)
  expect(rentalAllocationEnded([service], [{ ...service, activeAllocation: undefined }])).toBe(true)
  expect(isRentalLive({ ...service, generation: 2 })).toBe(false)
  expect(isRentalLive({ ...service, saveStatus: 'recovery_required' })).toBe(false)
  service.activeAllocation!.desiredState = 'stop'
  expect(isRentalLive(service)).toBe(false)
})

it('does not poll a stuck recovery or prevent cancellation once the allocation is gone', () => {
  const service = makeRecord('stopping')
  expect(shouldPollRental(service)).toBe(true)
  service.saveStatus = 'recovery_required'
  expect(shouldPollRental(service)).toBe(false)
  expect(canCancelRental(service)).toBe(false)
  service.activeAllocation = undefined
  service.activeAllocationId = null
  expect(canCancelRental(service)).toBe(true)
  service.status = 'past_due'
  expect(canCancelRental(service)).toBe(true)
  service.saveStatus = 'saving'
  expect(shouldPollRental(service)).toBe(true)
  service.status = 'cancelled'
  expect(canCancelRental(service)).toBe(false)
})

it('prioritizes cancellation over stale allocation state and only advertises confirmed saves', () => {
  const service = makeRecord('ready')
  service.status = 'cancelled'
  service.generation = 2
  const stage = () => getDedicatedStagePresentation(service, key => key)
  expect(stage()).toMatchObject({ label: 'dedicatedServer.cancelled', hint: '', canStart: false, canStop: false })
  service.canonical = { generation: 2, revisionId: 'retained' } as NonNullable<DedicatedRentalServiceRecord['canonical']>
  expect(stage().hint).toBe('dedicatedServer.retainedWorld')
  service.saveStatus = 'saving'
  expect(shouldPollRental(service)).toBe(false)
  expect(stage().hint).toBe('')
  service.saveStatus = 'recovery_required'
  expect(stage().hint).toBe('')
  service.saveStatus = 'saved'
  service.generation++
  expect(stage().hint).toBe('')
})

it('keeps an older canonical downloadable without claiming the last run was saved', () => {
  const service = makeRecord('ready')
  service.status = 'cancelled'
  service.activeAllocation = undefined
  service.activeAllocationId = null
  service.generation = 2
  expect(hasDownloadableRentalWorld(service)).toBe(false)
  // Failed startup or explicit selection of an earlier restore point.
  service.canonical = { generation: 1, revisionId: 'previous' } as NonNullable<typeof service.canonical>
  expect(hasDownloadableRentalWorld(service)).toBe(true)
  expect(hasConfirmedRentalWorld(service)).toBe(false)
  service.saveStatus = 'recovery_required'
  service.recoverySnapshot = { generation: 2, allocationId: 'g2', revisionId: 'rescue' } as NonNullable<typeof service.recoverySnapshot>
  expect(hasDownloadableRentalWorld(service)).toBe(true)
  expect(hasRecoveryCopy(service)).toBe(true)
  expect(getDedicatedStagePresentation(service, key => key)).toMatchObject({ hint: '', canStart: false, canStop: false })
})
