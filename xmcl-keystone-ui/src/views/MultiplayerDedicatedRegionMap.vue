<template>
  <section
    data-testid="dedicated-region-map"
    class="region-map-card surface-card-subsection theme-card overflow-hidden"
  >
    <!-- Header Bar -->
    <div class="region-map-header flex flex-wrap items-center justify-between gap-2 px-4 pt-3.5 pb-2">
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <v-icon size="18" color="primary">public</v-icon>
        <span class="text-sm font-semibold">{{ t('dedicatedServer.regionLabel') }}</span>
        <v-chip
          v-if="selectedRegion"
          size="x-small"
          color="primary"
          variant="tonal"
          class="font-semibold"
        >
          {{ selectedRegion.regionName }}
        </v-chip>
        <span class="text-xs opacity-60 hidden sm:inline">
          {{ t('dedicatedServer.regionMapHint') }}
        </span>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <v-chip
          v-if="isSelectedNearest && nearestRegion"
          size="x-small"
          color="success"
          variant="tonal"
          prepend-icon="bolt"
          data-testid="dedicated-region-nearest-indicator"
        >
          {{ t('dedicatedServer.autoSelectedNearest') }}
        </v-chip>
        <v-btn
          v-else-if="nearestRegion"
          size="x-small"
          color="primary"
          variant="tonal"
          prepend-icon="my_location"
          data-testid="dedicated-region-switch-nearest"
          @click="emit('select', nearestRegion.regionCode)"
        >
          {{ t('dedicatedServer.switchToNearest', { region: nearestRegion.regionName }) }}
        </v-btn>
      </div>
    </div>

    <!-- Interactive Natural Earth SVG World Map + Crisp Native-Resolution HTML Beacon Overlays -->
    <div class="region-map-canvas px-3 pb-2">
      <div class="region-map-stage">
        <svg
          viewBox="0 0 1000 480"
          class="region-map-svg w-full h-full block select-none"
          role="img"
          :aria-label="t('dedicatedServer.regionLabel')"
        >
          <defs>
            <!-- Ambient spotlight centered on the selected region -->
            <radialGradient
              id="dedicated-region-spotlight"
              gradientUnits="userSpaceOnUse"
              :cx="selectedCoord.x"
              :cy="selectedCoord.y"
              r="220"
            >
              <stop offset="0%" stop-color="rgb(var(--v-theme-primary))" stop-opacity="0.22" />
              <stop offset="50%" stop-color="rgb(var(--v-theme-primary))" stop-opacity="0.07" />
              <stop offset="100%" stop-color="rgb(var(--v-theme-primary))" stop-opacity="0" />
            </radialGradient>

            <!-- Soft glow filter for active beacon -->
            <filter id="dedicated-beacon-glow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <!-- Latitude / Longitude Graticule -->
          <g class="map-graticule" stroke="currentColor" stroke-width="0.6" opacity="0.08" fill="none">
            <!-- Latitudes: 60N(68.6), 30N(171.4), 0(274.3), 30S(377.1) -->
            <line x1="0" y1="68.6" x2="1000" y2="68.6" stroke-dasharray="3 5" />
            <line x1="0" y1="171.4" x2="1000" y2="171.4" stroke-dasharray="3 5" />
            <line x1="0" y1="274.3" x2="1000" y2="274.3" stroke-dasharray="4 4" opacity="1.5" />
            <line x1="0" y1="377.1" x2="1000" y2="377.1" stroke-dasharray="3 5" />
            <!-- Longitudes: -120(166.7), -60(333.3), 0(500), 60(666.7), 120(833.3) -->
            <line x1="166.7" y1="0" x2="166.7" y2="480" stroke-dasharray="3 5" />
            <line x1="333.3" y1="0" x2="333.3" y2="480" stroke-dasharray="3 5" />
            <line x1="500" y1="0" x2="500" y2="480" stroke-dasharray="3 5" />
            <line x1="666.7" y1="0" x2="666.7" y2="480" stroke-dasharray="3 5" />
            <line x1="833.3" y1="0" x2="833.3" y2="480" stroke-dasharray="3 5" />
          </g>

          <!-- Ambient spotlight behind selected node -->
          <circle
            :cx="selectedCoord.x"
            :cy="selectedCoord.y"
            r="220"
            fill="url(#dedicated-region-spotlight)"
            class="map-spotlight"
          />

          <!-- Natural Earth 110m Landmass Vector Path -->
          <path
            :d="WORLD_MAP_LAND_PATH"
            fill-rule="evenodd"
            class="map-continents"
          />

          <!-- Decorative Global Mesh Arcs -->
          <g class="map-mesh-arcs" fill="none">
            <path
              v-for="arc in meshArcs"
              :key="arc.id"
              :d="arc.d"
              :class="[
                'map-arc',
                { 'map-arc--active': arc.connectedToSelected },
              ]"
            />
          </g>

          <!-- Interactive Region Beacons (pure crisp geometry, no tiny scaled SVG text) -->
          <g
            v-for="node in regionNodes"
            :key="node.region.regionCode"
            :data-testid="`dedicated-region-pin-${node.region.regionCode}`"
            class="map-beacon"
            :class="{
              'map-beacon--selected': node.selected,
              'map-beacon--hovered': hoveredRegionCode === node.region.regionCode,
              'map-beacon--nearest': node.nearest,
              'map-beacon--unavailable': !node.region.available,
            }"
            role="button"
            tabindex="0"
            :aria-label="`${node.region.regionName} (${formatMoney(node.region.currency, node.region.minHourlyMinor)}/hr)`"
            :aria-pressed="node.selected"
            @mouseenter="hoveredRegionCode = node.region.regionCode"
            @mouseleave="hoveredRegionCode = undefined"
            @focus="hoveredRegionCode = node.region.regionCode"
            @blur="hoveredRegionCode = undefined"
            @click="emit('select', node.region.regionCode)"
            @keydown.enter.prevent="emit('select', node.region.regionCode)"
            @keydown.space.prevent="emit('select', node.region.regionCode)"
          >
            <!-- Generous invisible hit area -->
            <circle :cx="node.coord.x" :cy="node.coord.y" r="26" fill="transparent" />

            <!-- Dual animated radar pulse rings for selected node -->
            <template v-if="node.selected">
              <circle
                :cx="node.coord.x"
                :cy="node.coord.y"
                r="11"
                class="beacon-pulse beacon-pulse--outer"
              />
              <circle
                :cx="node.coord.x"
                :cy="node.coord.y"
                r="11"
                class="beacon-pulse beacon-pulse--inner"
              />
            </template>

            <!-- Nearest subtle halo when not selected -->
            <circle
              v-else-if="node.nearest"
              :cx="node.coord.x"
              :cy="node.coord.y"
              r="12"
              class="beacon-nearest-halo"
            />

            <!-- Outer Ring -->
            <circle
              :cx="node.coord.x"
              :cy="node.coord.y"
              :r="node.selected ? 10 : 7"
              class="beacon-ring"
            />

            <!-- Core Dot -->
            <circle
              :cx="node.coord.x"
              :cy="node.coord.y"
              :r="node.selected ? 5.2 : 4"
              class="beacon-core"
              :filter="node.selected ? 'url(#dedicated-beacon-glow)' : undefined"
            />
          </g>
        </svg>

        <!-- Native-resolution HTML floating callout (never shrunk by SVG viewBox) -->
        <div
          v-if="calloutNode"
          class="map-callout"
          :class="[
            `map-callout--${calloutNode.calloutSide}`,
            { 'map-callout--selected': calloutNode.selected },
          ]"
          :style="{
            left: `${(calloutNode.coord.x / 1000) * 100}%`,
            top: `${(calloutNode.coord.y / 480) * 100}%`,
          }"
        >
          <span
            class="map-callout__dot"
            :class="{
              'map-callout__dot--selected': calloutNode.selected,
              'map-callout__dot--nearest': calloutNode.nearest && !calloutNode.selected,
            }"
          />
          <span class="map-callout__name">{{ calloutNode.region.regionName }}</span>
          <span class="map-callout__sep">·</span>
          <span class="map-callout__price">
            {{ formatMoney(calloutNode.region.currency, calloutNode.region.minHourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}
          </span>
        </div>
      </div>
    </div>

    <!-- Compact Region Quick-Select Pills Strip -->
    <div class="region-pills-strip px-3.5 pb-3.5 pt-1">
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <button
          v-for="region in regions"
          :key="region.regionCode"
          type="button"
          :data-testid="`dedicated-region-pill-${region.regionCode}`"
          class="region-pill text-left"
          :class="{
            'region-pill--selected': region.regionCode === selectedRegionCode,
            'region-pill--unavailable': !region.available,
          }"
          :aria-pressed="region.regionCode === selectedRegionCode"
          @mouseenter="hoveredRegionCode = region.regionCode"
          @mouseleave="hoveredRegionCode = undefined"
          @click="emit('select', region.regionCode)"
        >
          <div class="flex items-center justify-between gap-1.5 min-w-0">
            <div class="flex items-center gap-1.5 min-w-0">
              <span
                class="region-pill__dot shrink-0"
                :class="{
                  'region-pill__dot--active': region.regionCode === selectedRegionCode,
                  'region-pill__dot--nearest': region.regionCode === nearestRegionCode,
                }"
              />
              <span class="text-xs font-semibold truncate">{{ region.regionName }}</span>
            </div>
            <span
              v-if="region.regionCode === nearestRegionCode"
              class="region-pill__nearest-badge shrink-0"
            >
              {{ t('dedicatedServer.nearestBadge') }}
            </span>
            <span
              v-else-if="!region.available"
              class="region-pill__soon-badge shrink-0"
            >
              {{ t('dedicatedServer.comingSoon') }}
            </span>
          </div>
          <div class="mt-1 flex items-center justify-between gap-1 text-[11px] opacity-70">
            <span class="truncate">{{ region.regionGroup || region.regionCode }}</span>
            <span class="shrink-0 font-medium opacity-90">
              {{ formatMoney(region.currency, region.minHourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}
            </span>
          </div>
        </button>
      </div>
    </div>
  </section>
</template>

<script lang="ts" setup>
import {
  formatDedicatedMoney,
  getDedicatedRegionMapCoord,
  type DedicatedOfferRegionGroup,
} from '@/util/dedicatedRental'
import { WORLD_MAP_LAND_PATH } from '@/util/worldMapLandPath'

const props = defineProps<{
  regions: DedicatedOfferRegionGroup[]
  selectedRegionCode?: string
  nearestRegionCode?: string
}>()

const emit = defineEmits<{
  (e: 'select', regionCode: string): void
}>()

const { t, locale } = useI18n()
const hoveredRegionCode = ref<string>()

function formatMoney(currency: string, minor: number) {
  return formatDedicatedMoney(currency, minor, locale.value || 'en-US')
}

const selectedRegion = computed(() =>
  props.regions.find((r) => r.regionCode === props.selectedRegionCode) || props.regions[0],
)

const nearestRegion = computed(() =>
  props.regions.find((r) => r.regionCode === props.nearestRegionCode),
)

const isSelectedNearest = computed(() =>
  Boolean(
    props.nearestRegionCode
    && props.selectedRegionCode
    && props.nearestRegionCode === props.selectedRegionCode,
  ),
)

const selectedCoord = computed(() => {
  const r = selectedRegion.value
  return getDedicatedRegionMapCoord(r?.regionCode || 'cn-taiwan-2', r?.continent)
})

const regionNodes = computed(() =>
  props.regions.map((region) => {
    const coord = getDedicatedRegionMapCoord(region.regionCode, region.continent)
    const selected = region.regionCode === props.selectedRegionCode
    const nearest = region.regionCode === props.nearestRegionCode
    // Position callout toward map interior so it never clips outside edges
    const calloutSide = coord.x > 740
      ? 'left'
      : coord.y < 120
        ? 'bottom'
        : 'top'
    return {
      region,
      coord,
      selected,
      nearest,
      calloutSide,
    }
  }),
)

const calloutNode = computed(() => {
  if (hoveredRegionCode.value) {
    const hovered = regionNodes.value.find((n) => n.region.regionCode === hoveredRegionCode.value)
    if (hovered) return hovered
  }
  return regionNodes.value.find((n) => n.selected)
})

const meshArcs = computed(() => {
  const nodes = regionNodes.value
  if (nodes.length < 2) return []

  const pairs: Array<[number, number]> = []
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]
      const b = nodes[j]
      const dist = Math.hypot(a.coord.x - b.coord.x, a.coord.y - b.coord.y)
      if (dist < 420) {
        pairs.push([i, j])
      }
    }
  }

  return pairs.map(([i, j]) => {
    const a = nodes[i]
    const b = nodes[j]
    const mx = (a.coord.x + b.coord.x) / 2
    const my = (a.coord.y + b.coord.y) / 2 - Math.min(52, Math.hypot(a.coord.x - b.coord.x, a.coord.y - b.coord.y) * 0.16)
    return {
      id: `${a.region.regionCode}--${b.region.regionCode}`,
      d: `M ${a.coord.x} ${a.coord.y} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.coord.x} ${b.coord.y}`,
      connectedToSelected: a.selected || b.selected,
    }
  })
})
</script>

