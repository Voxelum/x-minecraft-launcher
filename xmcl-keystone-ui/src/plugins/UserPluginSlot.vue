<template>
  <component :is="entry.component" v-for="entry in entries" :key="entry.id" />
</template>

<script lang="ts" setup>
import { computed, onErrorCaptured } from 'vue'
import { listSlotEntries } from './registry'

const props = defineProps<{ name: string }>()

const entries = computed(() => listSlotEntries(props.name))

onErrorCaptured((error) => {
  console.error(`[user-plugin] Slot "${props.name}" failed to render`, error)
  return false
})
</script>
