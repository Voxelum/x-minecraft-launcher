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

    <!-- Interactive SVG World Map -->
    <div class="region-map-canvas relative px-3 pb-2">
      <svg
        viewBox="0 0 1000 480"
        class="region-map-svg w-full h-auto block select-none"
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
            r="230"
          >
            <stop offset="0%" stop-color="rgb(var(--v-theme-primary))" stop-opacity="0.24" />
            <stop offset="50%" stop-color="rgb(var(--v-theme-primary))" stop-opacity="0.08" />
            <stop offset="100%" stop-color="rgb(var(--v-theme-primary))" stop-opacity="0" />
          </radialGradient>

          <!-- Subtle dot pattern for ocean/land texture -->
          <pattern
            id="dedicated-region-dot-grid"
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1.5" cy="1.5" r="0.7" fill="currentColor" opacity="0.08" />
          </pattern>

          <!-- Soft glow filter for active beacon -->
          <filter id="dedicated-beacon-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <!-- Subtle dotted canvas background -->
        <rect x="0" y="0" width="1000" height="480" fill="url(#dedicated-region-dot-grid)" />

        <!-- Latitude / Longitude Graticule -->
        <g class="map-graticule" stroke="currentColor" stroke-width="0.6" opacity="0.1" fill="none">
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
          r="230"
          fill="url(#dedicated-region-spotlight)"
          class="map-spotlight"
        />

        <!-- Clean Equirectangular World Continent Silhouettes (lon -180..180 -> 0..1000, lat 80..-60 -> 0..480) -->
        <g class="map-continents">
          <!-- North America -->
          <path
            d="M 48 68 L 76 58 L 116 54 L 154 64 L 182 54 L 222 50 L 256 64 L 284 82 L 306 96 L 318 118 L 302 134 L 292 146 L 278 164 L 268 182 L 248 186 L 238 198 L 224 206 L 234 220 L 254 234 L 264 246 L 248 244 L 230 230 L 210 218 L 194 200 L 180 184 L 166 164 L 150 144 L 138 122 L 122 104 L 96 96 L 72 90 L 52 82 Z"
          />
          <!-- Greenland -->
          <path
            d="M 332 32 L 372 22 L 408 30 L 420 50 L 402 74 L 374 88 L 352 80 L 336 58 Z"
          />
          <!-- Caribbean (Cuba / Hispaniola) -->
          <path d="M 262 204 L 286 202 L 294 210 L 272 212 Z" />
          <!-- South America -->
          <path
            d="M 278 240 L 302 238 L 328 250 L 358 268 L 386 286 L 398 306 L 392 332 L 376 356 L 358 380 L 340 404 L 324 428 L 312 446 L 302 444 L 298 418 L 294 388 L 290 356 L 278 326 L 266 298 L 264 270 Z"
          />
          <!-- Europe (Mainland + Scandinavia + Iberia + Italy + Balkans) -->
          <path
            d="M 468 134 L 486 124 L 502 114 L 516 96 L 524 72 L 542 54 L 564 48 L 578 58 L 568 78 L 556 96 L 574 92 L 594 84 L 614 96 L 616 118 L 600 136 L 582 146 L 566 154 L 552 162 L 542 152 L 530 158 L 518 144 L 500 148 L 482 154 L 468 148 Z"
          />
          <!-- UK & Ireland -->
          <path d="M 476 102 L 488 94 L 494 106 L 488 120 L 476 118 Z" />
          <path d="M 466 108 L 474 106 L 474 116 L 466 116 Z" />
          <!-- Iceland -->
          <path d="M 434 58 L 452 54 L 456 64 L 438 66 Z" />
          <!-- Africa -->
          <path
            d="M 466 170 L 498 164 L 534 168 L 568 176 L 594 184 L 608 206 L 622 230 L 636 244 L 626 266 L 610 294 L 596 322 L 582 350 L 562 378 L 544 388 L 528 378 L 518 352 L 512 322 L 504 294 L 494 268 L 472 258 L 454 242 L 450 216 L 454 190 Z"
          />
          <!-- Madagascar -->
          <path d="M 618 326 L 628 320 L 632 342 L 622 354 L 614 344 Z" />
          <!-- Asia (Russia, Middle East, India, China, SE Asia) -->
          <path
            d="M 594 84 L 634 62 L 688 52 L 752 50 L 818 54 L 882 62 L 934 74 L 948 90 L 924 106 L 896 116 L 884 134 L 866 144 L 854 162 L 844 182 L 830 202 L 812 216 L 796 232 L 788 252 L 782 268 L 772 254 L 764 236 L 752 224 L 736 226 L 720 246 L 708 260 L 696 242 L 686 218 L 668 206 L 650 214 L 632 224 L 614 214 L 602 194 L 594 176 L 582 160 L 598 144 L 614 126 L 612 104 Z"
          />
          <!-- Sri Lanka -->
          <path d="M 718 264 L 724 262 L 725 271 L 719 272 Z" />
          <!-- Taiwan -->
          <path d="M 835 190 L 841 186 L 842 197 L 836 199 Z" />
          <!-- Japan -->
          <path d="M 874 136 L 888 126 L 896 138 L 886 154 L 874 164 L 866 156 L 872 146 Z" />
          <!-- Philippines -->
          <path d="M 832 222 L 842 220 L 846 238 L 836 246 L 828 236 Z" />
          <!-- Sumatra / Java / Borneo / Sulawesi (Indonesia & Malaysia) -->
          <path d="M 768 268 L 786 280 L 798 294 L 788 298 L 772 284 Z" />
          <path d="M 796 296 L 824 300 L 834 306 L 802 304 Z" />
          <path d="M 804 264 L 824 260 L 830 278 L 814 284 L 802 276 Z" />
          <path d="M 832 274 L 844 272 L 846 286 L 834 288 Z" />
          <!-- New Guinea -->
          <path d="M 868 282 L 896 286 L 912 298 L 894 302 L 870 294 Z" />
          <!-- Australia -->
          <path
            d="M 822 336 L 852 322 L 884 324 L 912 338 L 926 362 L 920 390 L 900 408 L 874 406 L 850 396 L 824 392 L 812 372 L 814 352 Z"
          />
          <!-- Tasmania -->
          <path d="M 902 418 L 912 418 L 910 426 L 902 425 Z" />
          <!-- New Zealand -->
          <path d="M 956 404 L 968 396 L 974 408 L 962 422 L 950 434 L 942 428 L 952 414 Z" />
        </g>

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

        <!-- Interactive Region Beacons -->
        <g
          v-for="node in regionNodes"
          :key="node.region.regionCode"
          :data-testid="`dedicated-region-pin-${node.region.regionCode}`"
          class="map-beacon"
          :class="{
            'map-beacon--selected': node.selected,
            'map-beacon--nearest': node.nearest,
            'map-beacon--unavailable': !node.region.available,
          }"
          role="button"
          tabindex="0"
          :aria-label="`${node.region.regionName} (${formatMoney(node.region.currency, node.region.minHourlyMinor)}/hr)`"
          :aria-pressed="node.selected"
          @click="emit('select', node.region.regionCode)"
          @keydown.enter.prevent="emit('select', node.region.regionCode)"
          @keydown.space.prevent="emit('select', node.region.regionCode)"
        >
          <!-- Generous invisible hit area -->
          <circle :cx="node.coord.x" :cy="node.coord.y" r="22" fill="transparent" />

          <!-- Dual animated radar pulse rings for selected node -->
          <template v-if="node.selected">
            <circle
              :cx="node.coord.x"
              :cy="node.coord.y"
              r="10"
              class="beacon-pulse beacon-pulse--outer"
            />
            <circle
              :cx="node.coord.x"
              :cy="node.coord.y"
              r="10"
              class="beacon-pulse beacon-pulse--inner"
            />
          </template>

          <!-- Nearest subtle halo when not selected -->
          <circle
            v-else-if="node.nearest"
            :cx="node.coord.x"
            :cy="node.coord.y"
            r="11"
            class="beacon-nearest-halo"
          />

          <!-- Hover / Selection Ring -->
          <circle
            :cx="node.coord.x"
            :cy="node.coord.y"
            :r="node.selected ? 9 : 6.5"
            class="beacon-ring"
          />

          <!-- Core Dot -->
          <circle
            :cx="node.coord.x"
            :cy="node.coord.y"
            :r="node.selected ? 4.8 : 3.6"
            class="beacon-core"
            :filter="node.selected ? 'url(#dedicated-beacon-glow)' : undefined"
          />

          <!-- Floating Label Pill -->
          <g
            :transform="`translate(${node.labelPos.x}, ${node.labelPos.y})`"
            class="beacon-label"
            :class="{ 'beacon-label--selected': node.selected }"
          >
            <rect
              :x="node.labelBox.x"
              :y="node.labelBox.y"
              :width="node.labelBox.width"
              :height="node.labelBox.height"
              rx="8"
              class="beacon-label__bg"
            />
            <text
              :x="node.labelBox.textX"
              :y="node.selected ? -2 : 4"
              text-anchor="middle"
              class="beacon-label__title"
            >
              {{ node.region.regionName }}
            </text>
            <text
              v-if="node.selected"
              :x="node.labelBox.textX"
              y="11"
              text-anchor="middle"
              class="beacon-label__price"
            >
              {{ t('dedicatedServer.fromHourly', { hourly: formatMoney(node.region.currency, node.region.minHourlyMinor) }) }}
            </text>
          </g>
        </g>
      </svg>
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

