<template>
  <SettingCard id="modpack-options-card" :title="t('modpack.export')" icon="ios_share">
    <SettingItem
      long-action
      :title="t('modpack.exportDirectory')"
      :description="modpackMetadata.exportDirectory || t('modpack.exportDirectoryDescription')"
    >
      <template #preaction>
        <v-icon>folder_open</v-icon>
      </template>
      <template #action>
        <v-btn variant="tonal" prepend-icon="edit" @click="onSelectExportDirectory">
          {{ t('shared.browse') }}
        </v-btn>
      </template>
    </SettingItem>
    <v-divider class="my-2" />
    <SettingItem
      :title="t('modpack.emitCurseforge')"
      :description="t('modpack.emitCurseforgeDescription')"
      class="cursor-pointer"
      @click="modpackMetadata.emitCurseforge = !modpackMetadata.emitCurseforge"
    >
      <template #preaction>
        <v-icon>xmcl:curseforge</v-icon>
      </template>
      <template #action>
        <v-switch
          v-model="modpackMetadata.emitCurseforge"
          color="primary"
          hide-details
          inset
          density="compact"
          @click.stop
        />
      </template>
    </SettingItem>
    <v-divider class="my-2" />
    <SettingItem
      :title="t('modpack.emitModrinth')"
      :description="t('modpack.emitModrinthDescription')"
      class="cursor-pointer"
      @click="modpackMetadata.emitModrinth = !modpackMetadata.emitModrinth"
    >
      <template #preaction>
        <v-icon>xmcl:modrinth</v-icon>
      </template>
      <template #action>
        <v-switch
          v-model="modpackMetadata.emitModrinth"
          color="primary"
          hide-details
          inset
          density="compact"
          @click.stop
        />
      </template>
    </SettingItem>
    <v-divider class="my-2" />
    <SettingItem
      :title="t('modpack.emitPackwiz')"
      :description="t('modpack.emitPackwizDescription')"
      class="cursor-pointer"
      @click="modpackMetadata.emitPackwiz = !modpackMetadata.emitPackwiz"
    >
      <template #preaction>
        <v-icon>terminal</v-icon>
      </template>
      <template #action>
        <v-switch
          v-model="modpackMetadata.emitPackwiz"
          color="primary"
          hide-details
          inset
          density="compact"
          @click.stop
        />
      </template>
    </SettingItem>
    <template v-if="modpackMetadata.emitModrinth">
      <v-divider class="my-2" />
      <SettingItem
        :title="t('modpack.emitModrinthStrict')"
        class="cursor-pointer"
        @click="modpackMetadata.emitModrinthStrict = !modpackMetadata.emitModrinthStrict"
      >
        <template #preaction>
          <v-icon class="opacity-60">verified</v-icon>
        </template>
        <template #subtitle>
          <div class="flex items-center gap-2 flex-wrap">
            <span>{{ t('modpack.emitModrinthStrictDescription') }}</span>
            <a
              class="inline-flex items-center rounded border border-dashed border-green-300 px-1 text-xs"
              target="browser"
              href="https://docs.modrinth.com/docs/modpacks/format_definition/#downloads"
              @click.stop
            >
              docs.modrinth.com
            </a>
          </div>
        </template>
        <template #action>
          <v-switch
            v-model="modpackMetadata.emitModrinthStrict"
            color="primary"
            hide-details
            inset
            density="compact"
            @click.stop
          />
        </template>
      </SettingItem>
    </template>
  </SettingCard>

  <SettingCard id="modpack-files-card" class="base-setting-card--wide" :title="t('modpack.includes', 1)" icon="folder_zip">
    <template #header-action>
      <div class="flex items-center gap-2 min-w-0">
        <v-tabs v-model="fileSide" density="compact" color="primary" class="modpack-file-tabs">
          <v-tab value="client" size="small"><v-icon start size="small">desktop_windows</v-icon>{{ t('shared.client') }}</v-tab>
          <v-tab value="server" size="small"><v-icon start size="small">dns</v-icon>{{ t('shared.server') }}</v-tab>
        </v-tabs>
        <v-text-field
          v-model="filterText"
          :label="t('shared.filter')"
          density="compact"
          variant="outlined"
          hide-details
          clearable
          prepend-inner-icon="search"
          class="flex-grow min-w-0 w-40"
        />
        <div class="text-sm whitespace-nowrap opacity-70">
          ~{{ getExpectedSize(totalSize) }}
        </div>
        <v-btn
          v-shared-tooltip="() => (openAll ? t('modpack.collapseAll') : t('modpack.expandAll'))"
          variant="text"
          :icon="openAll ? 'unfold_less' : 'unfold_more'"
          size="small"
          @click="openAll = !openAll"
        />
        <v-btn
          v-shared-tooltip="() => (allSelected ? t('modpack.deselectAllFiles') : t('modpack.selectAllFiles'))"
          variant="text"
          :icon="allSelected ? 'check_box' : 'check_box_outline_blank'"
          size="small"
          :disabled="(fileSide === 'client' ? refreshing : serverRefreshing) || !activeFiles.length"
          @click="toggleSelectAll"
        />
        <v-btn
          v-if="fileSide === 'client'"
          v-shared-tooltip="() => t('modpack.autoSelectServerCompatible')"
          variant="text"
          icon="dns"
          size="small"
          :disabled="refreshing || !cache.files.length"
          @click="autoSelectServerCompatible"
        />
        <v-btn
          v-shared-tooltip="() => t('modpack.selectDefaultFiles')"
          variant="text"
          icon="restore"
          size="small"
          :disabled="(fileSide === 'client' ? refreshing : serverRefreshing) || !activeFiles.length"
          @click="selectDefaultFiles"
        />
        <v-btn
          variant="text"
          icon="refresh"
          size="small"
          :loading="refreshing"
          @click="refresh"
        />
      </div>
    </template>
    <div ref="scrollElement" class="!bg-transparent visible-scroll modpack-files">
      <InstanceManifestFileTree
        v-model="activeSelection"
        :loading="refreshing || serverRefreshing"
        selectable
        :open-all="openAll"
        :scroll-element="scrollElement"
      >
        <template #default="{ item }">
          <div v-if="fileSide === 'client' && isEnvToggleable(item)" class="inline-flex items-center gap-2" @click.stop>
            <v-chip
              size="x-small"
              label
              variant="tonal"
              :color="getEnvBadgeColor(item)"
            >
              {{ getEnvBadgeText(item) }}
            </v-chip>
            <div class="v-btn-toggle v-btn-toggle--density-compact">
              <v-btn
                v-shared-tooltip="() => getEnvText(item, 'client')"
                variant="text"
                size="small"
                @click="toggle(item, 'client')"
              >
                <v-icon size="small" start>desktop_mac</v-icon>
                <v-icon v-if="getEnvValue(item, 'client') === 'required'" size="small" color="green">
                  check
                </v-icon>
                <v-icon
                  v-else-if="getEnvValue(item, 'client') === 'unsupported'"
                  size="small"
                  color="red"
                >
                  close
                </v-icon>
                <v-icon v-else size="small" color="orange"> question_mark </v-icon>
              </v-btn>
              <v-btn
                v-shared-tooltip="() => getEnvText(item, 'server')"
                variant="text"
                size="small"
                @click="toggle(item, 'server')"
              >
                <v-icon class="material-symbols-outlined" start size="small">hard_drive</v-icon>
                <v-icon v-if="getEnvValue(item, 'server') === 'required'" size="small" color="green">
                  check
                </v-icon>
                <v-icon
                  v-else-if="getEnvValue(item, 'server') === 'unsupported'"
                  size="small"
                  color="red"
                >
                  close
                </v-icon>
                <v-icon v-else size="small" color="orange"> question_mark </v-icon>
              </v-btn>
            </div>
          </div>
        </template>
      </InstanceManifestFileTree>
    </div>
    <div v-if="fileSide === 'server'" class="flex items-center gap-3 px-2 pb-2">
      <span v-if="!hasServerFiles" class="text-sm text-medium-emphasis">
        {{ t('server.exportStandaloneHint', { count: standaloneServerFiles.length }) }}
      </span>
      <v-spacer />
      <v-btn
        color="primary"
        variant="tonal"
        prepend-icon="folder_zip"
        :disabled="!standaloneServerFiles.length"
        :loading="exportingServerZip"
        @click="exportServerToZip"
      >
        {{ t('server.exportToZip') }}
      </v-btn>
      <v-btn
        color="primary"
        variant="tonal"
        prepend-icon="folder"
        :disabled="!standaloneServerFiles.length"
        :loading="exportingServerFolder"
        @click="exportServerToFolder"
      >
        {{ t('server.exportToFolder') }}
      </v-btn>
    </div>
  </SettingCard>

  <!-- Skipped Files Dialog -->
  <v-dialog
    v-model="skippedDialogShown"
    max-width="640"
    scrollable
    transition="dialog-transition"
  >
    <div
      class="surface-dialog-shell flex max-h-[85vh] flex-col overflow-hidden"
      style="color: rgb(var(--v-theme-on-surface))"
    >
      <!-- Header -->
      <div class="flex items-center px-6 pt-6 pb-3">
        <div class="flex items-center gap-3 flex-grow min-w-0">
          <div
            class="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style="background-color: rgba(var(--v-theme-warning), 0.12)"
          >
            <v-icon size="22" color="warning">warning</v-icon>
          </div>
          <div class="min-w-0">
            <div class="text-base font-bold tracking-tight text-[rgba(var(--v-theme-on-surface),0.9)]">
              {{ t('modpack.skippedFilesDialogTitle') }}
            </div>
            <div class="text-xs text-medium-emphasis">
              {{ t('modpack.skippedFilesDialogDescription', { count: skippedFilesList.length }) }}
            </div>
          </div>
        </div>
        <v-btn
          icon="close"
          variant="text"
          size="small"
          rounded="pill"
          @click="skippedDialogShown = false"
        />
      </div>

      <v-divider />

      <!-- Notice Banner -->
      <div class="mx-6 mt-4 p-3 rounded-lg flex items-start gap-3 text-xs bg-amber-500/10">
        <v-icon size="18" color="warning" class="mt-0.5 flex-shrink-0">info</v-icon>
        <div class="leading-relaxed">
          {{ t('modpack.skippedFilesNotice') }}
        </div>
      </div>

      <!-- File List -->
      <div class="visible-scroll flex flex-col gap-2 overflow-y-auto px-6 py-4 max-h-[50vh]">
        <div
          v-for="file of skippedFilesList"
          :key="file.path"
          class="flex items-center justify-between gap-3 rounded-lg px-4 py-3 border border-[var(--color-border)]"
          style="background-color: rgba(var(--v-theme-on-surface), 0.04)"
        >
          <div class="flex items-center gap-3 min-w-0 flex-grow">
            <div
              class="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
              style="background-color: rgba(var(--v-theme-surface-variant), 0.4)"
            >
              <v-icon size="18" color="warning">block</v-icon>
            </div>
            <div class="flex flex-col min-w-0">
              <span class="truncate text-sm font-semibold text-[rgba(var(--v-theme-on-surface),0.9)]">
                {{ file.path.split('/').pop() }}
              </span>
              <span class="truncate text-xs text-medium-emphasis font-mono">
                {{ file.path }}
              </span>
            </div>
          </div>

          <v-chip
            size="small"
            color="warning"
            variant="tonal"
            class="flex-shrink-0 text-xs font-medium"
          >
            {{ getSkippedReasonText(file.reason) }}
          </v-chip>
        </div>
      </div>

      <v-divider />

      <!-- Footer Buttons -->
      <div class="flex items-center justify-between px-6 py-4 gap-3">
        <v-btn
          v-if="exportedDestinationPath || modpackMetadata.exportDirectory"
          variant="tonal"
          color="primary"
          prepend-icon="folder_open"
          @click="onOpenExportFolder"
        >
          {{ t('modpack.openExportFolder') }}
        </v-btn>
        <v-spacer v-else />
        <v-btn
          color="primary"
          variant="elevated"
          @click="skippedDialogShown = false"
        >
          {{ t('modpack.closeDialog') }}
        </v-btn>
      </div>
    </div>
  </v-dialog>
