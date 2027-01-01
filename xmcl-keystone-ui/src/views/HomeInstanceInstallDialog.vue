<template>
  <v-dialog
    v-model="isShown"
    width="860"
    transition="dialog-transition"
    content-class="elevation-0"
    :persistent="updating"
  >
    <v-card class="flex max-h-[90vh] flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex shrink-0 items-center px-4 pt-4 pb-3">
        <div class="flex items-center gap-3 flex-grow">
          <div
            class="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style="background-color: rgba(var(--v-theme-primary), 0.12)"
          >
            <v-icon size="22" color="primary">system_update_alt</v-icon>
          </div>
          <div
            class="text-base font-bold tracking-tight"
            style="color: rgba(var(--v-theme-on-surface), 0.9)"
          >
            {{ t('instanceUpdate.title') }}
          </div>
        </div>
        <div v-if="!refreshing && upgrade" class="flex items-center gap-1.5 mr-3">
          <v-chip
            v-if="counts.add > 0"
            v-shared-tooltip.bottom="t('instanceUpdate.addFilesHint')"
            size="small"
            variant="tonal"
            color="success"
            class="font-semibold"
          >
            <v-icon start size="14">add</v-icon>
            +{{ counts.add }}
          </v-chip>
          <v-chip
            v-if="counts.backup > 0"
            v-shared-tooltip.bottom="t('instanceUpdate.backupFilesHint')"
            size="small"
            variant="tonal"
            color="warning"
            class="font-semibold"
            data-testid="install-backup-count"
          >
            <v-icon start size="14">restore_page</v-icon>
            ~{{ counts.backup }}
          </v-chip>
          <v-chip
            v-if="counts.remove > 0"
            v-shared-tooltip.bottom="t('instanceUpdate.removeFilesHint')"
            size="small"
            variant="tonal"
            color="error"
            class="font-semibold"
          >
            <v-icon start size="14">delete</v-icon>
            -{{ counts.remove }}
          </v-chip>
          <v-chip
            v-if="counts.keep > 0"
            v-shared-tooltip.bottom="t('instanceUpdate.keepFilesHint')"
            size="small"
            variant="tonal"
            color="info"
            class="font-semibold"
          >
            <v-icon start size="14">save</v-icon>
            {{ counts.keep }}
          </v-chip>
        </div>
        <v-btn icon="close" variant="text" size="small" rounded="pill" :disabled="updating" @click="cancel" />
      </div>

      <v-divider class="mx-4" />

      <v-skeleton-loader
        v-if="refreshing"
        class="!bg-transparent px-4 py-2"
        type="list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line"
      />
      <ErrorView :error="error" />

      <!-- Empty state: no upgrade data -->
      <div
        v-if="!upgrade && !refreshing && !error"
        class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 opacity-60"
      >
        <v-icon size="48" color="primary">inventory_2</v-icon>
        <div class="text-sm">{{ t('instanceUpdate.noFiles') }}</div>
      </div>

      <div
        v-if="upgrade && !refreshing"
        ref="scrollRef"
        class="visible-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden px-4 py-4"
      >
        <v-alert
          v-if="upgrade.incompatible && upgrade.incompatible.length > 0"
          type="warning"
          variant="tonal"
          density="compact"
          data-testid="install-incompatible-alert"
        >
          <div class="text-sm font-medium">
            {{
              t(
                'localCollection.incompatibleAlert',
                { count: upgrade.incompatible.length },
                upgrade.incompatible.length,
              )
            }}
          </div>
          <ul class="mt-1 ml-4 list-disc text-caption">
            <li v-for="p in upgrade.incompatible" :key="p.id">{{ p.name }}</li>
          </ul>
        </v-alert>

        <template v-if="upgrade && upgrade.edit && hasRuntimeSettings">
          <div class="flex items-center gap-2">
            <v-icon size="small" color="primary">tune</v-icon>
            <h3 class="text-base font-medium">{{ t('instanceUpdate.basic') }}</h3>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <v-text-field
              :model-value="getVersionString(oldRuntime.minecraft, runtime.minecraft)"
              persistent-hint
              label="Minecraft"
              readonly
              variant="outlined"
              density="compact"
              hide-details
            >
              <template #prepend-inner>
                <img :src="BuiltinImages.minecraft" width="28" />
              </template>
            </v-text-field>
            <v-text-field
              v-if="runtime.forge"
              :model-value="getVersionString(oldRuntime.forge, runtime.forge)"
              persistent-hint
              label="Forge"
              variant="outlined"
              readonly
              density="compact"
              hide-details
            >
              <template #prepend-inner>
                <img :src="BuiltinImages.forge" width="28" />
              </template>
            </v-text-field>
            <v-text-field
              v-if="runtime.neoForged"
              :model-value="getVersionString(oldRuntime.neoForged, runtime.neoForged)"
              persistent-hint
              label="NeoForge"
              variant="outlined"
              readonly
              density="compact"
              hide-details
            >
              <template #prepend-inner>
                <img :src="BuiltinImages.neoForged" width="28" />
              </template>
            </v-text-field>
            <v-text-field
              v-if="runtime.fabricLoader"
              :model-value="getVersionString(oldRuntime.fabricLoader, runtime.fabricLoader)"
              persistent-hint
              variant="outlined"
              readonly
              label="Fabric"
              density="compact"
              hide-details
            >
              <template #prepend-inner>
                <img :src="BuiltinImages.fabric" width="28" />
              </template>
            </v-text-field>
            <v-text-field
              v-if="runtime.quiltLoader"
              :model-value="getVersionString(oldRuntime.quiltLoader, runtime.quiltLoader)"
              persistent-hint
              variant="outlined"
              readonly
              label="Quilt"
              density="compact"
              hide-details
            >
              <template #prepend-inner>
                <img :src="BuiltinImages.quilt" width="28" />
              </template>
            </v-text-field>
            <v-text-field
              v-if="runtime.optifine"
              :model-value="getVersionString(oldRuntime.optifine, runtime.optifine)"
              persistent-hint
              variant="outlined"
              readonly
              label="OptiFine"
              density="compact"
              hide-details
            >
              <template #prepend-inner>
                <img :src="BuiltinImages.optifine" width="28" />
              </template>
            </v-text-field>
          </div>

          <InstanceVersionShiftAlert :old-runtime="oldRuntime" :runtime="shiftAlertRuntime" />

        </template>

        <div class="flex flex-col">
          <div class="flex items-center gap-2">
            <v-icon size="small" color="primary">folder_open</v-icon>
            <h3 class="text-base font-medium">{{ t('instanceUpdate.files') }}</h3>

            <div class="ml-2 flex items-center gap-1">
              <v-chip
                v-if="counts.add > 0"
                v-shared-tooltip.bottom="t('instanceUpdate.addFilesHint')"
                size="x-small"
                variant="tonal"
                color="success"
                label
              >
                <v-icon start size="x-small">add</v-icon>
                {{ counts.add }}
              </v-chip>
              <v-chip
                v-if="counts.backup > 0"
                v-shared-tooltip.bottom="t('instanceUpdate.backupFilesHint')"
                size="x-small"
                variant="tonal"
                color="warning"
                label
              >
                <v-icon start size="x-small">restore_page</v-icon>
                {{ counts.backup }}
              </v-chip>
              <v-chip
                v-if="counts.remove > 0"
                v-shared-tooltip.bottom="t('instanceUpdate.removeFilesHint')"
                size="x-small"
                variant="tonal"
                color="error"
                label
              >
                <v-icon start size="x-small">delete</v-icon>
                {{ counts.remove }}
              </v-chip>
              <v-chip
                v-if="counts.keep > 0"
                v-shared-tooltip.bottom="t('instanceUpdate.keepFilesHint')"
                size="x-small"
                variant="tonal"
                color="info"
                label
              >
                <v-icon start size="x-small">save</v-icon>
                {{ counts.keep }}
              </v-chip>
            </div>

            <v-spacer />

            <v-btn
              v-shared-tooltip.bottom="() => filterKeep ? t('instanceUpdate.showKeptFiles') : t('instanceUpdate.hideKeptFiles')"
              :icon="filterKeep ? 'visibility_off' : 'visibility'"
              class="z-1"
              size="small"
              variant="text"
              @click="filterKeep = !filterKeep"
            />
          </div>

          <div class="mt-1 text-caption text-medium-emphasis">
            {{ t('instanceUpdate.selectionHint') }}
          </div>
        </div>

        <v-checkbox
          v-if="clientDataPaths.length > 0"
          v-model="preserveClientData"
          density="compact"
          hide-details
          color="primary"
          class="my-0"
          data-testid="install-preserve-client-data"
          :label="t('instanceUpdate.preserveClientData', { count: clientDataPaths.length })"
        />

        <div
          v-if="fileNodes.length > 0"
          class="shrink-0 rounded-xl border border-[var(--color-border)] bg-surface-variant/15 p-2 overflow-hidden"
        >
          <InstanceManifestFileTree
            v-model="selected"
            :selectable="selectable"
            :multiple="false"
            :scroll-element="scrollRef"
          >
            <template #default="{ item }">
              <v-chip
                v-if="item.data"
                class="pointer-events-none"
                size="small"
                label
                variant="tonal"
                :color="cOperations[item.data.operation]"
              >
                <v-icon start size="small">
                  {{ iOperations[item.data.operation] }}
                </v-icon>
                {{ tOperations[item.data.operation] }}
              </v-chip>
              <div v-else-if="folderChips(item).length > 0" class="flex items-center gap-1">
                <v-chip
                  v-for="chip in folderChips(item)"
                  :key="chip.key"
                  v-shared-tooltip.bottom="t(chip.hint)"
                  size="x-small"
                  variant="tonal"
                  :color="chip.color"
                  label
                  class="font-semibold"
                >
                  <v-icon start size="x-small">{{ chip.icon }}</v-icon>
                  {{ chip.count }}
                </v-chip>
              </div>
            </template>
          </InstanceManifestFileTree>
        </div>

        <Hint
          v-if="fileNodes.length === 0 && counts.hidden > 0"
          class="min-h-60 static"
          icon="visibility_off"
          :text="
            t('instanceUpdate.summary', {
              add: counts.add,
              remove: counts.remove,
              keep: counts.keep,
            })
          "
        />

        <!-- Empty state: no file changes at all -->
        <div
          v-else-if="fileNodes.length === 0"
          class="flex flex-col items-center justify-center gap-3 py-12 opacity-60"
        >
          <v-icon size="40">check_circle</v-icon>
          <div class="text-sm">{{ t('instanceUpdate.noFiles') }}</div>
        </div>
      </div>

      <v-divider class="mx-4" />

      <div class="flex shrink-0 items-center px-4 py-4">
        <v-spacer />
        <v-btn
          data-testid="install-instance-confirm"
          color="primary"
          variant="flat"
          size="large"
          rounded="pill"
          class="font-semibold px-6"
          :loading="refreshing || updating"
          :disabled="!upgrade || updating"
          prepend-icon="file_download"
          @click="onConfirmClick"
        >
          {{ t('instanceUpdate.update') }}
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import ErrorView from '@/components/ErrorView.vue'
import Hint from '@/components/Hint.vue'
import InstanceManifestFileTree from '@/components/InstanceManifestFileTree.vue'
import InstanceVersionShiftAlert from '@/components/InstanceVersionShiftAlert.vue'
import { useService } from '@/composables'
import { useInstanceRequest } from '@/composables/instanceRequest'
import { kInstance } from '@/composables/instance'
import { InstanceFileNode, provideFileNodes } from '@/composables/instanceFileNodeData'
import { InstanceInstallDialog, InstanceInstallOptions } from '@/composables/instanceUpdate'
import { mergeRuntimePatch } from '@/composables/modLoaderUpgrade'
import { instanceModpackVersionBus } from '@/composables/modpackVersionSuffix'
import { kInstanceVersionInstall } from '@/composables/instanceVersionInstall'
import { kInstances } from '@/composables/instances'
import { kJavaContext } from '@/composables/java'
import { useVuetifyColor } from '@/composables/vuetify'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { basename } from '@/util/basename'
import { getFTBTemplateAndFile } from '@/util/ftb'
import { injection } from '@/util/inject'
import { generateUUID } from '@/util/uuid'
import { isClientDataPath, mergeInstanceInstallManifest, type EditInstanceOptions, type InstanceUpstream } from '@xmcl/instance'
import {
  InstallInstanceOptions,
  InstanceFileUpdate,
  InstanceInstallServiceKey,
  InstanceModpackMetadataSchema,
  InstanceServiceKey,
  ModpackServiceKey,
  serverPackTarget,
  waitModpackFiles,
} from '@xmcl/runtime-api'
import { useDialog } from '../composables/dialog'
import { BuiltinImages } from '../constant'

