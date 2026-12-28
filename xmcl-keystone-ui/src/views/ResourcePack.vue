<template>
  <MarketBase
    :items="items"
    :item-height="itemHeight"
    :virtual-item-height="itemHeight"
    :plans="plans"
    :selection-mode="currentView === 'local' && selectionMode"
    :class="{
      dragover,
    }"
    :error="error"
    :loading="loading"
    @load="onLoad"
    @update:selection-mode="onUpdateSelectionMode"
  >
    <template #actions>
      <MarketListHeader
        v-model:dense="denseView"
        :label="`${originalItems.length} ${t('resourcepack.name', originalItems.length)}`"
      >
        <v-btn
          v-if="currentView === 'local'"
          :class="{ 'v-btn--active': selectionMode }"
          icon
          variant="text"
          density="comfortable"
          data-testid="market-multi-select-toggle"
          @click="onUpdateSelectionMode(!selectionMode)"
        >
          <v-icon> checklist </v-icon>
        </v-btn>
        <AppCollectionInstallAll
          v-if="showInstallAll"
          :items="collectionItems"
          content-type="resourcepacks"
          :runtime="runtime"
        />
      </MarketListHeader>
    </template>
    <template #placeholder>
      <MarketEmptyPlaceholder>
        <template v-if="aiVisible" #local-action>
          <v-btn
            color="primary"
            variant="tonal"
            prepend-icon="auto_awesome"
            data-testid="resourcepack-empty-ai-btn"
            @click="sendAgentBubblePrompt(t('agent.createResourcePackPrompt'))"
          >
            {{ t('agent.createResourcePackCta') }}
          </v-btn>
        </template>
      </MarketEmptyPlaceholder>
    </template>
    <template #filter>
      <MarketFilterPanel
        :modrinth-categories="modrinthCategories"
        modrinth-category-filter="resourcepack"
        :local-sort="sortBy"
        :curseforge-category="curseforgeCategory"
        curseforge-category-filter="texture-packs"
        :enable-curseforge="isCurseforgeActive"
        :enable-modrinth="isModrinthActive"
        v-model:sort="marketSort"
        :game-version="gameVersion"
        :mode="source"
        :collection="selectedCollection"
        @update:modrinth-categories="modrinthCategories = $event"
        @update:local-sort="sortBy = $event"
        @update:curseforge-category="curseforgeCategory = $event"
        @update:enable-curseforge="isCurseforgeActive = $event"
        @update:enable-modrinth="isModrinthActive = $event"
        @update:game-version="gameVersion = $event"
        @update:mode="source = $event"
        @update:collection="selectedCollection = $event"
      >
        <template #local>
          <LinkSharedFolderSetting domain="resourcepacks" @changed="revalidate" />
          <MarketUpgradePanel
            :plans="plans"
            v-model:upgrade-policy="upgradePolicy"
            :refreshing="refreshing"
            :upgrading="upgrading"
            @check-upgrade="refresh({ skipVersion: false, policy: upgradePolicy as any })"
            @upgrade="upgrade"
          />
        </template>
        <template v-if="aiVisible" #local-footer>
          <div class="px-1">
            <AgentCreativeEntryCard
              compact
              icon="palette"
              :title="t('agent.createResourcePackTitle')"
              :description="t('agent.createResourcePackDesc')"
              :button-text="t('agent.createResourcePackCta')"
              :prompt="t('agent.createResourcePackPrompt')"
              :suggestions="resourcePackAiSuggestions"
              data-testid="resourcepack-ai-create-card"
            />
          </div>
        </template>
      </MarketFilterPanel>
    </template>
    <template #item="{ item, hasUpdate, checked, selectionMode, selected, on, index }">
      <v-list-subheader
        v-if="typeof item === 'string'"
        :style="{ height: `${itemHeight}px`, minHeight: `${itemHeight}px` }"
        class="flex px-3"
      >
        {{
          item === 'enabled'
            ? t('resourcepack.selected')
            : item === 'disabled'
              ? t('resourcepack.unselected')
              : t('modInstall.search')
        }}
      </v-list-subheader>
      <ResourcePackItem
        v-else-if="typeof item === 'object' && 'id' in item"
        :pack="item as ResourcePackProject"
        :dense="denseView"
        :draggable="currentView === 'local' && !(item as ResourcePackProject).disabled"
        :selection-mode="selectionMode"
        :item-height="itemHeight"
        :indent="isLocalView && isInGroup((item as ResourcePackProject).installed?.[0]?.fileName)"
        :indent-color="getGroupColor((item as ResourcePackProject).installed?.[0]?.fileName)"
        :selected="selected"
        :has-update="hasUpdate"
        :checked="checked"
        :install="onInstallProject"
        :get-context-menu-items="getGroupingContextMenuItems"
        @drop="onDrop(item as ResourcePackProject, $event)"
        @click="on.click"
      />
      <ModGroupEntryItem
        v-else-if="typeof item === 'object'"
        :key="`folder-${item.name}`"
        :items="item.projects"
        :height="itemHeight - 2"
        :name="item.name"
        :color="item.color"
        :icon="item.icon"
        :pinned="item.pinned"
        :expanded="!groupCollapsedState[item.name]"
        :dense="denseView"
        :count-label="resourcePackCountLabel"
        :group-rules="false"
        @ungroup="ungroup(item.name)"
        @expand="onGroupCollapse(item as ProjectGroup<InstanceResourcePack>, $event)"
        @setting="updateGroupSetting(item.name, $event)"
        @toggle-pin="toggleGroupPin(item.name)"
        @enable-all="enableAll(item as ProjectGroup<InstanceResourcePack>)"
        @disable-all="disableAll(item as ProjectGroup<InstanceResourcePack>)"
      />
    </template>
    <template #content="{ selectedModrinthId, selectedItem, selectedCurseforgeId }">
      <Hint v-if="dragover" icon="save_alt" :text="t('resourcepack.dropHint')" class="h-full" />
      <MarketProjectDetailModrinth
        v-else-if="selectedItem?.modrinth || selectedModrinthId"
        :modrinth="selectedItem?.modrinth"
        :project-id="selectedModrinthId"
        :installed="
          selectedItem?.installed ||
          getInstalledModrinth(selectedItem?.modrinth?.project_id || selectedModrinthId)
        "
        :game-version="gameVersion"
        :categories="modrinthCategories"
        :all-files="files"
        :curseforge="selectedItem?.curseforge?.id || selectedCurseforgeId"
        collection-content-type="resourcepacks"
        @uninstall="onUninstall"
        @enable="onEnable"
        @disable="onDisable"
        @category="toggleCategory"
        @installed="onInstalled"
      />
      <MarketProjectDetailCurseforge
        v-else-if="selectedItem?.curseforge || selectedCurseforgeId"
        :curseforge="selectedItem?.curseforge"
        :curseforge-id="Number(selectedItem?.curseforge?.id || selectedCurseforgeId)"
        :installed="
          selectedItem?.installed ||
          getInstalledCurseforge(Number(selectedItem?.curseforge?.id || selectedCurseforgeId))
        "
        :game-version="gameVersion"
        :category="curseforgeCategory"
        :all-files="files"
        :modrinth="selectedItem?.modrinth?.project_id || selectedModrinthId"
        collection-content-type="resourcepacks"
        @uninstall="onUninstall"
        @enable="onEnable"
        @disable="onDisable"
        @category="curseforgeCategory = $event"
        @installed="onInstalled"
      />
      <ResourcePackDetailResource
        v-else-if="isLocalFile(selectedItem)"
        :resource-pack="selectedItem"
        :installed="selectedItem.installed"
        :runtime="runtime"
      />
    </template>
    <SimpleDialog :title="t('resourcepack.delete.title')">
      {{ t('resourcepack.delete.content') }}
    </SimpleDialog>
  </MarketBase>
