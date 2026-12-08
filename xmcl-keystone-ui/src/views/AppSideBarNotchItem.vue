<template>
  <component
    :is="to ? 'router-link' : 'div'"
    v-shared-tooltip="tooltip"
    v-context-menu="contextMenu"
    :to="to"
    :id="id"
    class="sidebar-notch-item non-moveable"
    :class="[
      {
        'sidebar-notch-item--link': !!to || clickable,
        'sidebar-notch-item--active': active,
        'sidebar-notch-item--drag-over': dragOver,
      },
      `notch-item--ind-${indicatorStyle}`,
      `notch-item--hover-${hoverEffect}`,
    ]"
    @click="onClick"
    @dblclick="onDoubleClick"
  >
    <slot>
      <img
        v-if="image"
        class="sidebar-notch-item__image"
        :src="image"
        :width="28"
        :height="28"
      >
      <v-icon v-else class="sidebar-notch-item__icon" :size="iconSize">{{ icon }}</v-icon>
    </slot>
  </component>
</template>

<script lang="ts" setup>
import { ContextMenuItem } from '@/composables/contextMenu'
import { useInjectSidebarSettings } from '@/composables/sidebarSettings'
import { vContextMenu } from '@/directives/contextMenu'
import { VSharedTooltipParam, vSharedTooltip } from '@/directives/sharedTooltip'

defineProps<{
  icon?: string
  iconSize?: number
  image?: string
  tooltip?: () => VSharedTooltipParam
  to?: string
  id?: string
  clickable?: boolean
  active?: boolean
  dragOver?: boolean
  contextMenu?: () => ContextMenuItem[]
}>()

const emit = defineEmits<{
  (e: 'click', event: MouseEvent): void
  (e: 'dblclick', event: MouseEvent): void
}>()

const { indicatorStyle, hoverEffect } = useInjectSidebarSettings()

function onClick(event: MouseEvent) {
  emit('click', event)
}

function onDoubleClick(event: MouseEvent) {
  emit('dblclick', event)
}
</script>

<style scoped>
.sidebar-notch-item {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--notch-item-size, 40px);
  height: var(--notch-item-size, 40px);
  border-radius: var(--notch-item-radius, 12px);
  cursor: pointer;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, border-radius 0.2s ease, color 0.2s ease;
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
  text-decoration: none;
  color: inherit;
}

.sidebar-notch-item--drag-over {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}

.sidebar-notch-item::before {
  content: '';
  position: absolute;
  inset: 0;
  background: currentColor;
  opacity: 0;
  transition: opacity 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.sidebar-notch-item:hover::before {
  opacity: 0.1;
}

.sidebar-notch-item:active::before {
  opacity: 0.14;
}

.notch-item--hover-scale:hover {
  transform: scale(1.12);
}

.notch-item--hover-lift:hover {
  transform: translateY(-3px);
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.28);
}

.sidebar-notch-item__icon {
  position: relative;
  z-index: 1;
  transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.sidebar-notch-item__image {
  position: relative;
  z-index: 1;
  border-radius: 8px;
  transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.dark .sidebar-notch-item .theme--dark.v-icon {
  color: var(--icon-color);
}

.dark .sidebar-notch-item:hover .theme--dark.v-icon {
  color: var(--icon-color-hovered);
}

.sidebar-notch-item.router-link-active,
.sidebar-notch-item.router-link-active .v-icon,
.sidebar-notch-item--active,
.sidebar-notch-item--active .v-icon {
  color: var(--color-primary);
}

.sidebar-notch-item.router-link-active::before,
.sidebar-notch-item--active::before {
  opacity: 0.20;
  background: var(--color-primary);
}

.notch-item--ind-glow.router-link-active,
.notch-item--ind-glow.sidebar-notch-item--active {
  box-shadow: 0 0 16px rgba(var(--v-theme-primary), 0.6);
}

.notch-item--ind-bar.router-link-active,
.notch-item--ind-bar.sidebar-notch-item--active {
  box-shadow: inset 0 -3px 0 rgb(var(--v-theme-primary));
}

.notch-item--ind-pill.router-link-active::after,
.notch-item--ind-pill.sidebar-notch-item--active::after {
  content: '';
  position: absolute;
  left: 2px;
  top: 50%;
  width: 3px;
  height: 18px;
  border-radius: 3px;
  background: rgb(var(--v-theme-primary));
  transform: translateY(-50%);
}

.notch-item--ind-none.router-link-active::before,
.notch-item--ind-none.sidebar-notch-item--active::before {
  opacity: 0.08;
}
</style>