const selected = ref([] as string[])
const preserveClientData = ref(true)
const search = ref('')
// Server in-place updates report no progress of their own, so the confirmation
// window stays open and busy until updateServerInstance settles instead of
// closing eagerly and leaving the user with no feedback.
const updating = ref(false)
// Use shallowRef so the underlying installation payload (which is sent over
// Electron IPC and must be structured-cloneable) is not wrapped in a deep
// reactive Proxy. A reactive Proxy throws "An object could not be cloned"
// when passed through IPC.
const upgrade = shallowRef(undefined as undefined | UpgradeValueType)

// ref for virtual scrolling
const scrollRef = ref<HTMLElement | null>(null)

const clientDataPaths = computed(() => {
  const delta = upgrade.value?.delta
  if (!delta) return []
  return delta
    .filter(
      (f) =>
        isClientDataPath(f.file.path) &&
        (f.operation === 'backup-add' ||
          f.operation === 'backup-remove' ||
          f.operation === 'add' ||
          f.operation === 'remove'),
    )
    .map((f) => f.file.path)
})

watch(preserveClientData, (preserve) => {
  const protectedPaths = new Set(clientDataPaths.value)
  if (protectedPaths.size === 0) return
  if (preserve) {
    selected.value = selected.value.filter((p) => !protectedPaths.has(p))
  } else {
    const current = new Set(selected.value)
    for (const p of protectedPaths) current.add(p)
    selected.value = [...current]
  }
})