</template>

<script lang="ts" setup>
import { useAiVisible } from '@/composables/aiVisibility'
import Hint from '@/components/Hint.vue'
import MarketBase from '@/components/MarketBase.vue'
import MarketFilterPanel from '@/components/MarketFilterPanel.vue'
import MarketListHeader from '@/components/MarketListHeader.vue'
import MarketUpgradePanel from '@/components/MarketUpgradePanel.vue'
import LinkSharedFolderSetting from '@/components/LinkSharedFolderSetting.vue'
import MarketEmptyPlaceholder from '@/components/MarketEmptyPlaceholder.vue'
import MarketProjectDetailCurseforge from '@/components/MarketProjectDetailCurseforge.vue'
import MarketProjectDetailModrinth from '@/components/MarketProjectDetailModrinth.vue'
import AppCollectionInstallAll from '@/components/AppCollectionInstallAll.vue'
import SimpleDialog from '@/components/SimpleDialog.vue'
import { useService } from '@/composables'
import { useLocalStorage } from '@vueuse/core'
import { kCurseforgeInstaller, useCurseforgeInstaller } from '@/composables/curseforgeInstaller'
import { getDropFilePaths, useGlobalDrop } from '@/composables/dropHandler'
import { kInstance } from '@/composables/instance'
import { InstanceResourcePack, kInstanceResourcePacks } from '@/composables/instanceResourcePack'
import { ProjectGroup, useModGroups } from '@/composables/modGroup'
import { kModrinthInstaller, useModrinthInstaller } from '@/composables/modrinthInstaller'
import { usePresence } from '@/composables/presence'
import { useTutorial } from '@/composables/tutorial'
import { useProjectInstall } from '@/composables/projectInstall'
import { ResourcePackProject, useResourcePackSearch } from '@/composables/resourcePackSearch'
import { kCompact } from '@/composables/scrollTop'
import { useToggleCategories } from '@/composables/toggleCategories'
import { injection } from '@/util/inject'
import { ProjectEntry, ProjectFile } from '@/util/search'
import { ContextMenuItem } from '@/composables/contextMenu'
import AgentCreativeEntryCard from '@/components/AgentCreativeEntryCard.vue'
import { useAgentBubblePrompt } from '@/composables/agent'
import { useDialog } from '@/composables/dialog'
import { flattenVisibleModGroups } from '@/util/modGroupFilter'
import { InstanceResourcePacksServiceKey } from '@xmcl/runtime-api'
import ResourcePackDetailResource from './ResourcePackDetailResource.vue'
import ResourcePackItem from './ResourcePackItem.vue'
import { kSearchModel } from '@/composables/search'
import { sort } from '@/composables/sortBy'
import { kModrinthAuthenticatedAPI } from '@/composables/modrinthAuthenticatedAPI'