</template>

<script lang="ts" setup>
import InstanceManifestFileTree from '@/components/InstanceManifestFileTree.vue'
import SettingItem from '@/components/SettingItem.vue'
import SettingCard from '@/components/SettingCard.vue'
import { useRefreshable, useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import {
  InstanceFileNode,
  provideFileNodes,
  useInstanceFileNodesFromLocal,
} from '@/composables/instanceFileNodeData'
import { useInstanceModpackMetadata } from '@/composables/instanceModpackMetadata'
import { kInstanceVersion } from '@/composables/instanceVersion'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { kModpackExport } from '@/composables/modpack'
import { useInstanceVersionServerInstall } from '@/composables/instanceVersionServerInstall'
import { kUserContext } from '@/composables/user'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { getModrinthModLoaders } from '@/util/modrinth'
import { kInstanceModsContext } from '@/composables/instanceMods'
import { getModSide } from '@/util/mod'
import {
  buildModpackExportFiles,
  buildStandaloneServerFolderFiles,
  getDefaultClientExportFiles,
} from '@/util/modpackExportFiles'
import { getModSides } from '@/util/modSides'
import { getExpectedSize } from '@/util/size'
import { syncRef } from '@vueuse/core'
import type { InstanceFile } from '@xmcl/instance'
import type { Project } from '@xmcl/modrinth'
import {
  ExportFileDirective,
  BaseServiceKey,
  InstanceIOServiceKey,
  InstanceManifestServiceKey,
  InstanceModsServiceKey,
  InstanceResourcePacksServiceKey,
  InstanceServiceKey,
  InstanceShaderPacksServiceKey,
  ModpackServiceKey,
} from '@xmcl/runtime-api'
import { useDialog } from '@/composables/dialog'
import { useNotifier } from '@/composables/notifier'
import { ModrinthProjectBindDialogKey, ModrinthProjectCreateDialogKey, ModrinthVersionPublishDialogKey, useModrinthProjectBindingBus } from '@/composables/modrinthProjectBinding'
import { kModrinthAuthenticatedAPI } from '@/composables/modrinthAuthenticatedAPI'

const { t } = useI18n()
const { notify } = useNotifier()
const { getInstanceManifest, getInstanceServerManifest } = useService(InstanceManifestServiceKey)
const { getInstanceModpackMetadata } = useService(InstanceServiceKey)
const { exportModpack, unbindModrinthProject } = useService(ModpackServiceKey)

const skippedDialogShown = ref(false)
const skippedFilesList = ref<Array<{ path: string; reason: string }>>([])
const exportedDestinationPath = ref('')

function getSkippedReasonText(reason: string) {
  if (!reason) return t('modpack.skippedReasonEperm')
  const r = reason.toLowerCase()
  if (r.includes('eperm') || r.includes('access denied') || r.includes('eacces')) {
    return t('modpack.skippedReasonEperm')
  }
  if (r.includes('ebusy')) {
    return t('modpack.skippedReasonEbusy')
  }
  if (r.includes('enoent') || r.includes('not exist') || r.includes('not found')) {
    return t('modpack.skippedReasonEnoent')
  }
  return reason
}

function onOpenExportFolder() {
  if (exportedDestinationPath.value) {
    showItemInDirectory(exportedDestinationPath.value)
  } else if (modpackMetadata.exportDirectory) {
    showItemInDirectory(modpackMetadata.exportDirectory)
  }
}

const { modpackMetadata, waitUntilReady, flushSave } = inject('modpackMetadata', () => useInstanceModpackMetadata(), true)
const cache = shallowReactive({
  selected: [] as string[],
  files: [] as InstanceFile[],
})
const serverCache = shallowReactive({ selected: [] as string[], files: [] as InstanceFile[] })
const defaultServerFileRoots = ['mods', 'config', 'defaultconfigs', 'kubejs', 'scripts', 'plugins']
const openAll = ref(false)
const fileSide = ref<'client' | 'server'>('client')
const activeSelection = computed({
  get: () => fileSide.value === 'client' ? cache.selected : serverCache.selected,
  set: (value: string[]) => {
    if (fileSide.value === 'client') cache.selected = value
    else serverCache.selected = value
  },
})
const activeFiles = computed(() => fileSide.value === 'client' ? cache.files : serverCache.files)
const selectedPaths = computed(() => new Set(activeSelection.value))
const filterText = ref('')
const { leaves } = provideFileNodes(
  useInstanceFileNodesFromLocal(
    computed(() =>
      activeFiles.value.filter((f) =>
        f.path.toLowerCase().includes((filterText.value || '').toLowerCase()),
      ),
    ),
  ),
)

const { instance, runtime } = injection(kInstance)
const { mods: instanceMods } = injection(kInstanceModsContext)
const modLoader = computed(() => runtime.value.forge ? 'forge' : runtime.value.fabricLoader ? 'fabric'
  : runtime.value.quiltLoader ? 'quilt' : runtime.value.neoForged ? 'neoforge' : '')
const { versionId } = injection(kInstanceVersion)
const scrollElement = ref<HTMLElement | null>(null)
const boundProjectId = computed(() => typeof modpackMetadata.modrinth.projectId === 'string' ? modpackMetadata.modrinth.projectId : (modpackMetadata.modrinth.projectId as Project | undefined)?.id || '')
const { show: showCreateProject, isShown: isCreateDialogShown } = useDialog(ModrinthProjectCreateDialogKey)
const { show: showBindProject, isShown: isBindDialogShown } = useDialog(ModrinthProjectBindDialogKey)
const { show: showPublishVersion } = useDialog(ModrinthVersionPublishDialogKey)
const { interact, userData } = injection(kModrinthAuthenticatedAPI)
const authenticatingAction = ref<'bind' | 'create'>()
const bindingProject = computed(() => authenticatingAction.value === 'bind' || isBindDialogShown.value)
const creatingProject = computed(() => authenticatingAction.value === 'create' || isCreateDialogShown.value)
const unbindingProject = ref(false)
const bindingBus = useModrinthProjectBindingBus()
const hasServerFiles = computed(() => serverCache.files.length > 0)

function getDefaultClientFiles(files: InstanceFile[]) {
  return getDefaultClientExportFiles(files)
}

function autoSelectServerCompatible() {
  const defaultFiles = getDefaultClientFiles(cache.files)
  cache.selected = defaultFiles.filter((filePath) => {
    if (
      filePath.startsWith('resourcepacks/') ||
      filePath.startsWith('shaderpacks/') ||
      filePath.startsWith('theme')
    ) {
      return false
    }
    const env = environments.value[filePath]
    if (env?.server === 'unsupported') return false
    return true
  })
}

function getDefaultServerFiles(files: InstanceFile[]) {
  return files
    .filter(file => defaultServerFileRoots.some(root => file.path.startsWith(`${root}/`)))
    .filter(file => !file.path.endsWith('.disabled'))
    .map(file => file.path)
}

function selectDefaultFiles() {
  activeSelection.value = fileSide.value === 'client'
    ? getDefaultClientFiles(cache.files)
    : getDefaultServerFiles(serverCache.files)
}

const allSelected = computed(() => {
  const current = activeSelection.value
  const files = activeFiles.value
  return files.length > 0 && current.length >= files.length
})

function toggleSelectAll() {
  if (allSelected.value) {
    activeSelection.value = []
  } else {
    activeSelection.value = activeFiles.value.map(f => f.path)
  }
}

const stopBindingBus = bindingBus.on((project) => {
  modpackMetadata.modrinth = { ...modpackMetadata.modrinth, projectId: project.id }
})
onUnmounted(stopBindingBus)

const environments = shallowRef<Record<string, { client: string; server: string }>>({})
watch(environments, (val) => {
  modpackMetadata.filesEnvironments = val
})

// loading
const { refreshMetadata: refreshMods } = useService(InstanceModsServiceKey)
const { refreshMetadata: refreshResourcePacks } = useService(InstanceResourcePacksServiceKey)
const { refreshMetadata: refreshShaderPacks } = useService(InstanceShaderPacksServiceKey)
const { refresh, refreshing } = useRefreshable(async () => {
  await waitUntilReady()
  const path = instance.value.path
  await refreshMods(path)
  await refreshResourcePacks(path)
  await refreshShaderPacks(path)
  const manifest = await getInstanceManifest({ path })
  const files = manifest.files
  let selected = [] as string[]
  if (modpackMetadata.emittedFiles && modpackMetadata.emittedFiles.length > 0) {
    selected = files
      .filter((file) => modpackMetadata.emittedFiles!.includes(file.path))
      .map((file) => file.path)
  } else {
    selected = getDefaultClientFiles(files)
  }
  nextTick().then(() => {
    cache.selected = selected
  })
  cache.files = files

  const selectedFiles = files.filter(
    (f) =>
      (f.path.startsWith('mods') ||
        f.path.startsWith('resourcepacks') ||
        f.path.startsWith('shaderpacks')) &&
      f.hashes.sha1,
  )

  if (
    modpackMetadata.filesEnvironments &&
    Object.keys(modpackMetadata.filesEnvironments).length > 0
  ) {
    const existed = Object.keys(modpackMetadata.filesEnvironments)

    const newToAdd = selectedFiles.filter((f) => !existed.includes(f.path))
    const toDelete = existed.filter((f) => !selectedFiles.find((file) => file.path === f))
    const newEnvs = { ...modpackMetadata.filesEnvironments }
    for (const del of toDelete) {
      delete newEnvs[del]
    }
    if (newToAdd.length > 0) {
      await updateEnvironments(newToAdd, newEnvs)
    }
    environments.value = newEnvs
  } else {
    const newEnv = { ...environments.value }
    await updateEnvironments(selectedFiles, newEnv)
    environments.value = newEnv
  }
})

const { refresh: refreshServer, refreshing: serverRefreshing } = useRefreshable(async () => {
  await waitUntilReady()
  const files = await getInstanceServerManifest({ path: instance.value.path })
  const selected = modpackMetadata.emittedServerFiles.length
    ? files.filter(file => modpackMetadata.emittedServerFiles.includes(file.path)).map(file => file.path)
    : getDefaultServerFiles(files)
  serverCache.files = files
  serverCache.selected = selected
})

async function updateEnvironments(
  files: InstanceFile[],
  envs: Record<string, { client: string; server: string }>,
) {
  const withHash = files.filter(
    (f) =>
      (f.path.startsWith('mods') ||
        f.path.startsWith('resourcepacks') ||
        f.path.startsWith('shaderpacks')) &&
      f.hashes.sha1,
  )
  const hashToSide = await getModSides(
    withHash.map((f_1) => ({ hash: f_1.hashes.sha1, modrinth: f_1.modrinth })),
    true,
  ).catch(() => ({}) as Record<string, { client: string; server: string }>)
  for (const file of files) {
    if (file.hashes.sha1) {
      const found = hashToSide[file.hashes.sha1]
      if (found) {
        envs[file.path] = found
        continue
      }
    }
    // Fallback to local JAR metadata via getModSide when Modrinth API has no match
    if (file.path.startsWith('mods/') && modLoader.value) {
      const localMod = instanceMods.value.find(
        (m) => (file.hashes.sha1 && m.hash === file.hashes.sha1) || `mods/${m.fileName}` === file.path,
      )
      if (localMod) {
        const side = getModSide(localMod, modLoader.value)
        if (side === 'CLIENT') {
          envs[file.path] = { client: 'required', server: 'unsupported' }
        } else if (side === 'SERVER') {
          envs[file.path] = { client: 'unsupported', server: 'required' }
        } else if (side === 'BOTH') {
          envs[file.path] = { client: 'required', server: 'required' }
        }
      }
    }
  }
}

onMounted(() => {
  refresh()
  refreshServer()
})

onBeforeUnmount(() => {
  void flushSave()
})

watch(() => serverCache.selected, (selected) => {
  modpackMetadata.emittedServerFiles = [...selected]
}, { deep: true })
watch(() => cache.selected, (selected) => {
  modpackMetadata.emittedFiles = [...selected]
}, { deep: true })

const totalSize = computed(() => {
  const existed = selectedPaths.value
  return leaves.value
    .filter((n) => existed.has(n.path))
    .filter((n) => !n?.curseforge && !n.data?.downloads /* || !canExport(n.data) */)
    .map((l) => l.size)
    .reduce((a, b) => a + b, 0)
})

const { exportInstanceAsServer } = useService(InstanceIOServiceKey)
const { showItemInDirectory } = useService(BaseServiceKey)
const { generateLaunchOptions } = injection(kInstanceLaunch)
const { userProfile } = injection(kUserContext)
const { install: installServer } = useInstanceVersionServerInstall()
const standaloneServerFiles = computed(() =>
  buildStandaloneServerFolderFiles(
    cache.files,
    cache.selected,
    serverCache.files,
    serverCache.selected,
    environments.value,
  ),
)

const { refresh: exportServerToZip, refreshing: exportingServerZip } = useRefreshable(async () => {
  await flushSave()
  try {
    const result = await exportModpack({
      instancePath: instance.value.path,
      gameVersion: instance.value.runtime.minecraft || versionId.value || '',
      name: instance.value.name,
      files: getExportFiles(),
      author: instance.value.author,
      version: modpackMetadata.modpackVersion,
      destinationDirectory: modpackMetadata.exportDirectory,
      emitOffline: false,
      emitCurseforge: false,
      emitServerPack: true,
      emitModrinth: false,
      emitPackwiz: false,
      strictModeInModrinth: false,
    })
    const destination = result?.curseforgeServer || ''
    if (destination) {
      exportedDestinationPath.value = destination
      showItemInDirectory(destination)
    }
    notify({
      level: 'success',
      title: t('modpack.exportSuccess'),
    })
  } catch (e: any) {
    console.error(e)
    notify({
      level: 'error',
      title: t('modpack.exportFailed'),
      body: e?.message || String(e),
    })
  }
})

const { refresh: exportServerToFolder, refreshing: exportingServerFolder } = useRefreshable(async () => {
  await flushSave()
  const { filePaths, canceled } = await windowController.showOpenDialog({
    title: t('server.export'),
    defaultPath: `${instance.value.name}-server`,
    properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled || !filePaths[0]) return
  const version = await installServer()
  await exportInstanceAsServer({
    output: { type: 'folder', path: filePaths[0] },
    options: await generateLaunchOptions(instance.value.path, userProfile.value, '', 'server', { version }, true),
    files: standaloneServerFiles.value,
  })
  showItemInDirectory(filePaths[0])
})

function isEnvToggleable(item: InstanceFileNode<any>) {
  if (item.children) return false
  return Boolean(
    item.curseforge ||
    item.modrinth ||
    item.path.startsWith('mods/') ||
    item.path.startsWith('resourcepacks/') ||
    item.path.startsWith('shaderpacks/'),
  )
}

function getEnvBadgeText(item: InstanceFileNode<any>) {
  const client = getEnvValue(item, 'client')
  const server = getEnvValue(item, 'server')
  if (client === 'unsupported' && server !== 'unsupported') return t('shared.server')
  if (server === 'unsupported' && client !== 'unsupported') return t('shared.client')
  if (client !== 'unsupported' && server !== 'unsupported') return `${t('shared.client')}/${t('shared.server')}`
  return '?'
}

function getEnvBadgeColor(item: InstanceFileNode<any>) {
  const client = getEnvValue(item, 'client')
  const server = getEnvValue(item, 'server')
  if (server === 'unsupported' && client !== 'unsupported') return 'orange'
  if (client === 'unsupported' || server !== 'unsupported') return 'primary'
  return undefined
}

function toggle(item: InstanceFileNode<any>, side: 'client' | 'server' = 'client') {
  const prev = environments.value[item.path] || { client: 'required', server: 'required' }
  const currentVal = prev[side] || 'required'
  const nextVal =
    currentVal === 'required'
      ? 'unsupported'
      : currentVal === 'unsupported'
        ? 'optional'
        : 'required'

  environments.value = {
    ...environments.value,
    [item.path]: {
      ...prev,
      [side]: nextVal,
    },
  }
}

function getEnvValue(item: InstanceFileNode<any>, side: 'client' | 'server' = 'client') {
  const env = environments.value[item.path] || { client: '', server: '' }
  return env[side] || 'required'
}

const getEnvText = (item: InstanceFileNode<any>, side: 'client' | 'server' = 'client') => {
  const prefix = side === 'client' ? t('shared.client') : t('shared.server')
  const val = getEnvValue(item, side)
  if (val === 'required') {
    return prefix + ': ' + t('modrinth.environments.required')
  } else if (val === 'optional') {
    return prefix + ': ' + t('modrinth.environments.optional')
  } else if (val === 'unsupported') {
    return prefix + ': ' + t('modrinth.environments.unsupported')
  }
  return prefix + ': ' + t('modrinth.environments.required')
}

function onSelectExportDirectory() {
  windowController
    .showOpenDialog({
      title: t('modpack.exportDirectory'),
      properties: ['openDirectory', 'createDirectory'],
    })
    .then(({ filePaths, canceled }) => {
      if (!canceled && filePaths.length > 0) {
        modpackMetadata.exportDirectory = filePaths[0]
      }
    })
}

function getExportFiles() {
  return buildModpackExportFiles(
    cache.files,
    cache.selected,
    serverCache.files,
    serverCache.selected,
    environments.value,
  )
}

function getPublishOptions() {
  return {
    instancePath: instance.value.path, gameVersion: instance.value.runtime.minecraft || versionId.value || '', loaders: getModrinthModLoaders(instance.value.runtime, false),
    name: instance.value.name, author: instance.value.author, currentVersion: modpackMetadata.modpackVersion,
    destinationDirectory: modpackMetadata.exportDirectory, strictMode: modpackMetadata.emitModrinthStrict,
    profile: modpackMetadata.modrinth.profile, versionType: modpackMetadata.modrinth.versionType, files: getExportFiles(),
  }
}

async function requireModrinthLogin(action: 'bind' | 'create') {
  if (userData.value) return true
  authenticatingAction.value = action
  try { await interact(); return !!userData.value } finally { authenticatingAction.value = undefined }
}
async function openBindDialog() { if (await requireModrinthLogin('bind')) showBindProject({ instancePath: instance.value.path }) }
async function openCreateDialog() { if (await requireModrinthLogin('create')) showCreateProject({ instancePath: instance.value.path, name: instance.value.name, summary: instance.value.description || '', hasServer: !!instance.value.server }) }
async function unbindProject() {
  unbindingProject.value = true
  try {
    await unbindModrinthProject(instance.value.path)
    modpackMetadata.modrinth = {
      ...modpackMetadata.modrinth,
      projectId: '',
      lastVersionId: '',
      lastPublishedAt: 0,
      lastPublishedFiles: [],
      pendingProjectStatus: undefined,
      artifacts: [],
    }
  } finally {
    unbindingProject.value = false
  }
}
function openPublishDialog(project: Project) {
  const options = getPublishOptions()
  const projectId = project?.id || boundProjectId.value
  if (projectId) {
    showPublishVersion({
      ...options,
      projectId,
      projectSlug: project?.slug || instance.value.name,
      onPublished: async () => {
        const metadata = await getInstanceModpackMetadata(instance.value.path)
        if (metadata) Object.assign(modpackMetadata, metadata)
      },
    })
  }
}

const { refresh: confirm } = useRefreshable(async () => {
  try {
    await flushSave()
    const path = instance.value.path
    const result = await exportModpack({
      instancePath: path,
      gameVersion: instance.value.runtime.minecraft || versionId.value || '',
      name: instance.value.name,
      files: getExportFiles(),
      author: instance.value.author,
      version: modpackMetadata.modpackVersion,
      destinationDirectory: modpackMetadata.exportDirectory,
      emitOffline: false,
      emitCurseforge: modpackMetadata.emitCurseforge,
      emitModrinth: modpackMetadata.emitModrinth,
      emitPackwiz: modpackMetadata.emitPackwiz,
      strictModeInModrinth: modpackMetadata.emitModrinthStrict,
    })
    modpackMetadata.emittedFiles = cache.selected
    const destination = result?.modrinth || result?.curseforge || result?.packwiz || result?.curseforgeServer || result?.offline || ''
    exportedDestinationPath.value = destination

    if (result?.skippedFiles && result.skippedFiles.length > 0) {
      skippedFilesList.value = result.skippedFiles
      skippedDialogShown.value = true
    } else {
      notify({
        level: 'success',
        title: t('modpack.exportSuccess'),
      })
    }
  } catch (e: any) {
    console.error(e)
    notify({
      level: 'error',
      title: t('modpack.exportFailed'),
      body: e?.message || String(e),
    })
  }
})

const { setExportHandler, setModrinthContext, loading } = injection(kModpackExport)
syncRef(loading, refreshing)
onMounted(() => {
  setExportHandler(() => {
    return confirm()
  })
  setModrinthContext({
    boundProjectId,
    bindingProject,
    creatingProject,
    unbindingProject,
    openBindDialog,
    openCreateDialog,
    openPublishDialog,
    unbindProject,
  })
})
onUnmounted(() => {
  setExportHandler(undefined)
  setModrinthContext(undefined)
})
</script>

<style scoped>
.flex {
  padding: 6px 8px !important;
}

.v-btn {
  margin: 0;
}

.modpack-files {
  height: 30rem;
  max-height: 30rem;
  padding: 0.4rem;
  margin-bottom: 1rem;
  isolation: isolate;
  contain: strict;
  overflow: auto;
  border-radius: 6px;
  background-color: rgba(255, 255, 255, 0.1);
}

.modpack-file-tabs {
  min-width: 230px;
}

.dark .modpack-files {
  background-color: rgba(0, 0, 0, 0.2);
}
</style>
