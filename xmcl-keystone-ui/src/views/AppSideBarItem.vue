<template>
  <component
    :is="to ? 'router-link' : clickable ? 'button' : 'div'"
    :id="id"
    :to="to"
    :type="clickable && !to ? 'button' : undefined"
    class="sidebar-item non-moveable"
    :class="[
      {
        'sidebar-item--active': active,
        'sidebar-item--clickable': clickable || !!to,
        'sidebar-item--colored': !!color,
        'sidebar-item--right': position === 'right',
        'sidebar-item--drag-over': dragOver,
      },
      `sidebar-item--ind-${indicatorStyle}`,
      `sidebar-item--hover-${hoverEffect}`,
    ]"
    :style="color ? { '--sidebar-item-color': color } : undefined"
    @click="onClick"
  >
    <span class="sidebar-item__indicator" />
    <span class="sidebar-item__content">
      <slot>
        <v-icon v-if="icon" class="sidebar-item__icon" :size="iconSize ?? 24">
          {{ icon }}
        </v-icon>
      </slot>
    </span>
  </component>
</template>

<script lang="ts" setup>
import { useInjectSidebarSettings } from '@/composables/sidebarSettings'

defineProps<{
  id?: string
  to?: string
  icon?: string
  iconSize?: number
  active?: boolean
  clickable?: boolean
  color?: string
  dragOver?: boolean
}>()

const emit = defineEmits<{
  (e: 'click', event: MouseEvent): void
}>()

const { position, indicatorStyle, hoverEffect } = useInjectSidebarSettings()

function onClick(event: MouseEvent) {
  emit('click', event)
}
</script>

<style scoped>
.sidebar-item {
  position: relative;
  display: block;
  width: var(--sidebar-item-size, 48px);
  height: var(--sidebar-item-size, 48px);
  padding: 0;
  border: 0;
  background: transparent;
  margin: var(--sidebar-item-gap, 4px) auto;
  flex-shrink: 0;
  text-decoration: none;
  color: inherit;
  --sidebar-item-color: var(--color-primary);
}

.sidebar-item--drag-over::after {
  content: '';
  position: absolute;
  left: 4px;
  right: 4px;
  top: -4px;
  height: 3px;
  border-radius: 2px;
  background: rgb(var(--v-theme-primary));
  pointer-events: none;
}

.sidebar-item__content {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--sidebar-item-size, 48px);
  height: var(--sidebar-item-size, 48px);
  border-radius: var(--sidebar-item-radius, 50%);
  background-color: transparent;
  transition:
    transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    border-radius 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    background-color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    color 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  overflow: hidden;
  cursor: default;
}

.sidebar-item--clickable .sidebar-item__content {
  cursor: pointer;
}

.sidebar-item--clickable:hover .sidebar-item__content {
  border-radius: var(--sidebar-item-active-radius, 16px);
  background-color: rgba(var(--v-theme-on-surface), 0.12);
}

.sidebar-item--hover-scale.sidebar-item--clickable:hover .sidebar-item__content {
  transform: scale(1.1);
}

.sidebar-item--hover-lift.sidebar-item--clickable:hover .sidebar-item__content {
  transform: translateY(-3px);
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.28);
}

.sidebar-item--clickable.sidebar-item--colored:hover .sidebar-item__content {
  background-color: var(--sidebar-item-color);
  color: white;
}

.sidebar-item--active .sidebar-item__content,
.sidebar-item.router-link-active .sidebar-item__content {
  border-radius: var(--sidebar-item-active-radius, 16px);
  background-color: var(--sidebar-item-color);
  color: white;
}

.sidebar-item--ind-glow.sidebar-item--active .sidebar-item__content,
.sidebar-item--ind-glow.router-link-active .sidebar-item__content {
  box-shadow: 0 0 18px rgba(var(--v-theme-primary), 0.65);
}

.sidebar-item__icon {
  position: relative;
  z-index: 1;
  transition: color 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.sidebar-item__indicator {
  position: absolute;
  left: -14px;
  top: 50%;

  width: 0;
  height: 0;

  border-radius: 0 4px 4px 0;
  background-color: rgb(var(--v-theme-on-surface));

  transform: translateY(-50%);
  transition:
    width 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    height 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.2s cubic-bezier(0.4, 0, 0.2, 1);

  opacity: 0.85;
  pointer-events: none;
}

.sidebar-item--right .sidebar-item__indicator {
  left: auto;
  right: -14px;
  border-radius: 4px 0 0 4px;
}

.sidebar-item--ind-none .sidebar-item__indicator,
.sidebar-item--ind-glow .sidebar-item__indicator {
  display: none;
}

.sidebar-item--ind-bar .sidebar-item__indicator {
  width: 3px;
  border-radius: 0;
  background-color: var(--sidebar-item-color);
}

.sidebar-item--clickable:hover .sidebar-item__indicator {
  width: 5px;
  height: 20px;
}

.sidebar-item--active .sidebar-item__indicator,
.sidebar-item.router-link-active .sidebar-item__indicator {
  width: 5px;
  height: 36px;
}

.sidebar-item--ind-bar.sidebar-item--active .sidebar-item__indicator,
.sidebar-item--ind-bar.router-link-active .sidebar-item__indicator {
  height: 100%;
}
</style>