import { useModUpgrade } from '@/composables/modUpgrade'
import ModGroupEntryItem from './ModGroupEntryItem.vue'

const aiVisible = useAiVisible()
const { runtime, path } = injection(kInstance)
const { files, enabled, disabled, enable, disable, insert, revalidate } = injection(kInstanceResourcePacks)
const searchModel = injection(kSearchModel)
const { keyword, curseforgeCategory, modrinthCategories, currentView, gameVersion, isCurseforgeActive, isModrinthActive, sort: marketSort, source, selectedCollection } =
  searchModel

const { refresh, refreshing, upgrade, plans, upgradePolicy, upgrading } = useModUpgrade(
  path,
  runtime,
  files,
  revalidate,
  'resourcepacks',
)

const {
  error,
  loading,
  loadMore,
  items: originalItems,
  collectionItems,
  effect,
  sortBy,
} = useResourcePackSearch(enabled, disabled, injection(kModrinthAuthenticatedAPI), searchModel)

// Install-all works for any collection open in the Favorites view (local or
// Modrinth collections/follows).
const showInstallAll = computed(() => source.value === 'favorite')

// Register the resource pack search effect
effect()

const isLocalFile = (f: any): f is ProjectEntry<InstanceResourcePack> => !!f

const isLocalView = computed(() => currentView.value === 'local')
const {
  localGroupedItems,
  groupCollapsedState,
  renameGroup,
  updateGroupSetting,
  toggleGroupPin,
  ungroup,
  group,
  addToGroup,
  isInGroup,
  getGroupColor,
  getContextMenuItemsForGroup,
  groupsRaw,
  groupModCounts,
} = useModGroups(isLocalView, path, originalItems, sortBy, 'resourcepacks')

