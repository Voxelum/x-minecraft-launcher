<template>
  <div class="sidebar-instances">
    <template v-if="isValidating && filteredGroups.length === 0">
      <v-skeleton-loader
        v-for="i in 5"
        :key="i"
        class="!bg-transparent non-moveable my-2 mx-auto sidebar-instances__skeleton"
        type="avatar"
      />
    </template>
    <template
      v-for="i of filteredGroups"
      :key="typeof i === 'string' ? i : i.id"
    >
      <AppSideBarInstanceItem
        v-if="typeof i === 'string'"
        :path="i"
        :pinned="isInstancePinned(i)"
        @arrange="move($event.targetPath, i, $event.previous)"
        @group="group($event, i)"
        @toggle-pin="togglePinInstance(i)"
      />
      <AppSideBarGroupItem
        v-else-if="typeof i === 'object'"
        :group="i"
        :color="i.color || defaultColor"
        @arrange="move($event.targetPath, $event.toPath || i, $event.previous)"
        @group="group($event, i)"
        @setting="edit($event.id, { name: $event.name, color: $event.color, icon: $event.icon })"
      />
    </template>

    <AppSideBarItem
      v-if="showAddInstanceButton"
      id="create-instance-button"
      data-testid="create-instance"
      v-shared-tooltip="() => ({ text: t('instances.add'), direction: tooltipDirection })"
      :aria-label="t('instances.add')"
      icon="add"
      clickable
      class="add-instance-button"
      @click="showAddInstance()"
    />
  </div>
</template>

<script setup lang="ts">
import { useDialog } from '@/composables/dialog'
import { useInstanceGroup, useInstanceGroupDefaultColor } from '@/composables/instanceGroup'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { kInstances } from '@/composables/instances'
import {
  useClassicSidebarTooltipDirection,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import AppSideBarGroupItem from './AppSideBarGroupItem.vue'
import AppSideBarInstanceItem from './AppSideBarInstanceItem.vue'
import AppSideBarItem from './AppSideBarItem.vue'

const { t } = useI18n()
const { isValidating, selectedInstance } = injection(kInstances)
const { show: showAddInstance } = useDialog(AddInstanceDialogKey)
const { groups, move, group, edit } = useInstanceGroup()
const {
  position,
  showOnlyPinned,
  showAddInstanceButton,
  isInstancePinned,
  togglePinInstance,
} = useInjectSidebarSettings()
const tooltipDirection = useClassicSidebarTooltipDirection(position)

const filteredGroups = computed(() => {
  if (!showOnlyPinned.value) return groups.value
  const current = selectedInstance.value
  return groups.value.filter(item =>
    typeof item === 'string'
      ? isInstancePinned(item) || current === item
      : item.instances.some(inst => isInstancePinned(inst) || current === inst),
  )

})

const defaultColor = useInstanceGroupDefaultColor()
</script>

<style scoped>
.sidebar-instances {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.sidebar-instances__skeleton {
  width: 48px;
  height: 48px;
}

.add-instance-button {
  --sidebar-item-color: var(--color-success, #4caf50);
}
</style>

<style>
.sidebar-instances__skeleton .v-skeleton-loader__avatar {
  margin: 0 auto !important;
}
</style>