const { pending: refreshing, run: preview, invalidate } = useInstanceRequest()
const error = shallowRef<unknown>()
function acceptPreview(param: InstanceInstallOptions, upgradeValue: UpgradeValueType) {
  const updateDelta = upgradeValue.delta
  upgrade.value = upgradeValue
  if (selectable.value) {
    const selectedSet = new Set(upgradeValue.installation.files.map((f) => f.path))
    // Server updates diff against the recorded emitted manifest: pristine
    // removals are pre-selected (the pack no longer ships them, e.g. configs
    // that must regenerate), user-edited ones (backup-remove) are not.
    if ('oldFiles' in upgradeValue.installation && param.type !== 'server-pack') {
      for (const f of upgradeValue.installation.oldFiles) selectedSet.add(f.path)
    }
    for (const u of updateDelta) {
      if (u.operation === 'remove' || (u.operation === 'backup-remove' && param.type !== 'server-pack')) {
        selectedSet.add(u.file.path)
      }
    }
    const protectedSet = preserveClientData.value
      ? new Set(clientDataPaths.value)
      : new Set<string>()
    selected.value =
      protectedSet.size > 0
        ? [...selectedSet].filter((p) => !protectedSet.has(p))
        : [...selectedSet]
  }
}

const { openModpack, previewServerPackUpdate, updateServerInstance } = useService(ModpackServiceKey)
const {
  applyInstanceInstallManifest,
  getInstanceInstallManifest,
  installInstanceFiles,
  previewInstanceFiles,
  setInstanceInstallManifest,
} = useService(InstanceInstallServiceKey)
const { getInstanceModpackMetadata, setInstanceModpackMetadata } = useService(InstanceServiceKey)

