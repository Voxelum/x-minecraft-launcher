<template>
  <v-tooltip
    v-model="isShown"
    :color="cached.color || undefined"
    :transition="{
      name: 'scroll-y-reverse-transition',
      duration: {
        leave: 0,
        enter: 200,
      }
    }"
    :target="[cached.x, cached.y]"
    class="shared-tooltip z-1000"
    :location="location"
  >
    <!-- Minecraft format codes (§c, ...) only render as colors through the
         text component; plain interpolation would show the raw codes. -->
    <TextComponent v-if="cached.text.includes('§')" :source="cached.text" />
    <template v-else>{{ cached.text }}</template>
    <div
      v-if="cached.items"
      class="flex gap-1 items-center"
    >
      <template
        v-for="r of cached.items"
        :key="r.icon + 'icon'"
      >
        <v-avatar
          size="28"
        >
          <!-- VImg fades in on load by default (`fade-transition`, 0.3s),
               and the icons are often first fetched exactly when the
               tooltip opens — the loader badges then visibly fade in after
               the tooltip is already painted while the (almost always
               cached) Minecraft icon appears with it. Disable the
               transition so every runtime icon shows instantly once its
               image is loaded. -->
          <v-img :src="r.icon" :transition="false" />
        </v-avatar>
        {{ r.text }}
      </template>
    </div>
    <template v-if="cached.list">
      <ul class="pl-2">
        <li
          v-for="i in cached.list"
          :key="i"
        >
          {{ i }}
        </li>
      </ul>
    </template>
  </v-tooltip>
</template>

<script lang="ts" setup>
import { useSharedTooltipData } from '@/composables/sharedTooltip'
import TextComponent from './TextComponent'
import { Anchor } from 'vuetify'

const { isShown, stack } = useSharedTooltipData()
const cur = computed(() => stack.value[stack.value.length - 1])

watch(cur, (v) => {
  if (v) {
    const newValue = {
      x: v.x,
      y: v.y,
      top: v.direction === 'top',
      left: v.direction === 'left',
      right: v.direction === 'right',
      bottom: v.direction === 'bottom',
      color: v.color,
      text: v.text,
      items: v.items,
      list: v.list,
    }
    cached.value = newValue
  }
})

const location = computed(() => {
  const result = [] as string[]
  if (cached.value.top) result.push('top')
  else if (cached.value.bottom) result.push('bottom')
  if (cached.value.left) result.push('left')
  else if (cached.value.right) result.push('right')
  return result.join(' ') as Anchor
})

const cached = shallowRef({
  x: 0,
  y: 0,
  top: true,
  left: false,
  right: false,
  bottom: false,
  color: '',
  text: '',
  items: [] as ({ icon: string; text: string }[]) | undefined,
  list: [] as string[] | undefined,
})

</script>

<style>
/* The tooltip is teleported to <body>, so the style cannot be scoped. */
.shared-tooltip > .v-overlay__content {
  background-color: rgba(0, 0, 0, 0.9) !important;
  color: #fff !important;
  border-radius: var(--surface-tooltip-radius) !important;
}
</style>
