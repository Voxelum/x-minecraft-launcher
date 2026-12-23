import type {
  DedicatedRentalAllocation,
  DedicatedRentalAllocationStage,
  DedicatedRentalOffer,
  DedicatedRentalService,
  DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'
import { getErrorMessage } from './error'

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
  if (
    /\bcamp\b/.test(normalized)
    || normalized.includes('together-camp')
    || normalized.includes('dedicated-tpe-4g')
    || /\b2\s*vcpu\b.*\b4\s*gib\b/.test(normalized)
  ) {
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

export interface DedicatedRegionMapCoord {
  x: number
  y: number
  lat: number
  lon: number
  labelAnchor?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left' | 'top' | 'bottom'
}

export const DEDICATED_REGION_MAP_WIDTH = 1000
export const DEDICATED_REGION_MAP_HEIGHT = 480

/**
 * Projects WGS84 latitude/longitude onto our equirectangular 1000×480 SVG world map.
 * Longitude spans [-180, 180] → [0, 1000].
 * Latitude spans [80, -60] → [0, 480] (clips Antarctica for cleaner visual balance).
 */
export function projectLatLonToWorldMap(lat: number, lon: number): { x: number; y: number } {
  const clampedLon = Math.max(-180, Math.min(180, lon))
  const clampedLat = Math.max(-60, Math.min(80, lat))
  const x = Math.round(((clampedLon + 180) / 360) * DEDICATED_REGION_MAP_WIDTH * 10) / 10
  const y = Math.round(((80 - clampedLat) / 140) * DEDICATED_REGION_MAP_HEIGHT * 10) / 10
  return { x, y }
}

function makeRegionCoord(
  lat: number,
  lon: number,
  labelAnchor: DedicatedRegionMapCoord['labelAnchor'],
): DedicatedRegionMapCoord {
  const { x, y } = projectLatLonToWorldMap(lat, lon)
  return { x, y, lat, lon, labelAnchor }
}

export const DEDICATED_REGION_COORDINATES: Record<string, DedicatedRegionMapCoord> = {
  'us-siliconvalley-2': makeRegionCoord(37.35, -121.95, 'top-left'),
  'us-washington-1': makeRegionCoord(38.9, -77.0, 'top-left'),
  'br-saopaulo-1': makeRegionCoord(-23.5, -46.6, 'bottom-right'),
  'ger-frankfurt-1': makeRegionCoord(50.1, 8.7, 'top-right'),
  'sgp-singapore-1': makeRegionCoord(1.35, 103.8, 'bottom-left'),
  'cn-taiwan-2': makeRegionCoord(25.03, 121.56, 'top-right'),
}

const CONTINENT_FALLBACK_COORDINATES: Record<string, DedicatedRegionMapCoord> = {
  'north-america': makeRegionCoord(40.0, -98.0, 'top-left'),
  'south-america': makeRegionCoord(-16.0, -58.0, 'bottom-right'),
  europe: makeRegionCoord(49.0, 12.0, 'top-right'),
  asia: makeRegionCoord(26.0, 108.0, 'top-right'),
  africa: makeRegionCoord(4.0, 20.0, 'bottom-right'),
  oceania: makeRegionCoord(-25.0, 134.0, 'bottom-right'),
}

export function getDedicatedRegionMapCoord(
  regionCode: string,
  continent?: string,
): DedicatedRegionMapCoord {
  const direct = DEDICATED_REGION_COORDINATES[regionCode]
  if (direct) return direct
  const normalizedContinent = continent?.toLowerCase().trim()
  if (normalizedContinent && CONTINENT_FALLBACK_COORDINATES[normalizedContinent]) {
    return CONTINENT_FALLBACK_COORDINATES[normalizedContinent]
  }
  return DEDICATED_REGION_COORDINATES['cn-taiwan-2']
}

const EAST_ASIA_TIMEZONES = new Set([
  'Asia/Shanghai',
  'Asia/Chongqing',
  'Asia/Harbin',
  'Asia/Urumqi',
  'Asia/Taipei',
  'Asia/Hong_Kong',
  'Asia/Macau',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Pyongyang',
  'Asia/Ulaanbaatar',
  'Asia/Vladivostok',
  'Asia/Sakhalin',
  'Asia/Yakutsk',
  'Asia/Irkutsk',
])

const SE_ASIA_INDIA_OCEANIA_TIMEZONES = new Set([
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Bangkok',
  'Asia/Ho_Chi_Minh',
  'Asia/Saigon',
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
  'Asia/Manila',
  'Asia/Kolkata',
  'Asia/Calcutta',
  'Asia/Karachi',
  'Asia/Dhaka',
  'Asia/Colombo',
  'Asia/Kathmandu',
  'Asia/Yangon',
  'Asia/Rangoon',
  'Asia/Phnom_Penh',
  'Asia/Vientiane',
  'Asia/Brunei',
  'Pacific/Auckland',
  'Pacific/Fiji',
])

const EUROPE_MENA_AFRICA_TIMEZONES = new Set([
  'Atlantic/Reykjavik',
  'Atlantic/Canary',
  'Atlantic/Madeira',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Qatar',
  'Asia/Kuwait',
  'Asia/Jerusalem',
  'Asia/Tehran',
  'Asia/Istanbul',
  'Asia/Yekaterinburg',
  'Asia/Novosibirsk',
  'Asia/Omsk',
  'Asia/Almaty',
  'Asia/Tashkent',
  'Asia/Baku',
  'Asia/Tbilisi',
  'Asia/Yerevan',
])

const SOUTH_AMERICA_TIMEZONES = new Set([
  'America/Sao_Paulo',
  'America/Fortaleza',
  'America/Recife',
  'America/Bahia',
  'America/Belem',
  'America/Manaus',
  'America/Cuiaba',
  'America/Campo_Grande',
  'America/Buenos_Aires',
  'America/Santiago',
  'America/Bogota',
  'America/Lima',
  'America/Caracas',
  'America/Guayaquil',
  'America/La_Paz',
  'America/Asuncion',
  'America/Montevideo',
  'America/Guyana',
  'America/Paramaribo',
  'America/Cayenne',
])

function inferRegionFromTimeZone(timeZone?: string): string | undefined {
  const tz = timeZone?.trim()
  if (!tz) return undefined
  if (EAST_ASIA_TIMEZONES.has(tz)) return 'cn-taiwan-2'
  if (
    SE_ASIA_INDIA_OCEANIA_TIMEZONES.has(tz)
    || tz.startsWith('Australia/')
    || tz.startsWith('Indian/')
  ) {
    return 'sgp-singapore-1'
  }
  if (
    EUROPE_MENA_AFRICA_TIMEZONES.has(tz)
    || tz.startsWith('Europe/')
    || tz.startsWith('Africa/')
  ) {
    return 'ger-frankfurt-1'
  }
  if (SOUTH_AMERICA_TIMEZONES.has(tz) || tz.startsWith('America/Argentina/')) {
    return 'br-saopaulo-1'
  }
  if (
    tz.startsWith('America/')
    || tz.startsWith('US/')
    || tz.startsWith('Canada/')
    || tz.startsWith('Mexico/')
    || tz === 'Pacific/Honolulu'
  ) {
    return 'us-siliconvalley-2'
  }
  return undefined
}

function inferRegionFromLocaleTag(tag?: string): string | undefined {
  const normalized = tag?.trim().replace(/_/g, '-').toLowerCase()
  if (!normalized) return undefined

  // Explicit region-qualified tags first
  if (
    normalized === 'zh-cn'
    || normalized === 'zh-tw'
    || normalized === 'zh-hk'
    || normalized === 'zh-mo'
    || normalized === 'zh-hans'
    || normalized === 'zh-hant'
    || normalized.startsWith('ja')
    || normalized.startsWith('ko')
  ) {
    return 'cn-taiwan-2'
  }
  if (
    normalized === 'pt-br'
    || normalized === 'es-ar'
    || normalized === 'es-cl'
    || normalized === 'es-co'
    || normalized === 'es-pe'
    || normalized === 'es-ve'
    || normalized === 'es-uy'
    || normalized === 'es-ec'
    || normalized === 'es-py'
    || normalized === 'es-bo'
  ) {
    return 'br-saopaulo-1'
  }
  if (
    normalized === 'en-in'
    || normalized === 'en-sg'
    || normalized === 'en-au'
    || normalized === 'en-nz'
    || normalized === 'zh-sg'
    || normalized.startsWith('hi')
    || normalized.startsWith('id')
    || normalized.startsWith('vi')
    || normalized.startsWith('th')
    || normalized.startsWith('ms')
  ) {
    return 'sgp-singapore-1'
  }
  if (
    normalized === 'en-us'
    || normalized === 'en-ca'
    || normalized === 'es-mx'
    || normalized === 'fr-ca'
  ) {
    return 'us-siliconvalley-2'
  }
  if (
    normalized === 'es-es'
    || normalized === 'en-gb'
    || normalized.startsWith('de')
    || normalized.startsWith('fr')
    || normalized.startsWith('ru')
    || normalized.startsWith('pl')
    || normalized.startsWith('uk')
    || normalized.startsWith('tr')
    || normalized.startsWith('it')
    || normalized.startsWith('nl')
    || normalized.startsWith('sv')
    || normalized.startsWith('cs')
    || normalized.startsWith('pt')
  ) {
    return 'ger-frankfurt-1'
  }
  if (normalized.startsWith('zh')) {
    return 'cn-taiwan-2'
  }
  return undefined
}

export function inferNearestDedicatedRegion(input: {
  recommendedRegionCode?: string
  timeZone?: string
  locale?: string
  languages?: readonly string[]
  availableRegionCodes?: readonly string[]
}): string {
  const available = input.availableRegionCodes?.length
    ? new Set(input.availableRegionCodes)
    : undefined
  const isAllowed = (code?: string): code is string =>
    Boolean(code && (!available || available.has(code)))

  // Priority 1: Backend geo recommendation
  if (isAllowed(input.recommendedRegionCode)) {
    return input.recommendedRegionCode
  }

  // Priority 2: Client IANA timeZone hotspot
  const byTz = inferRegionFromTimeZone(input.timeZone)
  if (isAllowed(byTz)) {
    return byTz
  }

  // Priority 3: Client locale / languages fallback
  const localeCandidates: string[] = []
  if (input.locale) localeCandidates.push(input.locale)
  if (input.languages?.length) localeCandidates.push(...input.languages)
  for (const tag of localeCandidates) {
    const byLocale = inferRegionFromLocaleTag(tag)
    if (isAllowed(byLocale)) {
      return byLocale
    }
  }

  // Priority 4: First available region code or default Taipei II
  if (input.availableRegionCodes?.length) {
    return input.availableRegionCodes[0]
  }
  return 'cn-taiwan-2'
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

export const DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS = 8

export type DedicatedPlayerTier = 'camp' | 'lodge' | 'village'

export const DEFAULT_DEDICATED_PLAYER_TIER: DedicatedPlayerTier = 'lodge'

export const DEDICATED_PLAYER_COUNT_RANGES: Record<DedicatedPlayerTier, string> = {
  camp: '2–6',
  lodge: '4–12',
  village: '8–25',
}

export interface DedicatedPlayerCountOption {
  tier: DedicatedPlayerTier
  rangeLabel: string
  maxViewDistance: number
  offer: DedicatedRentalOffer
}

export function getDedicatedPlayerCountOptions(
  offers: DedicatedRentalOffer[],
): DedicatedPlayerCountOption[] {
  const byTier = new Map<DedicatedPlayerTier, DedicatedRentalOffer>()
  for (const offer of offers) {
    const tier = inferDedicatedOfferTier(offer)
    if ((tier === 'camp' || tier === 'lodge' || tier === 'village') && !byTier.has(tier)) {
      byTier.set(tier, offer)
    }
  }
  const orderedTiers: DedicatedPlayerTier[] = ['camp', 'lodge', 'village']
  const options: DedicatedPlayerCountOption[] = []
  for (const tier of orderedTiers) {
    const offer = byTier.get(tier)
    if (!offer) continue
    options.push({
      tier,
      rangeLabel: DEDICATED_PLAYER_COUNT_RANGES[tier],
      maxViewDistance: resolveDedicatedTierLimits(offer).maxViewDistance,
      offer,
    })
  }
  return options
}

export function resolveDedicatedOfferForPlayerTier(
  offers: DedicatedRentalOffer[],
  preferredTier: DedicatedPlayerTier = DEFAULT_DEDICATED_PLAYER_TIER,
): DedicatedRentalOffer | undefined {
  if (!offers.length) return undefined
  const preferred = offers.find((o) => inferDedicatedOfferTier(o) === preferredTier)
  if (preferred) return preferred
  if (preferredTier !== DEFAULT_DEDICATED_PLAYER_TIER) {
    const defaultTier = offers.find((o) => inferDedicatedOfferTier(o) === DEFAULT_DEDICATED_PLAYER_TIER)
    if (defaultTier) return defaultTier
  }
  return offers.find((o) => o.availabilityStatus !== 'coming_soon') ?? offers[0]
}

export function estimateDedicatedMonthlyTotalForWeeklyHours(
  offer: Pick<DedicatedRentalOffer, 'monthlyBaseMinor' | 'hourlyMinor'>,
  weeklyHours = DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
): number {
  return offer.monthlyBaseMinor + Math.round(weeklyHours * 4 * offer.hourlyMinor)
}

const TYPICAL_MONTHLY_HOST_BASELINE_MINOR: Record<DedicatedOfferTierMeta['tier'], number> = {
  camp: 1790,
  lodge: 2380,
  village: 3500,
  custom: 0,
}

export function estimateDedicatedMonthlySavingsForWeeklyHours(
  offer: Pick<DedicatedRentalOffer, 'offerId' | 'tier' | 'displayName' | 'monthlyBaseMinor' | 'hourlyMinor' | 'billingMode'>,
  weeklyHours = DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
): number {
  if (!isDedicatedOfferHourly(offer)) {
    return 0
  }
  const tier = inferDedicatedOfferTier(offer)
  const baseline = TYPICAL_MONTHLY_HOST_BASELINE_MINOR[tier]
  if (baseline <= 0) {
    return 0
  }
  const estimated = estimateDedicatedMonthlyTotalForWeeklyHours(offer, weeklyHours)
  return Math.max(0, baseline - estimated)
}

export function formatDedicatedMoney(currency: string, amountMinor: number, locale: string): string {
  const fractionDigits =
    new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    amountMinor / 10 ** fractionDigits,
  )
}

type RentalStepApi = Pick<
  DedicatedRentalService,
  'reconcileDedicatedRentalService' | 'bootstrapDedicatedRentalService' | 'releaseDedicatedRentalService'
>

// The renderer service factory caches one proxy shared by all rental panels.
const rentalSteps = new WeakMap<RentalStepApi, {
  pending: Map<string, Promise<void>>
  bootstrapped: Set<string>
}>()

export async function advanceDedicatedServerStep(
  serviceApi: RentalStepApi,
  record: DedicatedRentalServiceRecord,
): Promise<void> {
  const id = record.activeAllocation?.allocationId
  if (!id) return
  let state = rentalSteps.get(serviceApi)
  if (!state) {
    state = { pending: new Map(), bootstrapped: new Set() }
    rentalSteps.set(serviceApi, state)
  }
  const pending = state.pending.get(id)
  if (pending) return pending
  const step = runRentalStep(serviceApi, record, state.bootstrapped)
  state.pending.set(id, step)
  try {
    await step
  } finally {
    state.pending.delete(id)
  }
}

async function runRentalStep(
  serviceApi: RentalStepApi,
  record: DedicatedRentalServiceRecord,
  bootstrappedAllocationIds: Set<string>,
): Promise<void> {
  const alloc = record.activeAllocation
  if (!alloc || record.saveStatus === 'recovery_required' || record.saveStatus === 'saving') return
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
      await serviceApi.bootstrapDedicatedRentalService(record.serviceId)
      bootstrappedAllocationIds.add(alloc.allocationId)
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

export interface DedicatedTierLimits {
  maxPlayers: number
  maxViewDistance: number
}

export function resolveDedicatedTierLimits(
  offer?: Pick<DedicatedRentalOffer, 'offerId' | 'tier' | 'displayName' | 'memoryGiB'>,
): DedicatedTierLimits {
  if (!offer) {
    return { maxPlayers: 10, maxViewDistance: 10 }
  }
  const tier = inferDedicatedOfferTier(offer)
  if (tier === 'camp') {
    return { maxPlayers: 10, maxViewDistance: 10 }
  }
  if (tier === 'lodge') {
    return { maxPlayers: 20, maxViewDistance: 12 }
  }
  if (tier === 'village') {
    return { maxPlayers: 40, maxViewDistance: 16 }
  }
  if (offer.memoryGiB >= 16) {
    return { maxPlayers: 40, maxViewDistance: 16 }
  }
  if (offer.memoryGiB >= 8) {
    return { maxPlayers: 20, maxViewDistance: 12 }
  }
  return { maxPlayers: 10, maxViewDistance: 10 }
}

export function extractDedicatedErrorCode(error: unknown): string | undefined {
  const err = error as { exception?: { code?: unknown }; code?: unknown } | undefined
  if (typeof err?.exception?.code === 'string' && err.exception.code.trim()) {
    return err.exception.code.trim()
  }
  if (typeof err?.code === 'string' && err.code.trim()) {
    return err.code.trim()
  }
  return undefined
}

export function formatDedicatedRentalError(
  error: unknown,
  t: (key: string, params?: Record<string, unknown>) => string,
  fallbackKey?: string,
): string {
  const msg = getErrorMessage(error)
  const code = extractDedicatedErrorCode(error) ?? ''
  const combined = `${code} ${msg}`.toLowerCase()
  if (combined.includes('world_save_pending') || combined.includes('recovery_required')) {
    return t('dedicatedServer.saveLocked')
  }
  if (combined.includes('dedicated_start_rate_limited')) {
    return t('dedicatedServer.startRateLimited')
  }
  if (combined.includes('world_download_rate_limited')) {
    return t('dedicatedServer.downloadWorldRateLimited')
  }
  if (combined.includes('dedicated_world_upload_requires_stopped')) {
    return t('dedicatedServer.uploadWorldRequiresStopped')
  }
  if (combined.includes('world_upload_exceeds_quota')) {
    return t('dedicatedServer.uploadWorldExceedsQuota')
  }
  if (combined.includes('world_upload_rate_limited')) {
    return t('dedicatedServer.uploadWorldRateLimited')
  }
  if (combined.includes('world_upload_missing_or_size_mismatch') || combined.includes('world_upload_failed')) {
    return t('dedicatedServer.uploadWorldError')
  }
  if (combined.includes('top_up_below_minimum')) {
    return t('multiplayer.topUpBelowMinimum')
  }
  if (combined.includes('subdomain_taken')) {
    return t('dedicatedServer.subdomainTaken')
  }
  if (combined.includes('subdomain_reserved') || combined.includes('reserved_subdomain')) {
    return t('dedicatedServer.subdomainReserved')
  }
  if (combined.includes('insufficient_balance')) {
    return t('dedicatedServer.insufficientBalanceError')
  }
  if (combined.includes('invalid_subdomain') || combined.includes('subdomain_invalid')) {
    return t('dedicatedServer.subdomainInvalid')
  }
  return msg || (fallbackKey ? t(fallbackKey) : '')
}

export function isInsufficientBalanceError(error: unknown): boolean {
  const msg = getErrorMessage(error)
  const code = extractDedicatedErrorCode(error) ?? ''
  return `${code} ${msg}`.toLowerCase().includes('insufficient_balance')
}

export const DEDICATED_STARTER_PACK_PRESETS_MINOR = [500, 1000, 2000] as const

export function calculateStarterPackTotalMinor(
  offer: Pick<DedicatedRentalOffer, 'monthlyBaseMinor'>,
  runtimeTopUpMinor: number,
): number {
  const topUp = Math.max(0, Math.round(runtimeTopUpMinor))
  return offer.monthlyBaseMinor + topUp
}

export function estimateDedicatedHoursFromMinor(
  amountMinor: number,
  hourlyMinor: number,
): number {
  if (!Number.isFinite(amountMinor) || amountMinor <= 0 || !Number.isFinite(hourlyMinor) || hourlyMinor <= 0) {
    return 0
  }
  return Math.round((amountMinor / hourlyMinor) * 10) / 10
}

export function formatEstimatedHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0'
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1)
}

export function mapLocaleToWebLocale(locale?: string): string {
  const raw = (locale || 'en').trim().toLowerCase()
  if (raw.startsWith('zh-tw') || raw.startsWith('zh-hk') || raw.startsWith('zh-hant')) {
    return 'zh-TW'
  }
  if (raw.startsWith('zh')) {
    return 'zh'
  }
  if (raw.startsWith('ja') || raw.startsWith('jp')) return 'jp'
  if (raw.startsWith('ko')) return 'ko'
  if (raw.startsWith('ru')) return 'ru'
  if (raw.startsWith('es')) return 'es'
  if (raw.startsWith('fr')) return 'fr'
  if (raw.startsWith('de')) return 'de'
  if (raw.startsWith('pt')) return 'pt'
  return 'en'
}

export function mapLocaleToWaffoLanguage(locale?: string): string {
  const raw = (locale || 'en').trim().toLowerCase()
  if (raw.startsWith('zh-hk') || raw.startsWith('zh-hant-hk')) {
    return 'zh-Hant-HK'
  }
  if (raw.startsWith('zh-tw') || raw.startsWith('zh-hant')) {
    return 'zh-Hant-TW'
  }
  if (raw.startsWith('zh')) return 'zh-Hans'
  if (raw.startsWith('ja')) return 'ja-JP'
  if (raw.startsWith('ko')) return 'ko-KR'
  if (raw.startsWith('ru')) return 'ru-RU'
  if (raw.startsWith('pt')) return 'pt-BR'
  if (raw.startsWith('es')) return 'es-MX'
  if (raw.startsWith('vi')) return 'vi-VN'
  if (raw.startsWith('id')) return 'id-ID'
  if (raw.startsWith('pl')) return 'pl-PL'
  if (raw.startsWith('tr')) return 'tr-TR'
  if (raw.startsWith('th')) return 'th-TH'
  return 'en'
}

export function buildDedicatedFundingShareUrl(
  shareCode: string,
  options?: { locale?: string; shareOrigin?: string; dnsBaseDomain?: string },
): string {
  const webLocale = mapLocaleToWebLocale(options?.locale)
  const origin = options?.shareOrigin
    || (options?.dnsBaseDomain?.includes('staging') ? 'https://staging.xmcl.app' : 'https://www.xmcl.app')
  return `${origin.replace(/\/+$/, '')}/${webLocale}/together/fund?code=${encodeURIComponent(shareCode)}`
}

export function formatGraceCountdown(graceExpiresAt: string | undefined, nowMs: number): string | undefined {
  if (!graceExpiresAt) return undefined
  const expiresMs = Date.parse(graceExpiresAt)
  if (!Number.isFinite(expiresMs)) return undefined
  const remainingSec = Math.max(0, Math.ceil((expiresMs - nowMs) / 1000))
  const mins = Math.floor(remainingSec / 60)
  const secs = remainingSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export interface DedicatedTierPresentation {
  color: 'success' | 'info' | 'warning' | 'primary'
  titleClass: string
}

export function getDedicatedTierPresentation(
  offer: Pick<DedicatedRentalOffer, 'offerId' | 'tier' | 'displayName'>,
): DedicatedTierPresentation {
  switch (inferDedicatedOfferTier(offer)) {
    case 'camp':
      return { color: 'success', titleClass: 'text-emerald-400' }
    case 'lodge':
      return { color: 'info', titleClass: 'text-sky-400' }
    case 'village':
      return { color: 'warning', titleClass: 'text-amber-400' }
    default:
      return { color: 'primary', titleClass: 'text-primary' }
  }
}

export interface DedicatedStagePresentation {
  color: 'default' | 'success' | 'error' | 'warning'
  icon: 'check_circle' | 'error' | 'pause_circle' | 'cancel'
  label: string
  hint: string
  canStart: boolean
  canStop: boolean
}

export function canCancelRental(service: DedicatedRentalServiceRecord) {
  return service.status !== 'cancelled' && !service.activeAllocation && !service.activeAllocationId
}

export function isRentalLive(service: RentalStageInput) {
  const run = service.activeAllocation
  return service.status !== 'cancelled' && service.saveStatus !== 'saving' && service.saveStatus !== 'recovery_required'
    && run?.stage === 'ready' && run.desiredState === 'running' && run.generation === service.generation
    && (!service.activeAllocationId || service.activeAllocationId === run.allocationId)
}

export function sameLiveRental(before: DedicatedRentalServiceRecord, after?: DedicatedRentalServiceRecord) {
  return !!after && isRentalLive(before) && isRentalLive(after) && before.serviceId === after.serviceId
    && before.generation === after.generation && before.activeAllocation?.allocationId === after.activeAllocation?.allocationId
    && formatDedicatedServerAddress(before.activeAllocation, before) === formatDedicatedServerAddress(after.activeAllocation, after)
}

export function rentalAllocationEnded(before: DedicatedRentalServiceRecord[], after: DedicatedRentalServiceRecord[]) {
  const remaining = new Set(after.map(s => s.activeAllocationId || s.activeAllocation?.allocationId))
  return before.some((s) => {
    const id = s.activeAllocationId || s.activeAllocation?.allocationId
    return !!id && !remaining.has(id)
  })
}

export function hasRecoveryCopy(service: DedicatedRentalServiceRecord) {
  const copy = service.recoverySnapshot
  return service.saveStatus === 'recovery_required' && !!copy?.revisionId?.trim()
    && copy.generation === service.generation && !!copy.allocationId?.trim()
    && (!service.activeAllocationId || service.activeAllocationId === copy.allocationId)
    && (!service.activeAllocation || service.activeAllocation.allocationId === copy.allocationId)
}

export function shouldPollRental(service: DedicatedRentalServiceRecord) {
  if (service.status === 'cancelled') return false
  const run = service.activeAllocation
  if (service.saveStatus === 'recovery_required') {
    // Read-only: the sweeper releases a committed rescue. Don't spin on a quarantined JVM
    // or stop refreshing before the reservation is settled and cancellation becomes available.
    return (run?.stage === 'saved' || run?.stage === 'releasing') && hasRecoveryCopy(service)
      && run.savedRevisionId === service.recoverySnapshot?.revisionId
  }
  return service.saveStatus === 'saving' || isDedicatedServerTransitional(run?.stage)
}

export function estimateRentalCost(readyAt: string, stoppedAt: string | undefined, now: number, minimum: number, hourly: number) {
  const end = stoppedAt ? Date.parse(stoppedAt) : now
  const seconds = Math.max(minimum, Math.floor((end - Date.parse(readyAt)) / 1000), 0)
  return Math.round(hourly * seconds / 3600)
}

type RentalStageInput = Pick<DedicatedRentalServiceRecord, 'activeAllocation' | 'saveStatus' | 'canonical' | 'activeAllocationId'>
  & Partial<Pick<DedicatedRentalServiceRecord, 'generation' | 'status'>>

// A retained canonical can predate a failed start or coexist with a rescue.
// Its availability does not prove that the latest run was saved.
export function hasDownloadableRentalWorld(service: RentalStageInput) {
  return !!service.canonical?.revisionId?.trim()
}

export function hasConfirmedRentalWorld(service: RentalStageInput) {
  return hasDownloadableRentalWorld(service)
    && service.canonical?.generation === service.generation
    && service.saveStatus !== 'saving' && service.saveStatus !== 'recovery_required'
}

export function getDedicatedStagePresentation(
  service: RentalStageInput,
  t: (key: string, params?: Record<string, unknown>) => string,
): DedicatedStagePresentation {
  if (service.status === 'cancelled') {
    return {
      color: 'default',
      icon: 'cancel',
      label: t('dedicatedServer.cancelled'),
      hint: hasConfirmedRentalWorld(service) ? t('dedicatedServer.retainedWorld') : '',
      canStart: false,
      canStop: false,
    }
  }
  const run = service.activeAllocation
  const stage = run?.stage === 'ready' && !isRentalLive(service) ? 'stopping' : run?.stage
  const stageKey = stage ?? 'idle'
  const idle = !stage || stage === 'released'
  const saving = service.saveStatus === 'saving'
  const unconfirmed = service.saveStatus === 'recovery_required'
    || (service.saveStatus === 'saved' && (!service.canonical || service.canonical.generation !== service.generation))
  if (saving || unconfirmed) {
    return {
      color: saving ? 'warning' : 'error',
      icon: saving ? 'pause_circle' : 'error',
      label: t(saving ? 'dedicatedServer.savePending' : 'dedicatedServer.saveRecovery'),
      hint: t('dedicatedServer.saveLocked'),
      canStart: false,
      canStop: false,
    }
  }
  const color: DedicatedStagePresentation['color'] = !stage || stage === 'released'
    ? 'default'
    : stage === 'ready'
      ? 'success'
      : stage === 'failed'
        ? 'error'
        : 'warning'
  const icon: DedicatedStagePresentation['icon'] = stage === 'ready'
    ? 'check_circle'
    : stage === 'failed'
      ? 'error'
      : 'pause_circle'
  return {
    color,
    icon,
    label: t(`dedicatedServer.stage.${stageKey}`),
    hint: idle || stage === 'saved' || stage === 'enrolled' ? t(`dedicatedServer.stage.${stageKey}`) : t(`dedicatedServer.stageHint.${stageKey}`),
    canStart: !service.activeAllocationId && !service.activeAllocation,
    canStop: stage === 'ready' || stage === 'enrolled' || stage === 'bootstrapping' || stage === 'creating',
  }
}

export function createDedicatedIdempotencyKey(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `xmcl-${prefix}-${rand}`
}

export function isDedicatedOfferHourly(
  offer?: Pick<DedicatedRentalOffer, 'billingMode' | 'hourlyMinor'>,
): boolean {
  return !!offer && offer.billingMode !== 'monthly_flat' && offer.hourlyMinor > 0
}