const items = computed(() => {
  const result: (string | ProjectEntry)[] = []

  if (currentView.value === 'local') {
    if (Object.keys(groupsRaw.value).length > 0) {
      return flattenVisibleModGroups(localGroupedItems.value, () => true, groupCollapsedState.value)
    }
    const { enabled, disabled, others } = originalItems.value.reduce(
      (arrays, item) => {
        if (item.installed && item.installed.length > 0) {
          if (item.disabled) {
            arrays.disabled.push(item)
          } else {
            arrays.enabled.push(item)
          }
        } else {
          arrays.others.push(item)
        }
        return arrays
      },
      {
        enabled: [] as ProjectEntry[],
        disabled: [] as ProjectEntry[],
        others: [] as ProjectEntry[],
      },
    )
    if (enabled.length > 0) {
      result.push('enabled' as string)
      result.push(...enabled)
    }
    if (disabled.length > 0) {
      result.push('disabled' as string)
      sort(sortBy.value, disabled)
      result.push(...disabled)
    }
    if (others.length > 0) {
      result.push('search' as string)
      result.push(...others)
    }
  } else if (currentView.value === 'remote') {
    result.push('search' as string)
    result.push(...originalItems.value)
  } else {
    result.push(...originalItems.value)
  }
  return result
})

// Enable disable install uninstall
const onUninstall = (v: ProjectFile[]) => {
  const packs = v as InstanceResourcePack[]
  disable(packs)
  uninstall({ path: path.value, files: packs.map((p) => p.path) })
}
const onEnable = (f: ProjectFile) => {
  enable([f as InstanceResourcePack])
  install({ path: path.value, files: [f.path] })
}
const onDisable = (f: ProjectFile) => {
  disable([f as InstanceResourcePack])
}
const onDrop = (item: ResourcePackProject, id: string | { id?: string; fileName?: string }) => {
  const droppedId = typeof id === 'object' && id !== null ? id.id : id
  const target = enabled.value.findIndex(pack => pack.id === item.id)
  const from = enabled.value.findIndex(pack => pack.id === droppedId)
  if (target !== -1 && from !== -1) {
    insert(from, target)
  }
}

const onLoad = loadMore

const toggleCategory = useToggleCategories(modrinthCategories)

// Reset all filter
onUnmounted(() => {
  keyword.value = ''
  modrinthCategories.value = []
  curseforgeCategory.value = undefined
})

// Presence
const { t } = useI18n()
const { send: sendAgentBubblePrompt } = useAgentBubblePrompt()
const resourcePackAiSuggestions = computed(() => [
  { label: t('agent.createResourcePackChipModel'), prompt: t('agent.createResourcePackModelPrompt') },
  { label: t('agent.createResourcePackChipRetexture'), prompt: t('agent.createResourcePackRetexturePrompt') },
])
const resourcePackCountLabel = (count: number) => `${count} ${t('resourcepack.name', count)}`
const { name } = injection(kInstance)
usePresence(computed(() => t('presence.resourcePack', { instance: name.value })))

// Page compact
const compact = injection(kCompact)
onMounted(() => {
  compact.value = true
})

const { resolveFromMarket, uninstall, install } = useService(InstanceResourcePacksServiceKey)

// Drop
const { dragover } = useGlobalDrop({
  onDrop: async (t) => {
    const paths = getDropFilePaths(t.files)
    if (paths.length > 0) {
      const installed = await install({ path: path.value, files: paths })
      await enable(installed)
    }
  },
})

// modrinth installer
const modrinthInstaller = useModrinthInstaller(path, runtime, files, resolveFromMarket, async () => true)
provide(kModrinthInstaller, modrinthInstaller)

// curseforge installer
const curseforgeInstaller = useCurseforgeInstaller(
  path,
  runtime,
  files,
  resolveFromMarket,
  async () => true,
)
provide(kCurseforgeInstaller, curseforgeInstaller)

