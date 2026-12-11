import type {
  DedicatedRentalAllocation,
  DedicatedRentalAllocationStage,
  DedicatedRentalOffer,
  DedicatedRentalService,
  DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])?$/

const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'api-staging',
  'ai',
  'ai-staging',
  'signaling',
  'signaling-staging',
  'play',
  'play-staging',
  'staging',
  'admin',
  'support',
  'billing',
  'mail',
  'ns1',
  'ns2',
  'ftp',
  'cdn',
  'status',
  'auth',
  'oauth',
  'xmcl',
  'together',
  'localhost',
  'root',
])

function hashSeedToAlnum(seed: string): string {
  // Deterministic 32-bit FNV-1a hash converted to 6 base36 characters
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36).padStart(6, '0').slice(0, 6)
}

export function sanitizeSubdomainLabel(raw?: string): string {
  if (!raw) return ''
  return raw
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '')
}

export function isValidDedicatedSubdomain(label: string): boolean {
  return SUBDOMAIN_PATTERN.test(label) && !RESERVED_SUBDOMAINS.has(label)
}

export function suggestDefaultSubdomain(accountName?: string, fallbackSeed?: string): string {
  const sanitized = sanitizeSubdomainLabel(accountName)
  if (sanitized.length >= 3 && isValidDedicatedSubdomain(sanitized)) {
    return sanitized
  }
  const seed = (fallbackSeed?.trim() || accountName?.trim() || 'xmcl').toLowerCase()
  const alnumSeed = seed.replace(/[^a-z0-9]/g, '')
  const suffix = alnumSeed.length >= 6 ? alnumSeed.slice(0, 6) : hashSeedToAlnum(seed)
  return `player-${suffix}`
}

export interface DedicatedOfferTierMeta {
  tier: 'camp' | 'lodge' | 'village' | 'custom'
  shortTitle: string
  regionLabel: string
}

export interface DedicatedOfferRegionGroup {
  regionCode: string
  regionName: string
  regionGroup?: string
  continent?: 'asia' | 'europe' | 'north-america' | 'south-america' | string
  available: boolean
  minHourlyMinor: number
  currency: string
  offers: DedicatedRentalOffer[]
}

function inferDedicatedOfferTier(
  offer: Pick<DedicatedRentalOffer, 'offerId' | 'tier' | 'displayName'>,
): DedicatedOfferTierMeta['tier'] {
  const explicitTier = offer.tier
  if (explicitTier === 'camp' || explicitTier === 'lodge' || explicitTier === 'village') {
    return explicitTier
  }

  const normalized = `${offer.offerId} ${offer.displayName || ''}`.toLowerCase()
  if (/\bcamp\b/.test(normalized) || normalized.includes('together-camp')) {
    return 'camp'
  }
  if (/\blodge\b/.test(normalized) || normalized.includes('together-lodge')) {
    return 'lodge'
  }
  if (/\bvillage\b/.test(normalized) || normalized.includes('together-village')) {
    return 'village'
  }
  return 'custom'
}

const TIER_SORT_ORDER: Record<DedicatedOfferTierMeta['tier'], number> = {
  camp: 0,
  lodge: 1,
  village: 2,
  custom: 3,
}

export function resolveDedicatedOfferTierMeta(
  offer: Pick<DedicatedRentalOffer, 'offerId' | 'tier' | 'displayName' | 'regionCode' | 'regionName'>,
): DedicatedOfferTierMeta {
  const display = (offer.displayName || '').trim()
  const regionMatch = display.match(/\(([^)]+)\)\s*$/)
  const regionLabel = offer.regionName?.trim() || regionMatch?.[1]?.trim() || offer.regionCode

  const tier = inferDedicatedOfferTier(offer)
  if (tier === 'camp') {
    return { tier: 'camp', shortTitle: 'Camp', regionLabel }
  }
  if (tier === 'lodge') {
    return { tier: 'lodge', shortTitle: 'Lodge', regionLabel }
  }
  if (tier === 'village') {
    return { tier: 'village', shortTitle: 'Village', regionLabel }
  }

  const stripped = display
    .replace(/^together\s+/i, '')
    .replace(/\s*\([^)]+\)\s*$/, '')
    .trim()
  return {
    tier: 'custom',
    shortTitle: stripped || offer.offerId,
    regionLabel,
  }
}

export function groupDedicatedOffersByRegion(offers: DedicatedRentalOffer[]): DedicatedOfferRegionGroup[] {
  const grouped = new Map<string, {
    regionCode: string
    regionName: string
    regionGroup?: string
    continent?: DedicatedOfferRegionGroup['continent']
    currency: string
    minHourlyMinor: number
    available: boolean
    offers: Array<{ index: number; offer: DedicatedRentalOffer }>
  }>()

  for (let i = 0; i < offers.length; i++) {
    const offer = offers[i]
    const key = offer.regionCode
    const display = (offer.displayName || '').trim()
    const regionMatch = display.match(/\(([^)]+)\)\s*$/)
    const inferredRegionName = offer.regionName?.trim() || regionMatch?.[1]?.trim() || offer.regionCode

    const existing = grouped.get(key)
    if (!existing) {
      grouped.set(key, {
        regionCode: key,
        regionName: inferredRegionName,
        regionGroup: offer.regionGroup,
        continent: offer.continent,
        currency: offer.currency,
        minHourlyMinor: offer.hourlyMinor,
        available: offer.availabilityStatus !== 'coming_soon',
        offers: [{ index: i, offer }],
      })
      continue
    }

    if (!existing.regionName && inferredRegionName) {
      existing.regionName = inferredRegionName
    }
    if (!existing.regionGroup && offer.regionGroup) {
      existing.regionGroup = offer.regionGroup
    }
    if (!existing.continent && offer.continent) {
      existing.continent = offer.continent
    }
    existing.minHourlyMinor = Math.min(existing.minHourlyMinor, offer.hourlyMinor)
    existing.available = existing.available || offer.availabilityStatus !== 'coming_soon'
    existing.offers.push({ index: i, offer })
  }

  return Array.from(grouped.values()).map((group) => {
    const offersInTierOrder = [...group.offers]
      .sort((a, b) => {
        const tierA = inferDedicatedOfferTier(a.offer)
        const tierB = inferDedicatedOfferTier(b.offer)
        const orderDiff = TIER_SORT_ORDER[tierA] - TIER_SORT_ORDER[tierB]
        if (orderDiff !== 0) return orderDiff
        return a.index - b.index
      })
      .map((it) => it.offer)

    return {
      regionCode: group.regionCode,
      regionName: group.regionName,
      regionGroup: group.regionGroup,
      continent: group.continent,
      available: group.available,
      minHourlyMinor: group.minHourlyMinor,
      currency: group.currency,
      offers: offersInTierOrder,
    }
  })
}

export function formatDedicatedServerAddress(
  allocation?: Pick<DedicatedRentalAllocation, 'ip' | 'mcPort'>,
  service?: Pick<DedicatedRentalServiceRecord, 'hostname'>,
): string {
  const host = service?.hostname?.trim() || allocation?.ip?.trim()
  if (!host) return ''
  return allocation?.mcPort && allocation.mcPort !== 25565
    ? `${host}:${allocation.mcPort}`
    : host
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
