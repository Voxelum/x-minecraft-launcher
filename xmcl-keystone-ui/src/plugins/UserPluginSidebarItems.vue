<template>
  <template v-if="variant === 'notch'">
    <AppSideBarNotchItem
      v-for="item in items"
      :key="item.id"
      :icon="item.icon || 'extension'"
      :tooltip="() => ({ text: item.title, direction: tooltipDirection })"
      :to="item.to"
      :clickable="Boolean(item.onClick)"
      :active="isActive(item)"
      @click="item.onClick?.()"
    />
  </template>
  <template v-else-if="horizontal">
    <v-btn
      v-for="item in items"
      :key="item.id"
      icon
      :to="item.to"
      :active="isActive(item)"
      :aria-label="item.title"
      class="non-moveable mr-1"
      v-shared-tooltip.bottom="item.title"
      @click="item.onClick?.()"
    >
      <v-icon :size="22">{{ item.icon || 'extension' }}</v-icon>
    </v-btn>
  </template>
  <template v-else>
    <AppSideBarItem
      v-for="item in items"
      :key="item.id"
      :to="item.to"
      :clickable="Boolean(item.onClick)"
      :active="isActive(item)"
      v-shared-tooltip="() => ({ text: item.title, direction: tooltipDirection })"
      :aria-label="item.title"
      @click="item.onClick?.()"
    >
      <v-icon class="sidebar-item__icon">{{ item.icon || 'extension' }}</v-icon>
    </AppSideBarItem>
  </template>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import AppSideBarItem from '@/views/AppSideBarItem.vue'
import AppSideBarNotchItem from '@/views/AppSideBarNotchItem.vue'
import { listSidebarItems, type UserPluginSidebarEntry } from './registry'

withDefaults(defineProps<{
  variant: 'classic' | 'notch'
  horizontal?: boolean
  tooltipDirection?: 'left' | 'right' | 'top' | 'bottom'
}>(), {
  horizontal: false,
  tooltipDirection: 'right',
})

const route = useRoute()
const items = computed(() => listSidebarItems())

function isActive(item: UserPluginSidebarEntry) {
  if (!item.to) return false
  const path = route.path
  return path === item.to || (item.to !== '/' && path.startsWith(item.to + '/'))
}
</script>