const { edit, instances } = injection(kInstances)
const { getInstanceLock, getInstallInstruction, handleInstallInstruction } =
  injection(kInstanceVersionInstall)
const { t } = useI18n()

type UpgradeValueType = {
  edit?: EditInstanceOptions
  installation: InstallInstanceOptions
  delta: InstanceFileUpdate[]
  /**
   * Server in-place update context: confirm applies the window's selection
   * through updateServerInstance instead of the install-manifest flow.
   */
  serverUpdate?: Extract<InstanceInstallOptions, { type: 'server-pack' }>
  packManifestVersion?: string
  incompatible?: Array<{ id: string; name: string }>
}

const tOperations = computed(
  () =>
    ({
      add: t('instanceFileOperation.add'),
      remove: t('instanceFileOperation.remove'),
      keep: t('instanceFileOperation.keep'),
      'backup-add': t('instanceFileOperation.backup-add'),
      'backup-remove': t('instanceFileOperation.backup-remove'),
    }) as Record<string, string>,
)

const { getColorCode } = useVuetifyColor()
const runtime = computed(() => upgrade.value?.edit?.runtime || ({} as Record<string, string>))
// The Setting Update block only renders version/loader fields (and the shift
// alert reads the same patch); without any of them -- e.g. server-pack updates,
// which never patch the runtime -- the section degenerates to a lone static
// Minecraft label, so hide it entirely.
const RUNTIME_SETTING_KEYS = ['minecraft', 'forge', 'neoForged', 'fabricLoader', 'quiltLoader', 'optifine'] as const
const hasRuntimeSettings = computed(() => RUNTIME_SETTING_KEYS.some((key) => runtime.value[key]))

