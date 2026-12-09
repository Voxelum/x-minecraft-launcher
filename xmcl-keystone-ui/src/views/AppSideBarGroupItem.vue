<template>
  <div
    class="relative sidebar-group-wrapper"
    :class="{
      'sidebar-group-wrapper--expanded': expanded,
      'sidebar-group-wrapper--dragging': dragging,
    }"
    :style="{
      '--sidebar-group-color': getBaseColor(color),
      '--sidebar-group-bg': color,
    }"
  >
    <AppSideBarGroupItemIndicator :state="overState" />

    <div
      v-context-menu="getItems"
      v-shared-tooltip="
        () => ({
          ...(group.name
            ? { text: group.name }
            : {
                list: instances.map(
                  (instance) => instance.name || `Minecraft ${instance.runtime.minecraft}`,
                ),
              }),
          direction: tooltipDirection,
        })
      "
      class="sidebar-group non-moveable"
      :data-gradient="isGradient(color)"
      role="button"
      tabindex="0"
      :aria-label="group.name || 'Instance group'"
      :aria-expanded="expanded"
      draggable="true"
      @click="onClick"
      @keydown.enter.prevent="onClick"
      @keydown.space.prevent="onClick"
      @dragover.prevent
      @dragstart="onDragStart"
      @dragend="onDragEnd"
      @dragover="onDragOver"
      @dragenter="onDragEnter"
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
    >
      <span class="sidebar-group__indicator" />
      <span class="sidebar-group__content">
        <Transition name="scroll-y-reverse-transition" mode="out-in">
          <div v-if="!dragging && !expanded" class="instance-icon-container">
            <template v-if="group.icon">
              <v-img
                v-if="isImageUrl(group.icon)"
                :src="group.icon"
                class="instance-custom-img"
                draggable="false"
              />
              <v-icon
                v-else
                :size="30"
                :color="color ? 'white' : 'primary'"
                class="group-folder-icon"
              >
                {{ group.icon }}
              </v-icon>
            </template>
            <div v-else class="instance-grid">
              <v-img
                v-for="i in instances.slice(0, 4)"
                :key="i.path"
                class="instance-grid-item"
                :src="getInstanceIcon(i, i.server ? undefined : undefined)"
                draggable="false"
              />
            </div>
          </div>
          <div v-else-if="!dragging" class="instance-icon-container">
            <v-img
              v-if="group.icon && isImageUrl(group.icon)"
              :src="group.icon"
              class="instance-custom-img"
              draggable="false"
            />
            <v-icon
              v-else
              :size="32"
              :color="color ? 'white' : 'primary'"
              class="group-folder-icon"
            >
              {{ group.icon || 'folder_open' }}
            </v-icon>
          </div>
        </Transition>
      </span>
    </div>
    <Transition name="sidebar-folder">
      <div v-if="expanded" class="sidebar-group__items">
        <div class="sidebar-group__items-content">
          <AppSideBarInstanceItem
            v-for="(instance, index) in group.instances"
            :key="instance + index"
            :path="instance"
            inside
            @arrange="emit('arrange', { ...$event, toPath: instance })"
          />
        </div>
      </div>
    </Transition>
  </div>
</template>

