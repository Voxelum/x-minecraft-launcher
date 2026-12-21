<template>
  <MarketItem
    :indent="indent"
    :indent-color="indentColor"
    :item="item"
    :selection-mode="selectionMode"
    :selected="selected"
    :has-update="hasUpdate"
    :checked="checked"
    :height="itemHeight"
    :draggable="draggable"
    :tooltip-suffix="formattedDateFull || undefined"
    no-duplicate
    :get-context-menu-items="getContextMenuItems"
    :install="install"
    :dense="dense"
    class="mod-item-card transition-colors"
    :class="{
      'mod-item--disabled': isInstalled && !isEnabled,
      'mod-item--enabled': isInstalled && isEnabled,
    }"
    @click="emit('click', $event)"
    @checked="emit('checked', $event)"
    @drop="onDrop"
  >
    <template
      v-if="!dense && item.installed && (item.installed?.[0]?.tags.length + compatibility.length) > 0"
      #labels
    >
      <ModLabels
        :disabled="item.disabled"
        :compatibility="compatibility"
        :tags="item.installed[0].tags"
        @click-dependency="emit('click-dependency', $event)"
      />
    </template>

    <template v-if="hasUpdate && isInstalled && !hasDuplicate && !selectionMode" #avatar-action>
      <v-btn
        data-testid="mod-item-update"
        class="absolute"
        icon
        color="primary"
        size="x-small"
        :aria-label="t('mod.updateMod')"
        :disabled="upgrading"
        v-shared-tooltip="t('mod.updateMod')"
        @click.stop="emit('update-mod')"
      >
        <v-icon size="17">update</v-icon>
      </v-btn>
    </template>

    <template #append>
      <div class="flex items-center gap-1 pl-2 select-none" @click.stop>
        <!-- Duplicate warning -->
        <v-icon
          v-if="hasDuplicate"
          v-shared-tooltip="props.item.installed.map(v => basename(v.path)).join(', ')"
          size="18"
          color="warning"
          class="mr-1"
        >
          warning
        </v-icon>

        <!-- Version locked indicator -->
        <v-icon
          v-if="isInstalled && isLocked && !selectionMode"
          data-testid="mod-item-locked"
          v-shared-tooltip="t('mod.versionLockedTooltip')"
          size="16"
          color="warning"
          class="mr-0.5 opacity-85"
        >
          lock
        </v-icon>

        <!-- Toggle Switch for installed mod (when not in multi-selection mode) -->
        <div
          v-if="isInstalled && !selectionMode"
          class="flex items-center mod-toggle-wrapper"
          v-shared-tooltip="isEnabled ? t('shared.disable') : t('shared.enable')"
        >
          <v-switch
            :model-value="isEnabled"
            :disabled="isToggling"
            :loading="isToggling"
            color="primary"
            density="compact"
            hide-details
            inset
            class="mod-item-switch"
            @update:model-value="onToggle"
          />
        </div>

        <v-btn
          v-if="isInstalled && canChangeVersion && !selectionMode"
          data-testid="mod-item-change-version"
          icon
          variant="text"
          size="x-small"
          density="comfortable"
          :aria-label="t('mod.changeVersion')"
          v-shared-tooltip="t('mod.changeVersion')"
          @click.stop="emit('change-version')"
        >
          <v-icon size="16">swap_horiz</v-icon>
        </v-btn>

        <!-- Settings Context Menu Trigger -->
        <v-btn
          v-if="isInstalled && !selectionMode"
          icon
          variant="text"
          size="x-small"
          density="comfortable"
          class="mod-settings-btn opacity-60 hover:opacity-100"
          v-shared-tooltip="t('instances.folderSetting')"
          @click.stop="onSettingClick"
        >
          <v-icon size="16">settings</v-icon>
        </v-btn>
      </div>
    </template>
  </MarketItem>
</template>

<script lang="ts" setup>
import MarketItem from '@/components/MarketItem.vue'
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { kInstanceModsContext } from '@/composables/instanceMods'
import { kModUpgrade } from '@/composables/modUpgrade'
import { useModItemContextMenuItems } from '@/composables/modContextMenu'
import { injection } from '@/util/inject'
import { ModFile } from '@/util/mod'
import { isModProjectLocked } from '@/util/modLockFilter'
import { ProjectEntry } from '@/util/search'
import { InstanceModsServiceKey } from '@xmcl/runtime-api'
import ModLabels from './ModLabels.vue'
import { ContextMenuItem, useContextMenu } from '@/composables/contextMenu'
import { basename } from '@/util/basename'
import { getLocalDateString } from '@/util/date'
import { vSharedTooltip } from '@/directives/sharedTooltip'