const getVersionString = (oldVersion?: string, newVersion?: string) => {
  // No runtime patch in the edit payload (e.g. server pack updates): show
  // the current version alone instead of an "-> undefined" shift.
  if (newVersion === undefined) return oldVersion
  return oldVersion !== newVersion ? `${oldVersion} -> ${newVersion}` : newVersion
}

const cOperations = {
  add: 'success',
  remove: 'error',
  keep: 'info',
  // Both backup operations share the header's amber backup color: the theme
  // palette has no darken/lighten shades, and the row chips should sum up to
  // the header counts (add/backup/remove/keep).
  'backup-add': 'warning',
  'backup-remove': 'warning',
} as Record<string, string>

const iOperations = {
  add: 'add',
  remove: 'delete',
  keep: 'save',
  'backup-add': 'restore_page',
  'backup-remove': 'restore_page',
} as Record<string, string>

// Folder rows aggregate the changes underneath them, so a collapsed tree still
// shows which folders carry adds, backups or removals. Kept files are not
// changes, so they never contribute a folder chip.
const folderChipSpecs = [
  { key: 'add', color: 'success', icon: 'add', hint: 'instanceUpdate.addFilesHint' },
  { key: 'backup', color: 'warning', icon: 'restore_page', hint: 'instanceUpdate.backupFilesHint' },
  { key: 'remove', color: 'error', icon: 'delete', hint: 'instanceUpdate.removeFilesHint' },
] as const

const folderCounts = computed(() => {
  const delta = upgrade.value?.delta
  const result = new Map<string, Record<string, number>>()
  if (!delta) return result
  for (const u of delta) {
    const op = u.operation
    if (op === 'keep') continue
    const group = op === 'backup-add' || op === 'backup-remove' ? 'backup' : op
    const parts = u.file.path.split('/')
    for (let i = 1; i < parts.length; i++) {
      const folder = parts.slice(0, i).join('/')
      let entry = result.get(folder)
      if (!entry) {
        entry = { add: 0, backup: 0, remove: 0 }
        result.set(folder, entry)
      }
      entry[group]++
    }
  }
  return result
})

const folderChips = (node: InstanceFileNode<any>) => {
  const counts = folderCounts.value.get(node.path)
  if (!counts) return []
  return folderChipSpecs.filter((spec) => counts[spec.key] > 0).map((spec) => ({ ...spec, count: counts[spec.key] }))
}

type FileOperationNode = InstanceFileNode<{ operation: InstanceFileUpdate['operation'] }>

function getFileNode(f: InstanceFileUpdate): FileOperationNode {
  return {
    name: basename(f.file.path, '/'),
    path: f.file.path,
    size: f.file.size ?? 0,
    style: {
      textDecorationLine:
        f.operation === 'remove' || f.operation === 'backup-remove' ? 'line-through' : '',
      color: f.operation !== 'keep' ? getColorCode(cOperations[f.operation]) : '',
    },
    data: {
      operation: f.operation,
    },
    modrinth: !!f.file.modrinth,
    curseforge: !!f.file.curseforge,
    children: undefined,
  }
}

const filterKeep = ref(false)

const fileNodes = shallowRef([] as FileOperationNode[])
const counts = shallowRef({ add: 0, remove: 0, keep: 0, backup: 0, hidden: 0 })
watch(
  [upgrade, filterKeep],
  ([newVal, keep]) => {
    if (!newVal?.delta) {
      fileNodes.value = []
      return
    }
    const delta = newVal.delta
    const nodes = delta.map(getFileNode)
    const filtered = nodes.filter((n) => (n.data?.operation === 'keep' ? !keep : true))

    counts.value = nodes.reduce(
      (acc, n) => {
        const op = n.data?.operation
        if (op === 'backup-add' || op === 'backup-remove') {
          acc.backup++
        } else if (op) {
          acc[op]++
        }
        return acc
      },
      { add: 0, remove: 0, keep: 0, backup: 0, hidden: nodes.length - filtered.length },
    )

    fileNodes.value = filtered
  },
  { immediate: true },
)
const { nodes: fileTreeNodes } = provideFileNodes(fileNodes)