<style scoped>
.region-map-card {
  border-radius: 16px;
  border: 1px solid var(--color-border, rgba(128, 128, 128, 0.22));
  background: var(--surface-bg, rgba(var(--v-theme-surface), 0.72));
}

.region-map-stage {
  position: relative;
  width: 100%;
  max-width: 720px;
  aspect-ratio: 1000 / 480;
  margin: 0 auto;
}

.map-continents {
  fill: rgba(var(--v-theme-on-surface), 0.14);
  stroke: rgba(var(--v-theme-on-surface), 0.26);
  stroke-width: 0.75;
  stroke-linejoin: round;
}

.map-spotlight {
  transition: cx 0.35s ease, cy 0.35s ease;
}

.map-arc {
  stroke: rgba(var(--v-theme-on-surface), 0.14);
  stroke-width: 1;
  stroke-dasharray: 3 4;
  transition: stroke 0.25s ease, opacity 0.25s ease;
}

.map-arc--active {
  stroke: rgba(var(--v-theme-primary), 0.45);
  stroke-width: 1.4;
  stroke-dasharray: 4 4;
}

.map-beacon {
  cursor: pointer;
  outline: none;
}

.beacon-ring {
  fill: rgba(var(--v-theme-surface), 0.88);
  stroke: rgba(var(--v-theme-on-surface), 0.52);
  stroke-width: 1.7;
  transition: r 0.2s ease, stroke 0.2s ease, fill 0.2s ease;
}