const props = defineProps<{
  regions: DedicatedOfferRegionGroup[]
  selectedRegionCode?: string
  nearestRegionCode?: string
}>()

const emit = defineEmits<{
  (e: 'select', regionCode: string): void
}>()

const { t, locale } = useI18n()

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

    // Compute non-overlapping label offset based on anchor
    // Taipei II (top-right) and Singapore (bottom-left) stay well separated.
    const labelWidth = Math.max(selected ? 116 : 82, region.regionName.length * 6.8 + 26)
    const labelHeight = selected ? 34 : 20

    let dx = 0
    let dy = selected ? -30 : -22
    switch (coord.labelAnchor) {
      case 'top-right':
        dx = labelWidth * 0.42 + 12
        dy = selected ? -26 : -18
        break
      case 'top-left':
        dx = -(labelWidth * 0.42 + 12)
        dy = selected ? -26 : -18
        break
      case 'bottom-left':
        dx = -(labelWidth * 0.42 + 12)
        dy = selected ? 28 : 20
        break
      case 'bottom-right':
        dx = labelWidth * 0.42 + 12
        dy = selected ? 28 : 20
        break
      case 'bottom':
        dx = 0
        dy = selected ? 30 : 22
        break
      default:
        dx = 0
        dy = selected ? -30 : -22
        break
    }

    // Clamp label within SVG bounds [8, 992] × [8, 472]
    const rawX = coord.x + dx
    const rawY = coord.y + dy
    const clampedX = Math.max(labelWidth / 2 + 8, Math.min(1000 - labelWidth / 2 - 8, rawX))
    const clampedY = Math.max(labelHeight / 2 + 8, Math.min(480 - labelHeight / 2 - 8, rawY))

    return {
      region,
      coord,
      selected,
      nearest,
      labelPos: { x: clampedX, y: clampedY },
      labelBox: {
        x: -labelWidth / 2,
        y: -labelHeight / 2,
        width: labelWidth,
        height: labelHeight,
        textX: 0,
      },
    }
  }),
)