// Folder rows carry the same operation colors as file rows: the severest
// operation inside wins (remove > backup > add); folders that only keep
// files stay neutral. Painted after the tree rebuilds so the flattened
// rows pick the style up in the same flush.
watch(fileTreeNodes, (nodes) => {
  const walk = (list: InstanceFileNode<any>[]) => {
    for (const node of list) {
      if (!node.children) continue
      const counts = folderCounts.value.get(node.path)
      const op =
        counts && counts.remove > 0
          ? 'remove'
          : counts && counts.backup > 0
            ? 'backup-add'
            : counts && counts.add > 0
              ? 'add'
              : undefined
      node.style = op ? { color: getColorCode(cOperations[op]) } : {}
      walk(node.children)
    }
  }
  walk(nodes)
})

const { instance: currentInstance, runtime: currentRuntime, path: instancePath } = injection(kInstance)
function matchesTarget(param: NonNullable<UpgradeValueType['serverUpdate']>) {
  return !!param.expectedTarget && param.instancePath === instancePath.value && serverPackTarget(currentInstance.value) === param.expectedTarget
}
const targetInstancePath = computed(() => upgrade.value?.installation.path || instancePath.value)
const oldRuntime = computed(() => {
  const target = instances.value.find((i) => i.path === targetInstancePath.value)
  return target?.runtime ?? currentRuntime.value
})

const { all: javas } = injection(kJavaContext)

async function getUpgradeValueFromParam(
  param: InstanceInstallOptions,
): Promise<Omit<UpgradeValueType, 'delta'> & { delta?: InstanceFileUpdate[] }> {
  if (param.type === 'server-pack') {
    const plan = await previewServerPackUpdate(param.archive, param.instancePath, {
      expectedTarget: param.expectedTarget,
      modrinth: param.modrinth,
    })
    return markRaw({
      installation: {
        path: param.instancePath,
        oldFiles: plan.oldFiles,
        files: plan.files,
      },
      delta: plan.delta,
      serverUpdate: param,
    })
  }
  if (param.type === 'ftb') {
    const oldManifest = param.oldManifest
    const newManifest = param.newManifest
    // FTB
    const [config, newVersionFiles] = getFTBTemplateAndFile(newManifest, javas.value)
    const [_, oldVersionFiles] = getFTBTemplateAndFile(oldManifest, javas.value)
    return markRaw({
      edit: config,
      installation: {
        path: instancePath.value,
        oldFiles: oldVersionFiles,
        files: newVersionFiles,
        upstream: param.upstream,
      },
    })
  }

  if (param.type === 'upstream') {
    const instancePath = param.instancePath
    const modpack = param.modpack

    const state = await openModpack(modpack)
    // Files are populated asynchronously after `openModpack` resolves. Reading
    // `state.files` directly returns an empty list on the first open (right
    // after the zip download), which makes the preview mark every existing
    // instance file for removal. Wait until the files are ready.
    const files = await waitModpackFiles(state)
    const config = state.config

    return markRaw({
      packManifestVersion: state.manifestVersion,
      edit: config,
      installation: {
        path: instancePath,
        files: files,
        upstream: param.upstream,
      },
    })
  }

  if (param.type === 'local-modpack') {
    const targetPath = param.instancePath || instancePath.value
    const state = await openModpack(param.modpack)
    const files = await waitModpackFiles(state)
    const config = state.config
    const existingTarget = instances.value.find((i) => i.path === targetPath)
    const resolvedUpstream: InstanceUpstream =
      param.upstream ??
      config?.upstream ??
      (existingTarget?.upstream?.type === 'local-modpack'
        ? {
            ...existingTarget.upstream,
            name: config?.name || existingTarget.upstream.name,
          }
        : {
            type: 'local-modpack',
            id: generateUUID(),
            name: config?.name || existingTarget?.name,
          })

    return markRaw({
      packManifestVersion: state.manifestVersion,
      edit: {
        ...config,
        upstream: resolvedUpstream,
      },
      installation: {
        path: targetPath,
        files,
        upstream: resolvedUpstream,
        allowUpstreamSwitch: true,
      },
    })
  }

  if (param.type === 'xmcl-profile') {
    return markRaw({
      edit: {
        runtime: param.runtime,
        upstream: param.upstream,
      },
      installation: {
        path: param.instancePath,
        files: param.files,
        upstream: param.upstream,
      },
    })
  }

  const pending = await getInstanceInstallManifest(instancePath.value)
  const manifest = mergeInstanceInstallManifest(pending, {
    oldFiles: param.oldFiles,
    files: param.files,
  })
  return markRaw({
    edit: param.runtime ? { runtime: mergeRuntimePatch(oldRuntime.value, param.runtime) } : undefined,
    installation: {
      path: instancePath.value,
      oldFiles: manifest.oldFiles,
      files: manifest.files,
      id: param.id,
    },
    incompatible: param.incompatible,
  })
}