<script lang="ts" setup>
import { isDraggingInstance, useGroupDragDropState } from '@/composables/instanceGroup'
import { kInstances } from '@/composables/instances'
import {
  useClassicSidebarTooltipDirection,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { getInstanceIcon } from '@/util/favicon'
import AppSideBarInstanceItem from './AppSideBarInstanceItem.vue'
import { injection } from '@/util/inject'
import AppSideBarGroupItemIndicator from './AppSideBarGroupItemIndicator.vue'
import { notNullish, useLocalStorage } from '@vueuse/core'
import { vContextMenu } from '@/directives/contextMenu'
import { ContextMenuItem } from '@/composables/contextMenu'
import { useDialog } from '@/composables/dialog'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { InstanceGroupData } from '@xmcl/runtime-api'

const props = defineProps<{ group: InstanceGroupData; color: string }>()
const emit = defineEmits(['arrange', 'drop-save', 'group', 'setting'])

const { position } = useInjectSidebarSettings()
const tooltipDirection = useClassicSidebarTooltipDirection(position)
const { instances: allInstances } = injection(kInstances)

const instances = computed(() => {
  const result = props.group.instances
    .map((path) => allInstances.value.find((i) => i.path === path))
    .filter(notNullish)
  return result
})
const expandedGroups = useLocalStorage<Record<string, boolean>>('sidebar:expandedGroups', {}, { writeDefaults: false })
const expanded = computed(() => expandedGroups.value[props.group.id] === true)

const onClick = () => {
  const groups = { ...expandedGroups.value }
  if (expanded.value) {
    delete groups[props.group.id]
  } else {
    groups[props.group.id] = true
  }
  expandedGroups.value = groups
}

const onDragStart = (e: DragEvent) => {
  e.dataTransfer!.setData('instance', props.group.id)
  e.dataTransfer!.setData('group', JSON.stringify(props.group))
  e.dataTransfer!.effectAllowed = 'move'
  e.dataTransfer!.dropEffect = 'move'

  // Create a custom drag preview
  const preview = document.createElement('div')
  preview.style.cssText = `
    position: fixed;
    top: -1000px;
    left: -1000px;
    width: 48px;
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 16px;
    overflow: hidden;
    background: color-mix(in srgb, ${getBaseColor(props.color)} 25%, transparent);
  `

  const el = e.currentTarget as HTMLElement

  const contentEl = el.querySelector('.sidebar-group__content') as HTMLElement | null
  if (contentEl) {
    const clone = contentEl.cloneNode(true) as HTMLElement

    // Re-apply scoped background inline (scoped CSS doesn't reach document.body)
    if (isGradient(props.color)) {
      clone.style.backgroundImage = props.color
      clone.style.backgroundColor = 'transparent'
      clone.style.opacity = '0.9'
    } else {
      clone.style.backgroundImage = 'none'
      clone.style.backgroundColor = `color-mix(in srgb, ${getBaseColor(props.color)} 25%, transparent)`
    }
    clone.style.borderRadius = '16px'
    clone.style.overflow = 'hidden'

    // Restore custom properties the subtree relies on
    clone.style.setProperty('--sidebar-group-color', getBaseColor(props.color))
    clone.style.setProperty('--sidebar-group-bg', props.color)

    preview.appendChild(clone)
  }

  document.body.appendChild(preview)

  const rect = el.querySelector('.sidebar-group__content')!.getBoundingClientRect()
  const offsetX = e.clientX - rect.left
  const offsetY = e.clientY - rect.top

  e.dataTransfer!.setDragImage(preview, offsetX, offsetY)

  // Remove preview after browser captures it
  requestAnimationFrame(() => preview.remove())

  dragging.value = true
  isDraggingInstance.value = true
}

const { dragging, overState, onDragEnd, onDragEnter, onDragLeave, onDragOver, onDrop } =
  useGroupDragDropState(emit)

const { show } = useDialog('folder-setting')
const { t } = useI18n()

function isImageUrl(val?: string): boolean {
  if (!val) return false
  return (
    val.startsWith('http://') ||
    val.startsWith('https://') ||
    val.startsWith('data:image/') ||
    val.startsWith('image://')
  )
}

function isGradient(val?: string): boolean {
  if (!val) return false
  return val.includes('gradient')
}

function getBaseColor(val?: string, fallback = '#10B981'): string {
  if (!val) return fallback
  if (!isGradient(val)) return val
  const match = val.match(/#(?:[0-9a-fA-F]{3,8})|rgba?\([^)]+\)/)
  return match ? match[0] : fallback
}

const mutableState = reactive({
  name: props.group.name,
  color: props.group.color,
  icon: props.group.icon || '',
  hasIcon: true,
})
watch(
  () => [props.group.name, props.group.color, props.group.icon],
  ([name, color, icon]) => {
    mutableState.name = name || ''
    mutableState.color = color || ''
    mutableState.icon = icon || ''
  },
)
watch(
  mutableState,
  (state) => {
    if (
      state.name !== props.group.name ||
      state.color !== props.group.color ||
      state.icon !== (props.group.icon || '')
    ) {
      emit('setting', {
        id: props.group.id,
        name: state.name,
        color: state.color,
        icon: state.icon,
      })
    }
  },
  { deep: true },
)

const getItems = () => {
  const items: ContextMenuItem[] = [
    {
      icon: 'settings',
      text: t('instances.folderSetting'),
      onClick: () => {
        show({
          ...mutableState,
          onSave: (saved: { name: string; color: string; icon: string }) => {
            emit('setting', {
              id: props.group.id,
              name: saved.name,
              color: saved.color,
              icon: saved.icon,
            })
          },
        })
      },
    },
  ]
  return items
}
</script>

<style scoped>
.sidebar-group-wrapper {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  align-self: center;

  --sidebar-group-color: var(--color-primary);

  border-radius: var(--sidebar-group-radius, 20px);
  overflow: visible;

  transition:
    background-color 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    border-radius 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    margin 0.3s cubic-bezier(0.4, 0, 0.6, 1);
}

/* Discord-like folder container when expanded */
.sidebar-group-wrapper--expanded {
  background-color: color-mix(in srgb, var(--sidebar-group-color) 18%, transparent);
  border-radius: var(--sidebar-group-radius, 20px);
  width: calc(var(--sidebar-item-size, 48px) + 8px);
  align-self: center;
  margin: 4px 0;
}

.sidebar-group {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: calc(var(--sidebar-item-size, 48px) + var(--sidebar-item-gap, 4px) * 2);
  cursor: pointer;
  flex-shrink: 0;
}

.sidebar-group__content {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--sidebar-item-size, 48px);
  height: var(--sidebar-item-size, 48px);
  border-radius: var(--sidebar-item-radius, 16px);
  overflow: hidden;
  color: var(--sidebar-group-color);
  background-color: color-mix(in srgb, var(--sidebar-group-color) 25%, transparent);
  transition:
    background-color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    color 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  pointer-events: none;
}

.sidebar-group:hover .sidebar-group__content {
  background-color: color-mix(in srgb, var(--sidebar-group-color) 60%, transparent);
}

.sidebar-group[data-gradient='true'] .sidebar-group__content {
  background-image: var(--sidebar-group-bg);
  opacity: 0.9;
}

.sidebar-group[data-gradient='true']:hover .sidebar-group__content {
  opacity: 1;
  filter: brightness(1.15);
}

.sidebar-group[data-gradient='true'] .sidebar-group__indicator {
  background: var(--sidebar-group-bg);
}

/* Keep the folder header at the regular item size when expanded,
   only swap the background to a transparent (header-style) look */
.sidebar-group-wrapper--expanded .sidebar-group__content {
  background-color: transparent;
}

.sidebar-group-wrapper--expanded .sidebar-group:hover .sidebar-group__content {
  background-color: color-mix(in srgb, var(--sidebar-group-color) 40%, transparent);
}

.sidebar-group__indicator {
  position: absolute;
  left: -14px;
  top: 50%;

  width: 0;
  height: 0;

  border-radius: 0 4px 4px 0;
  background-color: rgb(var(--v-theme-on-surface));

  transform: translateY(-50%);
  transition:
    width 0.25s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.25s cubic-bezier(0.22, 1, 0.36, 1);

  opacity: 0.85;
  pointer-events: none;
}

.sidebar-group-wrapper--expanded .sidebar-group__indicator {
  left: -10px;
}

.sidebar-group-wrapper--dragging .sidebar-group__indicator {
  width: 0 !important;
  height: 0 !important;
}

.sidebar-group:hover .sidebar-group__indicator {
  width: 5px;
  height: 20px;
}

/* Items inside the expanded folder */
.sidebar-group__items {
  display: grid;
  grid-template-rows: 1fr;
}

.sidebar-group__items-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
}

.sidebar-folder-enter-active,
.sidebar-folder-leave-active {
  overflow: hidden;
  transition:
    grid-template-rows 0.2s cubic-bezier(0.4, 0, 0.6, 1),
    opacity 0.2s cubic-bezier(0.4, 0, 0.6, 1),
    transform 0.2s cubic-bezier(0.4, 0, 0.6, 1);
}

.sidebar-folder-enter-from,
.sidebar-folder-leave-to {
  grid-template-rows: 0fr;
  opacity: 0;
  transform: translateY(-6px);
}

.sidebar-folder-enter-to,
.sidebar-folder-leave-from {
  grid-template-rows: 1fr;
  opacity: 1;
  transform: translateY(0);
}

/* Instance grid for folder icons */
.instance-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 2px;
  padding: 2px;
  width: 48px;
  height: 48px;
}

.instance-icon-container {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
}

.instance-custom-img {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  object-fit: cover;
  pointer-events: none;
}

.instance-grid-item {
  width: 100%;
  height: 100%;
  border-radius: 4px;
  object-fit: cover;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
}

.group-folder-icon {
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.6));
}

.group-folder-icon :deep(img) {
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6)) brightness(1.2) contrast(1.1);
}
</style>