const meshArcs = computed(() => {
  const nodes = regionNodes.value
  if (nodes.length < 2) return []

  // Connect adjacent global edge hubs in a clean backbone ring/tree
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

.region-map-svg {
  max-height: 290px;
}

.map-continents {
  fill: rgba(var(--v-theme-on-surface), 0.11);
  stroke: rgba(var(--v-theme-on-surface), 0.2);
  stroke-width: 0.9;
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
  stroke: rgba(var(--v-theme-primary), 0.42);
  stroke-width: 1.35;
  stroke-dasharray: 4 4;
}

.map-beacon {
  cursor: pointer;
  outline: none;
}

.beacon-ring {
  fill: rgba(var(--v-theme-surface), 0.85);
  stroke: rgba(var(--v-theme-on-surface), 0.45);
  stroke-width: 1.6;
  transition: r 0.2s ease, stroke 0.2s ease, fill 0.2s ease;
}

.beacon-core {
  fill: rgba(var(--v-theme-on-surface), 0.75);
  transition: r 0.2s ease, fill 0.2s ease;
}

.map-beacon:hover .beacon-ring,
.map-beacon:focus-visible .beacon-ring {
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 2;
}

.map-beacon:hover .beacon-core,
.map-beacon:focus-visible .beacon-core {
  fill: rgb(var(--v-theme-primary));
}

.map-beacon--selected .beacon-ring {
  fill: rgba(var(--v-theme-primary), 0.2);
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 2;
}

.map-beacon--selected .beacon-core {
  fill: rgb(var(--v-theme-primary));
}

.beacon-nearest-halo {
  fill: rgba(var(--v-theme-success), 0.16);
  stroke: rgba(var(--v-theme-success), 0.48);
  stroke-width: 1;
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

.beacon-label {
  pointer-events: none;
  opacity: 0.78;
  transition: opacity 0.2s ease;
}

.map-beacon:hover .beacon-label,
.map-beacon:focus-visible .beacon-label,
.beacon-label--selected {
  opacity: 1;
}

.beacon-label__bg {
  fill: rgba(var(--v-theme-surface), 0.88);
  stroke: rgba(var(--v-theme-on-surface), 0.18);
  stroke-width: 1;
}

.beacon-label--selected .beacon-label__bg {
  fill: rgba(var(--v-theme-surface), 0.96);
  stroke: rgba(var(--v-theme-primary), 0.65);
  stroke-width: 1.3;
}

.beacon-label__title {
  fill: rgb(var(--v-theme-on-surface));
  font-size: 10.5px;
  font-weight: 600;
}

.beacon-label__price {
  fill: rgb(var(--v-theme-primary));
  font-size: 9.5px;
  font-weight: 600;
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
  .region-pill,
  .beacon-ring,
  .beacon-core {
    transition: none;
  }
}
</style>