.beacon-core {
  fill: rgba(var(--v-theme-on-surface), 0.82);
  transition: r 0.2s ease, fill 0.2s ease;
}

.map-beacon:hover .beacon-ring,
.map-beacon:focus-visible .beacon-ring,
.map-beacon--hovered .beacon-ring {
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 2.2;
}

.map-beacon:hover .beacon-core,
.map-beacon:focus-visible .beacon-core,
.map-beacon--hovered .beacon-core {
  fill: rgb(var(--v-theme-primary));
}

.map-beacon--selected .beacon-ring {
  fill: rgba(var(--v-theme-primary), 0.22);
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 2.2;
}

.map-beacon--selected .beacon-core {
  fill: rgb(var(--v-theme-primary));
}

.beacon-nearest-halo {
  fill: rgba(var(--v-theme-success), 0.16);
  stroke: rgba(var(--v-theme-success), 0.55);
  stroke-width: 1.2;
}

.beacon-pulse {
  fill: none;
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.8;
  transform-box: fill-box;
  transform-origin: center;
  animation: region-radar-pulse 2.4s cubic-bezier(0.2, 0.7, 0.2, 1) infinite;
}

.beacon-pulse--inner {
  animation-delay: 1.2s;
}

@keyframes region-radar-pulse {
  0% {
    transform: scale(0.8);
    opacity: 0.78;
  }
  100% {
    transform: scale(2.8);
    opacity: 0;
  }
}