const selectable = computed(() => {
  const upgradeValue = upgrade.value
  const install = upgradeValue?.installation
  // if (install && 'upstream' in upgradeValue.installation) {
  //   return false
  // }
  return true
})

// Without a runtime patch in the edit payload there is no "new" runtime to
// compare against; comparing the target instance to itself keeps the shift
// alert silent instead of claiming every loader was removed. Server pack
// updates never patch the instance runtime, so they hit this path.
const shiftAlertRuntime = computed(() => upgrade.value?.edit?.runtime ?? oldRuntime.value)

const confirm = async () => {
  const up = upgrade.value
  if (!up) {
    return
  }
  const { edit: instance, installation } = up
  const selectedPath = selected.value
  const path = up.serverUpdate ? up.serverUpdate.instancePath : installation.path || instancePath.value
  if (up.serverUpdate) {
    if (parameter.value !== up.serverUpdate || !matchesTarget(up.serverUpdate)) return
  } else {
    isShown.value = false
  }
  try {
    if (up.serverUpdate) {
      // Server in-place update: the selection maps to removals to delete
      // (pristine candidates pre-selected, edited ones opt-in) and pack
      // entries to skip; anything outside the recorded manifest stays.
      const selectedSet = new Set(selectedPath)
      const removePaths = up.delta
        .filter((u) => (u.operation === 'remove' || u.operation === 'backup-remove') && selectedSet.has(u.file.path))
        .map((u) => u.file.path)
      const excludePaths = up.delta
        .filter((u) => (u.operation === 'add' || u.operation === 'backup-add') && !selectedSet.has(u.file.path))
        .map((u) => u.file.path)
      await updateServerInstance(up.serverUpdate.archive, path, {
        expectedTarget: up.serverUpdate.expectedTarget,
        version: up.serverUpdate.version,
        modrinth: up.serverUpdate.modrinth,
        removePaths,
        excludePaths,
      })
      // A selection change after confirm cannot redirect bookkeeping to another server.
      // The runtime already recorded the server files; don't run client metadata edits.
      if (serverPackTarget(instances.value.find(i => i.path === path)) !== up.serverUpdate.expectedTarget) return
      await edit({ instancePath: path, upstream: up.serverUpdate.upstream })
      instanceModpackVersionBus.emit(path)
      return
    } else {
      if (selectable.value) {
        const selectedSet = new Set(selectedPath)
        if ('oldFiles' in installation) {
          installation.oldFiles = installation.oldFiles.filter((f) => selectedSet.has(f.path))
          installation.files = installation.files.filter((f) => selectedSet.has(f.path))
        } else {
          const excludePaths = up.delta
            .filter((u) => u.operation !== 'keep' && !selectedSet.has(u.file.path))
            .map((u) => u.file.path)
          if (excludePaths.length > 0) {
            installation.excludePaths = excludePaths
          }
        }
      }
      if ('oldFiles' in installation) {
        await setInstanceInstallManifest(installation)
        await applyInstanceInstallManifest(installation.path, installation.id)
      } else {
        await installInstanceFiles(installation)
      }
    }
  } catch (e) {
    Object.assign(e as any, {
      instanceInstallErrorId: installation.id,
    })
    throw e
  }
  // This dialog installs the new pack files directly, bypassing
  // importModpack's version recording; refresh the recorded pack version
  // from the source manifest so the " - version" suffix follows updates.
  const manifestVersion = up.packManifestVersion
  if (manifestVersion) {
    try {
      const metadata = await getInstanceModpackMetadata(path)
      if (metadata?.modpackVersion !== manifestVersion) {
        await setInstanceModpackMetadata(path, {
          ...(metadata ?? InstanceModpackMetadataSchema.parse({ version: 0 })),
          modpackVersion: manifestVersion,
        })
        instanceModpackVersionBus.emit(path)
      }
    } catch {
      // Non-critical — the suffix catches up on the next refresh.
    }
  }
  // Update emittedFiles in modpack-metadata.json to reflect file changes
  try {
    const metadata = await getInstanceModpackMetadata(path)
    if (metadata && metadata.emittedFiles && metadata.emittedFiles.length > 0) {
      const delta = up.delta
      const removedPaths = new Set(
        delta
          .filter((f) => f.operation === 'remove' || f.operation === 'backup-remove')
          .map((f) => f.file.path),
      )
      const addedPaths = delta
        .filter((f) => f.operation === 'add' || f.operation === 'backup-add')
        .map((f) => f.file.path)
      const updated = metadata.emittedFiles.filter((p) => !removedPaths.has(p))
      for (const p of addedPaths) {
        if (!updated.includes(p)) {
          updated.push(p)
        }
      }
      metadata.emittedFiles = updated
      await setInstanceModpackMetadata(path, metadata)
    }
  } catch {
    // Non-critical — don't block the upgrade
  }
  if (instance) {
    const prevRuntime = { ...oldRuntime.value }
    const runtimeUpdate = instance.runtime
      ? {
          minecraft: instance.runtime.minecraft || prevRuntime.minecraft,
          forge: instance.runtime.forge ?? '',
          fabricLoader: instance.runtime.fabricLoader ?? '',
          quiltLoader: instance.runtime.quiltLoader ?? '',
          neoForged: instance.runtime.neoForged ?? '',
          optifine: instance.runtime.optifine ?? '',
          labyMod: instance.runtime.labyMod ?? '',
        }
      : undefined
    await edit({
      instancePath: path,
      runtime: runtimeUpdate,
      upstream: instance.upstream,
    })
    if (
      runtimeUpdate &&
      (runtimeUpdate.minecraft !== prevRuntime.minecraft ||
        runtimeUpdate.forge !== prevRuntime.forge ||
        runtimeUpdate.fabricLoader !== prevRuntime.fabricLoader ||
        runtimeUpdate.quiltLoader !== prevRuntime.quiltLoader ||
        runtimeUpdate.neoForged !== prevRuntime.neoForged ||
        runtimeUpdate.optifine !== prevRuntime.optifine ||
        runtimeUpdate.labyMod !== prevRuntime.labyMod)
    ) {
      const versionLock = getInstanceLock(path)
      void versionLock
        .runExclusive(async () => {
          const instruction = await getInstallInstruction(
            path,
            runtimeUpdate,
            '',
            undefined,
            javas.value,
          )
          await handleInstallInstruction(instruction)
        })
        .catch(() => undefined)
    }
  }
}

