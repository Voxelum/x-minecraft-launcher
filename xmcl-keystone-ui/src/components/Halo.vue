<template>
  <div
    ref="halo"
    style="filter: blur(10px);"
  />
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { injection } from '@/util/inject'
import { kTheme } from '@/composables/theme'
import initHalo from './halo'

const halo = ref<HTMLElement>()
const { isDark } = injection(kTheme)
let effect: ReturnType<typeof initHalo>

onMounted(() => {
  if (halo.value) effect = initHalo(halo.value, isDark.value ? 0 : 1)
})
watch(isDark, (dark) => {
  effect?.setOptions({ lightTheme: dark ? 0 : 1 })
})
onBeforeUnmount(() => {
  effect?.destroy()
  effect = undefined
})
</script>