const onInstalled = async () => {
  await revalidate()
}

const selections = ref({} as Record<string, boolean>)
provide('selections', selections)

const selectionMode = ref(false)
function onUpdateSelectionMode(v: boolean) {
  selectionMode.value = v
  if (!v) selections.value = {}
}
watch(currentView, (view) => {
  if (view !== 'local') onUpdateSelectionMode(false)
})

const { show: showGroupSelectDialog } = useDialog('mod-group-select')

function showGroupDialog(fileNames: string[]) {
  showGroupSelectDialog({
    groups: groupsRaw.value,
    groupModCounts: groupModCounts.value,
    countLabel: resourcePackCountLabel,
    onSelect: (groupName: string | null, newName?: string) => {
      if (groupName) addToGroup(fileNames, groupName)
      else if (newName) group(fileNames, newName)
    },
  })
}

function getGroupingContextMenuItems(project: ResourcePackProject) {
  const selected = new Set(Object.keys(selections.value).filter(key => selections.value[key]))
  if (selected.size <= 1) return getContextMenuItemsForGroup(project, showGroupDialog)

  const fileNames = originalItems.value
    .filter(item => selected.has(item.id))
    .map(item => item.installed[0]?.fileName)
    .filter((name): name is string => !!name)
  const result: ContextMenuItem[] = [{
    text: t('mod.group'),
    icon: 'label',
    section: 'group',
    onClick: () => showGroupDialog(fileNames),
  }]
  return result
}

function onGroupCollapse(group: ProjectGroup<InstanceResourcePack>, expanded: boolean) {
  groupCollapsedState.value = { ...groupCollapsedState.value, [group.name]: expanded }
}

function enableAll(group: ProjectGroup<InstanceResourcePack>) {
  enable(group.projects.flatMap(project => project.installed))
}

function disableAll(group: ProjectGroup<InstanceResourcePack>) {
  disable(group.projects.flatMap(project => project.installed))
}

const onInstallProject = useProjectInstall(
  runtime,
  ref(undefined),
  curseforgeInstaller,
  modrinthInstaller,
  (f) => {
    install({ path: path.value, files: [f.path] })
    enable([f.path])
  },
)

const getInstalledModrinth = (projectId: string) => {
  if (!projectId) return []
  return files.value.filter((m) => m.modrinth?.projectId === projectId)
}
const getInstalledCurseforge = (modId: number | undefined) => {
  if (!modId || isNaN(modId)) return []
  return files.value.filter((m) => m.curseforge?.projectId === modId)
}

// dense
const denseView = useLocalStorage('resource-pack-dense-view', false, { writeDefaults: false })
const itemHeight = computed(() => (denseView.value ? 48 : 96))

useTutorial(
  computed(() => [
    {
      element: '#search-text-field',
      popover: {
        title: t('tutorial.resourcepack.searchTitle') + ' (ctrl + f)',
        description: t('tutorial.resourcepack.searchDescription'),
      },
    },
    {
      element: '#left-pane',
      popover: {
        title: t('tutorial.resourcepack.listTitle'),
        description: t('tutorial.resourcepack.listDescription'),
      },
    },
    {
      element: '#right-pane',
      popover: {
        title: t('tutorial.resourcepack.detailTitle'),
        description: t('tutorial.resourcepack.detailDescription'),
      },
    },
  ]),
)
</script>

<style scoped>
.resource-pack-page {
  @apply flex flex-col h-full grid grid-cols-2 lg:(gap-8 px-8) px-4 gap-3 pb-4 relative overflow-x-hidden overflow-y-auto;
}

.list-title {
  @apply w-full sticky top-0 z-10 flex-shrink-0 pl-0;
  text-transform: uppercase;
  text-indent: 0.0892857143em;
  letter-spacing: 0.0892857143em;
}

.list {
  @apply h-full overflow-y-auto flex flex-col;
}

.transition-list {
  @apply overflow-auto flex flex-col gap-1.5 p-1;
}
</style>