async function onConfirmClick() {
  if (refreshing.value || updating.value) return
  const submitted = upgrade.value
  if (!submitted?.serverUpdate) {
    await confirm()
    return
  }
  updating.value = true
  try {
    await confirm()
  } finally {
    updating.value = false
    if (upgrade.value === submitted) isShown.value = false
  }
}

function cancel() {
  if (!updating.value) isShown.value = false
}

// Observe the parameter itself: closing and reopening in one tick can leave
// isShown unchanged while the download and the target are both different.
const { isShown, parameter } = useDialog(InstanceInstallDialog)
watch(parameter, (param) => {
  invalidate()
  upgrade.value = undefined
  selected.value = []
  error.value = undefined
  if (!param) return
  if (param.type === 'server-pack' && !matchesTarget(param)) {
    cancel()
    return
  }
  preserveClientData.value = true
  void preview(async () => {
    const value = await getUpgradeValueFromParam(param)
    const delta = value.delta ?? await previewInstanceFiles(value.installation)
    return { ...value, delta }
  }, (value) => {
    if (param.type === 'server-pack' && !matchesTarget(param)) return cancel()
    acceptPreview(param, value)
  }, (e) => { error.value = e })
}, { immediate: true, flush: 'sync' })
watch(instancePath, () => {
  if (parameter.value?.type === 'server-pack') cancel()
}, { flush: 'sync' })
</script>
