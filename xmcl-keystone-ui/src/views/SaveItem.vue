<template>
  <MarketItem
    :item="item"
    :selection-mode="selectionMode"
    :selected="selected"
    :has-update="hasUpdate"
    :checked="checked"
    :height="itemHeight"
    :get-context-menu-items="getContextMenuItems"
    :dense="dense"
    :droppable="!isSearchResult"
    @click="emit('click', $event)"
    @checked="emit('checked', $event)"
    @drop-files="onDropFiles"
  >
    <template
      v-if="isSearchResult"
      #title-chip
    >
      <v-chip
        size="x-small"
        label
        variant="tonal"
        :color="isDatapack ? 'orange' : 'primary'"
      >
        <v-icon start size="x-small">
          {{ isDatapack ? 'layers' : 'public' }}
        </v-icon>
        {{ isDatapack ? t('save.datapack.name', 1) : t('save.name', 1) }}
      </v-chip>
    </template>
    <template
      v-if="!dense && installedOne"
      #labels
    >
      <AvatarChip
        small
        :avatar="BuiltinImages.minecraft"
        :text="installedOne.gameVersion"
      />
    </template>
    <template
      v-if="installedOne && !selectionMode"
      #title-actions
    >
      <span
        v-shared-tooltip="() => pinTooltip"
        class="d-inline-flex"
      >
        <v-btn
          :icon="isPinned ? 'push_pin' : 'push_pin_outline'"
          variant="text"
          size="x-small"
          density="comfortable"
          :color="isPinned ? 'primary' : undefined"
          :disabled="!supportsQuickPlay"
          :aria-label="pinTooltip"
          :data-testid="`save-pin-${saveName}`"
          @click.stop="togglePin"
        />
      </span>
    </template>
  </MarketItem>
</template>

<script lang="ts" setup>
import AvatarChip from '@/components/AvatarChip.vue'
import MarketItem from '@/components/MarketItem.vue'
import { ContextMenuItem } from '@/composables/contextMenu'
import { kInstance } from '@/composables/instance'
import { InstanceSaveFile, kInstanceSave } from '@/composables/instanceSave'
import { useService } from '@/composables/service'
import { BuiltinImages } from '@/constant'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { ProjectEntry } from '@/util/search'
import { BaseServiceKey, InstanceSavesServiceKey, InstanceServiceKey } from '@xmcl/runtime-api'

const props = defineProps<{
  item: ProjectEntry<InstanceSaveFile>
  selectionMode: boolean
  checked: boolean
  selected: boolean
  itemHeight: number
  hasUpdate?: boolean
  dense?: boolean
  isDatapack?: boolean
}>()

const installedOne = computed(() => props.item.installed[0])
const isSearchResult = computed(() => props.item.installed.length === 0)

const emit = defineEmits(['click', 'checked', 'install', 'delete', 'import-datapack'])

const onDropFiles = (paths: string[]) => {
  if (installedOne.value && paths.length > 0) {
    emit('import-datapack', { save: installedOne.value, paths })
  }
}

const { t } = useI18n()
const { showItemInDirectory } = useService(BaseServiceKey)
const { exportSave } = useService(InstanceSavesServiceKey)
const { editInstance } = useService(InstanceServiceKey)
const { duplicateSave } = injection(kInstanceSave)
const { showSaveDialog } = windowController
const { path, instance } = injection(kInstance)

/**
 * The pinned default quick-play world of this instance (`--quickPlaySingleplayer`
 * takes the save folder name, not the display name).
 */
const saveName = computed(() => installedOne.value?.name ?? '')
const isPinned = computed(() => !!saveName.value && instance.value?.world === saveName.value)
/**
 * `--quickPlaySingleplayer` only exists since Minecraft 1.20. Pinning a world
 * on an older client would silently do nothing, so disable it there.
 */
const supportsQuickPlay = computed(() => {
  const match = /^(\d+)\.(\d+)/.exec(instance.value?.runtime.minecraft ?? '')
  if (!match) return false
  return Number(match[1]) > 1 || Number(match[2]) >= 20
})
const pinTooltip = computed(() => {
  if (!supportsQuickPlay.value) {
    return t('save.launchOnStartupUnsupported', { version: instance.value?.runtime.minecraft || '?' })
  }
  return isPinned.value ? t('save.unpinWorld') : t('save.pinWorld')
})
async function togglePin() {
  if (!supportsQuickPlay.value || !saveName.value) return
  await editInstance({
    instancePath: path.value,
    world: isPinned.value ? null : saveName.value,
  })
}
async function doExport(name: string) {
  const { filePath } = await showSaveDialog({
    title: t('save.exportTitle'),
    message: t('save.exportMessage'),
    filters: [{ extensions: ['zip'], name: 'zip' }],
    defaultPath: `${name}.zip`,
  })
  if (filePath) {
    exportSave({ destination: filePath, zip: true, saveName: name, instancePath: path.value })
  }
}
const _getContextMenuItems = () => {
  const items: ContextMenuItem[] = []
  const file = props.item.files?.[0]
  if (file) {
    items.push({
      text: t('mod.showFile', { file: file.path }),
      onClick: () => {
        showItemInDirectory(file.path)
      },
      icon: 'folder',
      section: 'action',
    }, {
      text: t('save.export'),
      onClick: () => doExport(file.path),
      icon: 'map',
      section: 'action',
    })
    if (!props.item.disabled) {
      items.push({
        text: t('save.duplicate'),
        onClick: () => duplicateSave(installedOne.value),
        icon: 'content_copy',
        section: 'action',
      })
    }
    items.push({
      text: t('delete.name', { name: file.path }),
      icon: 'delete',
      onClick: () => emit('delete', file),
      color: 'red',
      section: 'danger',
    })
  }
  return items
}
const getContextMenuItems = () => {
  return _getContextMenuItems()
}
</script>
