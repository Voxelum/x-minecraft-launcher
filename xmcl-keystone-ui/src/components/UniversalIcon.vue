<template>
  <v-img v-if="isImage" v-bind="$attrs" :src="icon" :width="size" :height="size" contain />
  <v-icon v-else-if="icon" v-bind="$attrs" :size="size" :color="color">
    {{ icon }}
  </v-icon>
</template>

<script setup lang="ts">
import { computed } from 'vue'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(
  defineProps<{
    /**
     * Icon name, image URL, or image path.
     *
     * Automatically detects HTTP/HTTPS URLs and
     * SVG, PNG, and WEBP files.
     */
    icon?: string

    /** Icon or image dimensions. Defaults to 24. */
    size?: string | number

    /** Icon color. Only applies when rendering v-icon. */
    color?: string
  }>(),
  {
    size: 24,
  },
)

const isImage = computed(() => {
  const icon = props.icon ?? ''
  return /^https?:\/\//i.test(icon) || /\.(svg|png|webp)(?:$|[?#])/i.test(icon)
})
</script>
