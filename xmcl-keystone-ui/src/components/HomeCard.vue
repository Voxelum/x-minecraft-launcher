<template>
  <v-card
    class="flex h-full flex-col home-card"
    :class="{ highlighted: highlighted }"
    :style="{
      'backdrop-filter': `blur(${blurCard}px)`,
    }"
    :color="highlighted ? 'yellow darken-2' : cardColor"
    @dragover="emit('dragover', $event)"
    @drop="onDrop"
    @dragenter="dragover += 1"
    @dragleave="dragover -= 1"
    @mouseenter="mouse += 1"
    @mouseleave="mouse -= 1"
  >
    <v-progress-linear
      v-if="refreshing"
      class="absolute left-0 bottom-0 z-20 m-0 p-0"
      indeterminate
    />

    <v-card-item v-if="title">
      <v-card-title>
        <v-icon size="small" start>
          {{ icon }}
        </v-icon>

        {{ title }}
      </v-card-title>
    </v-card-item>

    <v-card-text
      class="flex-grow relative pb-0"
      :class="{ 'home-card-text--icons': !slots.default && !globalDragover && icons.length > 0 }"
    >
      <template v-if="refreshing && icons.length === 0">
        <v-skeleton-loader type="paragraph" class="!bg-transparent" />
      </template>

      <template v-else-if="slots.default">
        <slot />
      </template>

      <template v-else>
        <span v-if="!error" class="text-content">
          {{ text }}
        </span>

        <span v-else class="color-red">
          <v-icon color="red" size="small"> warning </v-icon>
          {{ error.message || error }}
        </span>

        <div
          v-if="!globalDragover && icons.length > 0"
          class="home-card-icons mt-4"
          style="--home-card-icon-min-size: 27px"
        >
          <v-avatar
            v-for="a of icons"
            :key="a.name"
            class="home-card-icon"
            v-shared-tooltip="a.name"
            :color="a.color ? a.color : !a.icon ? getColor(a.name) : undefined"
          >
            <img
              v-if="a.icon"
              :src="a.icon"
              width="30"
              v-fallback-img="BuiltinImages.unknownServer"
              loading="lazy"
              decoding="async"
              draggable="false"
            />

            <span v-else> {{ a.name[0]?.toUpperCase() }} </span>
          </v-avatar>
        </div>
      </template>
    </v-card-text>

    <v-card-actions class="justify-between" v-if="button || additionButton">
      <v-btn
        v-if="button"
        ref="btnElem"
        :data-testid="button.testid"
        @click="emit('navigate')"
        variant="text"
      >
        <v-icon v-if="button.icon" start>
          {{ button.icon }}
        </v-icon>

        <span>
          {{ button.text }}
        </span>
      </v-btn>

      <v-spacer v-else />

      <v-btn
        v-if="additionButton"
        color="primary"
        :data-testid="additionButton.testid"
        @click="emit('navigate-addition')"
        variant="text"
      >
        <v-icon class="material-icons-outlined" start>
          {{ additionButton.icon || 'add' }}
        </v-icon>
        <span>
          {{ additionButton.text }}
        </span>
      </v-btn>
    </v-card-actions>
  </v-card>
</template>

<script lang="ts" setup>
import { kDropHandler } from '@/composables/dropHandler'
import { kTheme } from '@/composables/theme'
import { BuiltinImages } from '@/constant'
import { vFallbackImg } from '@/directives/fallbackImage'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { getColor } from '@/util/color'
import { injection } from '@/util/inject'

defineProps<{
  icon?: string
  title?: string
  subtitle?: string
  text: string
  button?: { text: string; icon?: string; testid?: string }
  additionButton?: { text: string; icon?: string; testid?: string }
  refreshing: boolean
  error?: any
  icons: Array<{ name: string; icon?: string; color?: string }>
}>()

const emit = defineEmits([
  'navigate',
  'drop',
  'dragover',
  'dragenter',
  'dragleave',
  'navigate-addition',
])

const { cardColor, blurCard } = injection(kTheme)

const slots = useSlots()

function onDrop(event: DragEvent) {
  emit('drop', event)
  dragover.value = 0
}

const dragover = ref(0)
const { dragover: globalDragover } = injection(kDropHandler)
const mouse = ref(0)
const highlighted = computed(() => globalDragover.value && dragover.value > 0)
</script>

<style scoped>
.highlighted {
  transform: scale(1.05);
}

.text-content {
  display: -webkit-box;
  line-clamp: 2;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
}

.home-card-text--icons {
  display: flex;
  min-height: 0;
  flex-direction: column;
}

.home-card-text--icons > .text-content,
.home-card-text--icons > .color-red {
  flex-shrink: 0;
}

.home-card-icons {
  --home-card-icon-gap: 4px;
  --home-card-scrollbar-width: 8px;

  display: grid;
  min-height: 0;
  flex: 1 1 auto;
  padding-right: calc(var(--home-card-icon-gap) + 4px);
  padding-bottom: var(--home-card-icon-gap);
  grid-template-columns: repeat(auto-fill, minmax(var(--home-card-icon-min-size), 1fr));
  grid-auto-rows: max-content;
  align-content: flex-start;
  gap: var(--home-card-icon-gap);
  overflow-y: auto;
}

.home-card-icon {
  width: 100%;
  min-width: 0;
  height: auto;
  aspect-ratio: 1;
  transition: none;
}

.home-card-icon > img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.home-card-icons::-webkit-scrollbar {
  width: var(--home-card-scrollbar-width);
}

.home-card {
  /* blur behand */
  container-type: size;
  width: 100%;
  border-radius: 10px;
}

.home-card-actions {
  flex-wrap: wrap;
  row-gap: 4px;
}

.home-card-actions :deep(.v-btn) {
  height: auto;
  min-height: 36px;
}

.home-card-actions :deep(.v-btn__content) {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

@container (max-width: 230px) {
  .home-card-actions :deep(.v-btn .v-icon) {
    display: none;
  }
}

.btn {
  display: none;
}

@container (min-width: 300px) {
  .btn {
    display: block;
  }
}
</style>
