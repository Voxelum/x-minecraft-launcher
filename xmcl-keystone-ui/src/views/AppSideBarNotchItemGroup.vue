<template>
  <v-menu
    offset-x
    close-delay="200"
    content-class="sidebar-notch-group-menu"
    transition="slide-x-transition"
  >
    <template #activator="{ props: menuProps }">
      <div
        class="notch-group-shell"
        :class="{ 'notch-group-shell--drop': isDropOver }"
        :style="folderStyle"
        @dragover.prevent="onDragOver"
        @dragleave="isDropOver = false"
        @drop.prevent="onDrop"
      >
        <AppSideBarNotchItem
          v-bind="menuProps"
          :tooltip="() => ({ text: group.name || t('instances.folder'), list: instances.map(instance => instance.name || `Minecraft ${instance.runtime.minecraft}`), direction: props.direction })"
          :context-menu="getContextMenu"
          clickable
        >
          <div v-if="group.icon" class="instance-custom-icon">
            <img
              v-if="isImageUrl(group.icon)"
              class="instance-custom-img"
              :src="group.icon"
            >
            <v-icon
              v-else
              size="22"
              :color="resolvedColor ? 'white' : 'primary'"
              class="group-folder-icon"
            >
              {{ group.icon }}
            </v-icon>
          </div>
          <div v-else class="instance-grid">
            <img
              v-for="i in instances.slice(0, 4)"
              :key="i.path"
              class="instance-grid-item"
              :src="getInstanceIcon(i, undefined)"
            >
          </div>
        </AppSideBarNotchItem>
      </div>
    </template>

    <v-card class="elevation-4 p-2">
      <div class="select-none flex items-center justify-between gap-2 pl-2 pr-1 pt-0.5">
        <span class="text-caption font-weight-bold opacity-80">
          {{ group.name || t('instances.folder') }}
        </span>
        <v-btn
          icon="settings"
          size="x-small"
          variant="text"
          :aria-label="t('instances.folderSetting')"
          @click="openFolderSettings"
        />
      </div>

      <v-divider class="my-2" />
      <div class="grid grid-cols-2 gap-2 items-center justify-center">
        <AppSideBarNotchItemInstance
          v-for="(instance, index) in group.instances"
          :key="instance + index"
          :path="instance"
          :direction="props.direction"
        />
      </div>
    </v-card>
  </v-menu>
</template>

<script lang="ts" setup>
import { ContextMenuItem } from '@/composables/contextMenu'
import { useDialog } from '@/composables/dialog'
import { kInstances } from '@/composables/instances'
import { getInstanceIcon } from '@/util/favicon'
import { injection } from '@/util/inject'
import { notNullish } from '@vueuse/core'
import { InstanceGroupData } from '@xmcl/runtime-api'
import { computed, ref } from 'vue'
import AppSideBarNotchItem from './AppSideBarNotchItem.vue'
import AppSideBarNotchItemInstance from './AppSideBarNotchItemInstance.vue'

const props = defineProps<{
  group: InstanceGroupData
  color?: string
  direction?: 'top' | 'bottom' | 'left' | 'right'
}>()

const emit = defineEmits<{
  (e: 'setting', payload: { id: string; name: string; color: string; icon: string }): void
  (e: 'group', targetPath: string): void
}>()

const { t } = useI18n()
const { instances: allInstances } = injection(kInstances)
const { show: showFolderSetting } = useDialog('folder-setting')
const isDropOver = ref(false)

const instances = computed(() =>
  props.group.instances
    .map(path => allInstances.value.find(i => i.path === path))
    .filter(notNullish),
)

const resolvedColor = computed(() => props.group.color || props.color || '')

const folderStyle = computed(() => {
  if (!resolvedColor.value) return undefined
  if (resolvedColor.value.includes('gradient')) {
    return { background: resolvedColor.value }
  }
  return {
    backgroundColor: `color-mix(in srgb, ${resolvedColor.value} 34%, transparent)`,
    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${resolvedColor.value} 55%, transparent)`,
  }
})

function isImageUrl(val?: string): boolean {
  if (!val) return false
  return val.startsWith('http://') || val.startsWith('https://') || val.startsWith('data:image/') || val.startsWith('image://')
}

function openFolderSettings() {
  showFolderSetting({
    name: props.group.name || '',
    color: props.group.color || props.color || '',
    icon: props.group.icon || '',
    hasIcon: true,
    onSave: (saved: { name: string; color: string; icon: string }) => {
      emit('setting', {
        id: props.group.id,
        name: saved.name,
        color: saved.color,
        icon: saved.icon,
      })
    },
  })
}

const getContextMenu = (): ContextMenuItem[] => [
  {
    icon: 'settings',
    text: t('instances.folderSetting'),
    onClick: openFolderSettings,
  },
]

function onDragOver(event: DragEvent) {
  if (event.dataTransfer?.types.includes('instance')) {
    isDropOver.value = true
  }
}

function onDrop(event: DragEvent) {
  isDropOver.value = false
  const instancePath = event.dataTransfer?.getData('instance')
  if (instancePath && instancePath !== props.group.id) {
    emit('group', instancePath)
  }
}
</script>

<style scoped>
.notch-group-shell {
  border-radius: var(--notch-item-radius, 12px);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.notch-group-shell--drop {
  outline: 2px solid rgb(var(--v-theme-primary));
  transform: scale(1.06);
}

.instance-custom-icon {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.instance-custom-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 6px;
}

.instance-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 1px;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  overflow: hidden;
}

.instance-grid-item {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.group-folder-icon {
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
}

.group-folder-icon :deep(img) {
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6)) brightness(1.2) contrast(1.1);
}
</style>

<style>
.sidebar-notch-group-menu {
  margin-left: 8px;
}

.v-menu > .v-overlay__content.sidebar-notch-group-menu > .v-card {
  background: var(--color-sidebar-bg, var(--surface-bg)) !important;
  -webkit-backdrop-filter: blur(var(--blur-sidebar, var(--surface-blur)));
  backdrop-filter: blur(var(--blur-sidebar, var(--surface-blur)));
}
</style>