const props = defineProps<{
  item: ProjectEntry<ModFile>
  selectionMode: boolean
  checked: boolean
  selected: boolean
  itemHeight: number
  hasUpdate?: boolean
  upgrading?: boolean
  canChangeVersion?: boolean
  dense?: boolean
  showDate?: boolean
  indent?: boolean
  indentColor?: string
  draggable?: boolean
  getContextMenuItems?: (item: ProjectEntry<ModFile>) => ContextMenuItem[]
  install: (p: ProjectEntry) => Promise<void>
}>()

const emit = defineEmits(['click', 'checked', 'install', 'click-dependency', 'drop-on-mod', 'update-mod', 'change-version'])

const { t } = useI18n()
const { open } = useContextMenu()
const { compatibility: compatibilities } = injection(kInstanceModsContext)
const compatibility = computed(() => props.item.installed[0] ? compatibilities.value[props.item.installed[0].modId] ?? [] : [])
const { uninstall } = useService(InstanceModsServiceKey)
const { disable, enable } = injection(kInstanceModsContext)
const { path } = injection(kInstance)
const modUpgrade = inject(kModUpgrade, undefined)
const isLocked = computed(() => !!modUpgrade && isModProjectLocked(props.item, modUpgrade.isModLocked))

function onDrop(data: any) {
  const sourceFileName = typeof data === 'object' ? data.fileName : undefined
  const sourceId = typeof data === 'object' ? data.id : data
  const targetFileName = props.item.installed?.[0]?.fileName
  if (sourceFileName && targetFileName && sourceFileName !== targetFileName) {
    emit('drop-on-mod', {
      sourceFileName,
      sourceId,
      targetFileName,
      targetId: props.item.id,
      targetTitle: props.item.title,
    })
  }
}

const isInstalled = computed(() => (props.item.installed?.length ?? 0) > 0)
const hasDuplicate = computed(() => (props.item.installed?.length ?? 0) > 1)
const isEnabled = computed(() => props.item.installed?.[0]?.enabled ?? false)
const installedMtime = computed(() => {
  const mtime = props.item.installed?.[0]?.mtime
  return typeof mtime === 'number' && Number.isFinite(mtime) && mtime > 0 ? mtime : undefined
})
const formattedDateFull = computed(() => {
  if (!props.showDate || !installedMtime.value) return ''
  return getLocalDateString(installedMtime.value, { dateStyle: 'medium', timeStyle: 'short' })
})

const isToggling = ref(false)
const onToggle = async (val: any) => {
  if (isToggling.value || !props.item.installed || props.item.installed.length === 0) return
  isToggling.value = true
  try {
    const files = props.item.installed.map(i => i.path)
    if (val) {
      await enable({ path: path.value, files })
    } else {
      await disable({ path: path.value, files })
    }
  } finally {
    isToggling.value = false
  }
}

const _getContextMenuItems = useModItemContextMenuItems(computed(() => props.item), () => {
  if (props.item.installed) {
    uninstall({ path: path.value, files: props.item.installed.map(i => i.path) })
  }
}, () => { }, () => {
  if (props.item.installed && props.item.installed.length > 0) {
    if (props.item.installed[0].enabled) {
      disable({ path: path.value, files: props.item.installed.map(i => i.path) })
    } else {
      enable({ path: path.value, files: props.item.installed.map(i => i.path) })
    }
  }
}, modUpgrade
  ? {
      isLocked: () => isLocked.value,
      onToggleLock: () => {
        if (props.item.installed?.length) {
          modUpgrade.toggleModLock(props.item.installed)
        }
      },
    }
  : undefined)

const selections = inject('selections', {} as Ref<Record<string, boolean>>)
const getContextMenuItems = () => {
  const items = props.getContextMenuItems?.(props.item)
  if (Object.keys(selections.value).length > 1) return items || []
  return _getContextMenuItems().concat(items ?? [])
}

const onSettingClick = (event: MouseEvent) => {
  const button = event.target as any
  const rect = button.getBoundingClientRect()
  const bottomLeftX = rect.left
  const bottomLeftY = rect.bottom
  open(bottomLeftX, bottomLeftY, getContextMenuItems())
}

const hasLabel = computed(() => !props.dense && props.item.installed && (props.item.installed?.[0]?.tags.length + compatibility.value.length) > 0)
</script>

<style scoped>
.mod-item-card {
  border-radius: 8px;
  /* Horizontal gutters come from the scroller padding (MarketBase pl-1/pr-2),
     not from the row: keeps the scrollbar's left and right gaps symmetric. */
  margin: 1px 0;
}
.mod-item--disabled {
  opacity: 0.65;
}
.mod-toggle-wrapper :deep(.v-switch) {
  display: flex;
  align-items: center;
}
.mod-toggle-wrapper :deep(.v-selection-control) {
  min-height: 28px;
}
.mod-item-switch :deep(.v-selection-control__wrapper) {
  zoom: 0.75;
}
.mod-settings-btn {
  transition: opacity 0.15s ease;
}
</style>