/* Native-resolution HTML callout pill (always crisp 12px UI typography) */
.map-callout {
  position: absolute;
  pointer-events: none;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.2;
  background: rgba(var(--v-theme-surface), 0.94);
  color: rgb(var(--v-theme-on-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.16);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(8px);
  transition: left 0.2s ease, top 0.2s ease, border-color 0.2s ease;
}

.map-callout--selected {
  border-color: rgba(var(--v-theme-primary), 0.65);
}

.map-callout--top {
  transform: translate(-50%, calc(-100% - 14px));
}

.map-callout--bottom {
  transform: translate(-50%, 14px);
}

.map-callout--left {
  transform: translate(calc(-100% - 14px), -50%);
}

.map-callout__dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: rgba(var(--v-theme-on-surface), 0.55);
}

.map-callout__dot--selected {
  background: rgb(var(--v-theme-primary));
}

.map-callout__dot--nearest {
  background: rgb(var(--v-theme-success));
}

.map-callout__name {
  font-weight: 600;
}

.map-callout__sep {
  opacity: 0.45;
}

.map-callout__price {
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}

.region-pill {
  padding: 9px 11px;
  border-radius: 11px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background: rgba(var(--v-theme-surface), 0.55);
  cursor: pointer;
  transition: border-color 0.18s ease, background-color 0.18s ease, transform 0.15s ease;
}

.region-pill:hover {
  border-color: rgba(var(--v-theme-primary), 0.45);
  background: rgba(var(--v-theme-primary), 0.06);
}

.region-pill--selected {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.12);
  box-shadow: 0 0 0 1px rgba(var(--v-theme-primary), 0.25);
}

.region-pill--unavailable {
  opacity: 0.72;
}

.region-pill__dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: rgba(var(--v-theme-on-surface), 0.38);
}

.region-pill__dot--nearest {
  background: rgb(var(--v-theme-success));
}

.region-pill__dot--active {
  background: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 3px rgba(var(--v-theme-primary), 0.25);
}

.region-pill__nearest-badge {
  font-size: 10px;
  line-height: 1;
  font-weight: 600;
  padding: 3px 6px;
  border-radius: 999px;
  color: rgb(var(--v-theme-success));
  background: rgba(var(--v-theme-success), 0.14);
}

.region-pill__soon-badge {
  font-size: 10px;
  line-height: 1;
  font-weight: 600;
  padding: 3px 6px;
  border-radius: 999px;
  color: rgb(var(--v-theme-warning));
  background: rgba(var(--v-theme-warning), 0.14);
}

@media (prefers-reduced-motion: reduce) {
  .beacon-pulse {
    animation: none;
    opacity: 0.35;
  }
  .map-spotlight,
  .map-callout,
  .region-pill,
  .beacon-ring,
  .beacon-core {
    transition: none;
  }
}
</style>
