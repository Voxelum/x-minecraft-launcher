<template>
  <v-dialog
    v-model="isShown"
    data-testid="add-instance-dialog"
    width="900"
    transition="dialog-transition"
    content-class="elevation-0"
  >
    <div class="surface-dialog-shell flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex items-center px-4 py-4">
        <div class="flex items-center gap-3 flex-grow">
          <div
            class="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 border border-primary/25"
            style="background-color: rgba(var(--v-theme-primary), 0.12)"
          >
            <v-icon size="22" color="primary">add</v-icon>
          </div>

          <div
            class="text-base font-bold tracking-tight"
            style="color: rgba(var(--v-theme-on-surface), 0.9)"
          >
            <template v-if="steps[step - 1] === 'config'">
              {{ t('instances.add') }}
            </template>

            <template v-if="steps[step - 1] === 'server'">
              {{ t('AppAddInstanceDialog.serverTitle') }}
            </template>

            <template v-if="steps[step - 1] === 'serverConfig'">
              {{ t('instances.createServer') }}
            </template>
          </div>
        </div>

        <div class="add-instance-header-actions flex items-center gap-3">
          <v-btn-toggle
            v-if="
              creationTab === 'client' &&
              steps[step - 1] === 'config' &&
              hasMinecraftLicense &&
              bedrockSupported
            "
            data-testid="add-instance-edition"
            :model-value="creation.data.edition"
            mandatory
            color="primary"
            variant="outlined"
            rounded="pill"
            density="compact"
            divided
            @update:model-value="onEditionChange"
          >
            <v-btn
              data-testid="add-instance-edition-java"
              value="java"
              size="small"
              :disabled="loading"
            >
              <v-icon start size="16">code</v-icon>
              {{ t('instances.editionJava') }}
            </v-btn>

            <v-btn
              data-testid="add-instance-edition-bedrock"
              value="bedrock"
              size="small"
              :disabled="loading || !bedrockSupported"
            >
              <v-icon start size="16">view_in_ar</v-icon>
              {{ t('instances.editionBedrock') }}
            </v-btn>
          </v-btn-toggle>

          <v-btn
            v-if="creationTab === 'client'"
            color="primary"
            variant="tonal"
            rounded="pill"
            size="small"
            @click="onMigrateFromOther"
          >
            <v-icon start size="16">local_shipping</v-icon>
            {{ t('setting.migrateFromOther') }}
          </v-btn>

          <v-btn-toggle
            data-testid="add-instance-creation-tab"
            :model-value="creationTab"
            mandatory
            color="primary"
            variant="outlined"
            rounded="pill"
            divided
            @update:model-value="onCreationTabChange"
          >
            <v-btn
              data-testid="add-instance-creation-tab-client"
              value="client"
              size="small"
              :disabled="loading"
            >
              <v-icon start size="16">sports_esports</v-icon>
              {{ t('instances.tabClient') }}
            </v-btn>
            <v-btn
              data-testid="add-instance-creation-tab-server"
              value="server"
              size="small"
              :disabled="loading"
            >
              <v-icon start size="16">dns</v-icon>
              {{ t('instances.tabServer') }}
            </v-btn>
          </v-btn-toggle>
        </div>
      </div>

      <v-divider class="mx-4" />

      <div
        v-if="steps[step - 1] === 'config' && creation.data.edition === 'bedrock'"
        class="px-4 pt-3 text-caption"
        style="color: rgba(var(--v-theme-on-surface), 0.6)"
      >
        {{ t('instances.editionBedrockHint') }}
      </div>

      <v-alert
        v-if="canUpdateExisting"
        type="info"
        variant="tonal"
        density="compact"
        rounded="lg"
        class="mx-4 mt-4"
        data-testid="add-instance-update-existing-alert"
      >
        <div class="flex items-center gap-3 flex-wrap">
          <span class="flex-grow">
            {{
              existingInstance
                ? t('modpackUpdateOrCreate.description', { name: existingInstance.name })
                : t('modpackUpdateOrCreate.pickTarget')
            }}
          </span>

          <v-select
            v-if="javaInstances.length > 0 && modpackFilePath"
            v-model="selectedTargetInstancePath"
            :items="javaInstances"
            item-title="name"
            item-value="path"
            :placeholder="t('modpackUpdateOrCreate.selectInstance')"
            density="compact"
            variant="outlined"
            hide-details
            class="min-w-44 max-w-60"
            data-testid="add-instance-update-target-select"
          />

          <v-btn
            color="primary"
            variant="tonal"
            rounded="pill"
            size="small"
            :loading="loading"
            :disabled="!selectedTargetInstancePath"
            data-testid="add-instance-update-existing-btn"
            @click="onUpdateExisting"
          >
            <v-icon start size="16">update</v-icon>
            {{ t('modpackUpdateOrCreate.update') }}
          </v-btn>
        </div>
      </v-alert>

      <v-window v-model="step" class="visible-scroll overflow-y-auto">
        <v-window-item v-for="(tStep, i) in steps" :key="tStep" class="max-h-[70vh]" :value="i + 1">
          <StepConfig v-if="tStep === 'config'" :loading="loading" v-model:valid="valid">
            <!-- TODO: rethink how to integrate collections into the Add Instance flow.
            <template #collection>
              <div v-if="localCollectionOptions.length > 0" class="mb-4">
                <v-select
                  v-model="selectedCollectionId"
                  :items="localCollectionOptions"
                  item-title="title"
                  item-value="value"
                  :label="t('localCollection.title')"
                  :hint="t('localCollection.installAllHint')"
                  persistent-hint
                  clearable
                  density="comfortable"
                  variant="outlined"
                  prepend-inner-icon="bookmarks"
                  data-testid="add-instance-collection"
                />
              </div>
            </template>
            -->
          </StepConfig>
          <StepServer v-if="tStep === 'server'" v-model:valid="valid" />
          <StepServerCreate v-if="tStep === 'serverConfig'" v-model:valid="valid" />
        </v-window-item>
      </v-window>

      <v-divider class="mx-4" />

      <StepperFooter
        class="px-4 pb-4 pt-4"
        :disabled="!valid || loading || !creation.canCreate.value"
        :creating="loading"
        :next="step !== steps.length"
        :create="step === steps.length"
        cancel
        @create="onCreate"
        @next="next"
        @quit="quit"
      >
        <div
          v-if="creationTab === 'client' && (type === 'template' || type === 'manual' || !type)"
          class="flex justify-end"
        >
          <v-menu
            location="top end"
            :offset="10"
            transition="slide-y-reverse-transition"
            content-class="dialog-themed-menu"
          >
            <template #activator="{ props }">
              <v-btn
                data-testid="add-instance-import"
                v-bind="props"
                :loading="loading"
                variant="tonal"
                color="primary"
                rounded="pill"
              >
                <v-icon start> folder_zip </v-icon>
                {{ t('importModpack.name') }}
                <v-icon end> arrow_drop_down </v-icon>
              </v-btn>
            </template>

            <v-list>
              <v-list-item
                data-testid="add-instance-import-file"
                :title="t('userSkin.localFile')"
                :subtitle="t('importModpack.fromFileSubtitle')"
                prepend-icon="folder_zip"
                @click="onImportModpack"
              />

              <v-list-item
                data-testid="add-instance-import-url"
                :title="t('importModpack.fromUrl')"
                :subtitle="t('importModpack.fromUrlSubtitle')"
                prepend-icon="link"
                @click="openUrlDialog"
              />
            </v-list>
          </v-menu>
        </div>

        <div v-if="creationTab === 'server'" class="flex justify-end">
          <v-menu
            location="top end"
            :offset="10"
            transition="slide-y-reverse-transition"
            content-class="dialog-themed-menu"
          >
            <template #activator="{ props }">
              <v-btn
                data-testid="add-instance-import-server"
                v-bind="props"
                :loading="loading"
                variant="tonal"
                color="primary"
                rounded="pill"
              >
                <v-icon start>folder_zip</v-icon>
                {{ t('importServerModpack.name') }}
                <v-icon end>arrow_drop_down</v-icon>
              </v-btn>
            </template>

            <v-list>
              <v-list-item
                data-testid="add-instance-import-server-file"
                :title="t('userSkin.localFile')"
                :subtitle="t('importServerModpack.fromFileSubtitle')"
                prepend-icon="folder_zip"
                @click="onImportServerModpack"
              />

              <v-list-item
                data-testid="add-instance-import-server-url"
                :title="t('importModpack.fromUrl')"
                :subtitle="t('importModpack.fromUrlSubtitle')"
                prepend-icon="link"
                @click="openServerUrlDialog"
              />
            </v-list>
          </v-menu>
        </div>

        <div v-if="error" class="pointer-events-none left-0 flex w-full justify-center">
          <v-alert density="compact" variant="tonal" rounded="lg" class="w-[50%]" type="error">
            {{ errorText }}
          </v-alert>
        </div>
      </StepperFooter>
    </div>
  </v-dialog>
</template>

<script lang="ts" setup>
import StepConfig from '@/components/StepConfig.vue'
import StepServer from '@/components/StepServer.vue'
import StepServerCreate from '@/components/StepServerCreate.vue'
import StepperFooter from '@/components/StepperFooter.vue'
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { kInstanceVersionInstall } from '@/composables/instanceVersionInstall'
import { kInstances } from '@/composables/instances'
import { kJavaContext } from '@/composables/java'
import { useNotifier } from '@/composables/notifier'
import { kUserContext } from '@/composables/user'
import { getFTBTemplateAndFile } from '@/util/ftb'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import {
  findInstanceForModpack,
  InstanceEdition,
  isBedrockInstance,
  type InstanceFile,
  type PartialRuntimeVersions,
  type XmclProfileUpstream,
} from '@xmcl/instance'
import {
  CachedFTBModpackVersionManifest,
  InstanceManifest,
  isException,
  ModpackException,
  ModpackServiceKey,
  SharedProfileServiceKey,
  waitModpackFiles,
  BedrockServiceKey,
} from '@xmcl/runtime-api'
import { useDialog } from '../composables/dialog'
import { kInstanceCreation, useInstanceCreation } from '../composables/instanceCreation'
import { AddInstanceDialogKey } from '../composables/instanceTemplates'
import { InstanceInstallDialog } from '@/composables/instanceUpdate'
import { ImportUrlDialogKey } from '@/composables/modpackPaste'
import { useModpackFinishInstall } from '@/composables/modpackInstaller'
import { useHasMinecraftLicense } from '@/composables/minecraftLicense'
import {
  bindInstanceFunnelFlow,
  classifyRendererErrorReason,
  createFunnelContext,
  trackFunnelStep,
  type FunnelContext,
} from '@/funnelTelemetry'
// TODO: collection integration for Add Instance is disabled pending a redesign.
// import { kLocalCollections } from '@/composables/localCollections'
// import { runBulkInstall, candidateToMarketOption } from '@/composables/collectionInstall'
// import { resolveCollectionEntry } from '@/composables/collectionResolver'
// import { getModrinthModLoaders } from '@/util/modrinth'
// import {
//   CollectionContentType,
//   InstanceModsServiceKey,
//   InstanceResourcePacksServiceKey,
//   InstanceShaderPacksServiceKey,
// } from '@xmcl/runtime-api'

const type = ref(
  undefined as
    | 'modrinth'
    | 'mmc'
    | 'server'
    | 'vanilla'
    | 'manual'
    | 'template'
    | 'prism'
    | undefined,
)

const creationTab = ref<'client' | 'server'>('client')

// Instance create data
const { t } = useI18n()
const { gameProfile } = injection(kUserContext)
const { instances } = injection(kInstances)
const { path } = injection(kInstance)
const creation = useInstanceCreation(gameProfile, instances)
const { create, reset, error, update, loading } = creation
provide(kInstanceCreation, creation)

// Dialog model
const { openModpack, installLocalServerPack } = useService(ModpackServiceKey)
const { resolveSharedProfile } = useService(SharedProfileServiceKey)
const { all: javas } = injection(kJavaContext)
// The modpack file currently loaded into the creation form (if any), and the
// existing instance that already corresponds to it. Used to offer updating the
// existing instance instead of always creating a new one.
const modpackFilePath = ref('')
const activeModpackFunnel = ref<FunnelContext | undefined>(undefined)
let dialogResetRevision = 0
const existingInstance = ref(undefined as { path: string; name: string } | undefined)
const selectedTargetInstancePath = ref('')
const sharedProfileUpdateData = shallowRef(
  undefined as
    | { files: InstanceFile[]; runtime: PartialRuntimeVersions; upstream: XmclProfileUpstream }
    | undefined,
)
const javaInstances = computed(() => instances.value.filter((i) => !isBedrockInstance(i)))
const canUpdateExisting = computed(
  () => !!existingInstance.value || (!!modpackFilePath.value && javaInstances.value.length > 0),
)
const { show: showInstanceInstallDialog } = useDialog(InstanceInstallDialog)
const onSelectModpack = async (
  modpack: string,
  entryOrContext: 'drop' | 'file-picker' | 'local' | FunnelContext = 'local',
) => {
  creation.prepareImport()
  dialogResetRevision += 1
  const ctx: FunnelContext =
    typeof entryOrContext === 'string'
      ? createFunnelContext('local_modpack', entryOrContext)
      : entryOrContext
  activeModpackFunnel.value = ctx
  const ext = modpack.toLowerCase().endsWith('.mrpack')
    ? 'mrpack'
    : modpack.toLowerCase().endsWith('.zip')
      ? 'zip'
      : 'other'
  const startedAt = Date.now()
  void trackFunnelStep({
    funnel: ctx.funnel,
    step: 'open_archive',
    outcome: 'started',
    flowId: ctx.flowId,
    source: ctx.source,
    extra: { extension: ext },
  })
  try {
    loading.value = true
    existingInstance.value = undefined
    selectedTargetInstancePath.value = ''
    sharedProfileUpdateData.value = undefined
    modpackFilePath.value = modpack
    const openedModpack = await openModpack(modpack)
    if (openedModpack.error) {
      error.value = openedModpack.error
      void trackFunnelStep({
        funnel: ctx.funnel,
        step: 'open_archive',
        outcome: 'failed',
        flowId: ctx.flowId,
        source: ctx.source,
        reason: classifyRendererErrorReason(openedModpack.error),
        durationMs: Date.now() - startedAt,
        extra: { extension: ext },
      })
    } else if (openedModpack.config) {
      await update(openedModpack.config, waitModpackFiles(openedModpack))
      const matched = findInstanceForModpack(instances.value, {
        upstream: openedModpack.config.upstream,
        name: openedModpack.config.name,
      })
      existingInstance.value = matched ? { path: matched.path, name: matched.name } : undefined
      selectedTargetInstancePath.value = matched?.path ?? ''
      void trackFunnelStep({
        funnel: ctx.funnel,
        step: 'open_archive',
        outcome: 'succeeded',
        flowId: ctx.flowId,
        source: ctx.source,
        minecraft: openedModpack.config.runtime?.minecraft,
        durationMs: Date.now() - startedAt,
        extra: { extension: ext, hasExistingInstance: Boolean(matched) },
      })
    } else {
      void trackFunnelStep({
        funnel: ctx.funnel,
        step: 'open_archive',
        outcome: 'failed',
        flowId: ctx.flowId,
        source: ctx.source,
        reason: 'modpack-invalid',
        durationMs: Date.now() - startedAt,
        extra: { extension: ext },
      })
    }
  } catch (e) {
    error.value = e
    const reason = classifyRendererErrorReason(e)
    void trackFunnelStep({
      funnel: ctx.funnel,
      step: 'open_archive',
      outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
      flowId: ctx.flowId,
      source: ctx.source,
      reason,
      durationMs: Date.now() - startedAt,
      extra: { extension: ext },
    })
  } finally {
    loading.value = false
  }
}
const onSelectFTB = async (ftb: CachedFTBModpackVersionManifest) => {
  creation.prepareImport()
  try {
    loading.value = true
    existingInstance.value = undefined
    selectedTargetInstancePath.value = ''
    sharedProfileUpdateData.value = undefined
    modpackFilePath.value = ''
    const [config, files] = getFTBTemplateAndFile(ftb, javas.value)
    if (!config) return
    await update(config, Promise.resolve(files))
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}
const onSelectManifest = async (man: InstanceManifest) => {
  try {
    loading.value = true
    existingInstance.value = undefined
    selectedTargetInstancePath.value = ''
    sharedProfileUpdateData.value = undefined
    modpackFilePath.value = ''
    await update(
      {
        name: man.name ?? '',
        description: man.description,
        minMemory: man.minMemory,
        maxMemory: man.maxMemory,
        vmOptions: man.vmOptions,
        vmOptionsMergeMode: man.vmOptionsMergeMode,
        mcOptions: man.mcOptions,
        runtime: man.runtime,
      },
      Promise.resolve(man.files),
    )
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

const onSelectSharedProfile = async (url: string) => {
  creation.prepareImport()
  try {
    loading.value = true
    existingInstance.value = undefined
    selectedTargetInstancePath.value = ''
    sharedProfileUpdateData.value = undefined
    modpackFilePath.value = ''
    const resolved = await resolveSharedProfile(url)
    const { profile, files } = resolved
    const upstream: XmclProfileUpstream = {
      type: 'xmcl-profile',
      id: profile.id,
      url: profile.url || url,
      revision: profile.revision,
    }
    await update(
      {
        name: profile.name,
        runtime: profile.runtime,
        upstream,
      },
      Promise.resolve(files),
    )
    sharedProfileUpdateData.value = { files, runtime: profile.runtime, upstream }
    const matched = findInstanceForModpack(instances.value, { upstream })
    existingInstance.value = matched ? { path: matched.path, name: matched.name } : undefined
    selectedTargetInstancePath.value = matched?.path ?? ''
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

const { show: showImportUrl } = useDialog(ImportUrlDialogKey)
const { isShown, show, hide } = useDialog(
  AddInstanceDialogKey,
  (param) => {
    if (loading.value) {
      return
    }

    dialogResetRevision += 1
    step.value = 1
    type.value = 'template'
    valid.value = true
    existingInstance.value = undefined
    selectedTargetInstancePath.value = ''
    sharedProfileUpdateData.value = undefined
    modpackFilePath.value = ''
    activeModpackFunnel.value = undefined
    creationTab.value = 'client'
    creation.asServer.value = false

    windowController.focus()

    if (!param) return

    if (typeof param === 'object') {
      const after = () => {
        type.value = 'template'
        nextTick(() => {
          step.value = 1
        })
      }
      if (param.format === 'modpack') {
        onSelectModpack(param.path, param.funnelContext ?? 'drop').then(after)
      } else if (param.format === 'ftb') {
        onSelectFTB(param.manifest).then(after)
      } else if (param.format === 'manifest') {
        onSelectManifest(param.manifest).then(after)
      } else if (param.format === 'xmcl-profile') {
        onSelectSharedProfile(param.url).then(after)
      } else if (param.format === 'url' || 'url' in param) {
        hide()
        showImportUrl(param)
        return
      }
    } else if (
      typeof param === 'string' &&
      (param.startsWith('http://') ||
        param.startsWith('https://') ||
        param.startsWith('curseforge://') ||
        param.startsWith('modrinth://') ||
        param.startsWith('technic://'))
    ) {
      hide()
      showImportUrl(param)
      return
    }
  },
  () => {
    if (loading.value) {
      return
    }
    const closingRevision = dialogResetRevision
    setTimeout(() => {
      if (dialogResetRevision !== closingRevision) return
      step.value = 1
      valid.value = true
      type.value = 'template'
      existingInstance.value = undefined
      modpackFilePath.value = ''
      activeModpackFunnel.value = undefined
      creationTab.value = 'client'
      creation.asServer.value = false
      // selectedCollectionId.value = undefined
      reset()
    }, 500)
  },
)
watch(isShown, (v) => {
  if (v) {
    windowController.focus()
  }
})
function quit() {
  if (loading.value) return
  hide()
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hide()
  }
})

// Install
const router = useRouter()
const { getInstallation, install: installBedrock, isSupported } = useService(BedrockServiceKey)
const { fix } = injection(kInstanceVersionInstall)
const { hasMinecraftLicense } = useHasMinecraftLicense()

// Edition selector (in the dialog header). Only offered when the account is
// licensed and the platform supports Bedrock.
const bedrockSupported = ref(false)
isSupported()
  .then((v) => {
    bedrockSupported.value = v
  })
  .catch(() => {
    bedrockSupported.value = false
  })

// Fall back to the Java edition if the Bedrock option is no longer available
// (e.g. the account lost its license or on unsupported platform), so the
// mandatory toggle always has a valid selection.
watch(
  [hasMinecraftLicense, bedrockSupported],
  ([licensed, supported]) => {
    if ((!licensed || !supported) && creation.data.edition === 'bedrock') {
      creation.data.edition = 'java'
    }
  },
  { immediate: true },
)

const onEditionChange = (edition: InstanceEdition) => {
  creation.data.edition = edition ?? 'java'
  if (edition === 'bedrock') {
    creation.data.name = 'Bedrock'
  } else if (creation.data.name === 'Bedrock') {
    creation.data.name = ''
  }
}

/* TODO: Create-from-collection is disabled pending a redesign of how
 * collections integrate with the Add Instance dialog.
const localCollectionsCtx = injection(kLocalCollections)
const selectedCollectionId = ref<string | undefined>(undefined)
const localCollectionOptions = computed(() => localCollectionsCtx.collections.value
  .map((c) => {
    const count = c.mods.length + c.resourcepacks.length + c.shaderpacks.length
    return {
      value: c.id,
      title: `${c.name} (${count})`,
      count,
    }
  })
  .filter((c) => c.count > 0))

const { installFromMarket: installCollectionMods } = useService(InstanceModsServiceKey)
const { installFromMarket: installCollectionResourcePacks } = useService(InstanceResourcePacksServiceKey)
const { installFromMarket: installCollectionShaderPacks } = useService(InstanceShaderPacksServiceKey)

async function installCollectionToInstance(newPath: string) {
  const id = selectedCollectionId.value
  if (!id) return
  const collection = localCollectionsCtx.getCollection(id)
  if (!collection) return
  const runtime = creation.data.runtime
  const installers: Record<CollectionContentType, (o: any) => Promise<any>> = {
    mods: installCollectionMods,
    resourcepacks: installCollectionResourcePacks,
    shaderpacks: installCollectionShaderPacks,
  }
  const summary = { installed: 0, skipped: 0, failed: 0 }
  for (const contentType of ['mods', 'resourcepacks', 'shaderpacks'] as CollectionContentType[]) {
    const entries = collection[contentType]
    if (entries.length === 0) continue
    const target = {
      minecraft: runtime.minecraft,
      loaders: contentType === 'mods' ? getModrinthModLoaders(runtime, false) : [],
      contentType,
    }
    const result = await runBulkInstall(entries, {
      resolve: (e, signal) => resolveCollectionEntry(e, target, { modrinth: clientModrinthV2, curseforge: clientCurseforgeV1 }, signal),
      isInstalled: () => false,
      install: (candidate) => installers[contentType](candidateToMarketOption(candidate, newPath)),
    })
    summary.installed += result.installed.length
    summary.skipped += result.skipped.length
    summary.failed += result.failed.length
  }
  // Report incompatible/failed items without silently dropping them.
  if (summary.skipped + summary.failed > 0) {
    notify({
      level: 'warning',
      title: t('localCollection.result.title'),
      body: `${t('localCollection.result.installed')}: ${summary.installed}, ${t('localCollection.result.skipped')}: ${summary.skipped}, ${t('localCollection.result.failed')}: ${summary.failed}`,
    })
  }
}
*/

const onCreate = async () => {
  if (creationTab.value === 'server') {
    const newPath = await creation.create().catch(() => undefined)
    if (!newPath) return
    hide()
    path.value = newPath
    await router.push('/server-instance')
    return
  }
  const isBedrock = creation.data.edition === 'bedrock'
  if (isBedrock) {
    if (!hasMinecraftLicense.value) {
      notify({
        level: 'error',
        title: t('bedrock.installFailed'),
        body: t('bedrock.licenseRequired'),
      })
      return
    }
  }
  const activeFunnelCtx = modpackFilePath.value ? activeModpackFunnel.value : undefined
  const createStartedAt = Date.now()
  if (activeFunnelCtx) {
    void trackFunnelStep({
      funnel: activeFunnelCtx.funnel,
      step: 'import_modpack',
      outcome: 'started',
      flowId: activeFunnelCtx.flowId,
      source: activeFunnelCtx.source,
      minecraft: creation.data.runtime.minecraft,
    })
  }
  let createError: unknown
  const newPath = await create((newPath) => {
    if (activeFunnelCtx) {
      bindInstanceFunnelFlow(
        newPath,
        activeFunnelCtx.funnel,
        activeFunnelCtx.flowId,
        activeFunnelCtx.source,
      )
    }
    path.value = newPath
    if (router.currentRoute.value.path !== '/') router.push('/')
    hide()
  }).catch((e) => {
    createError = e
    return undefined
  })
  if (!newPath) {
    if (activeFunnelCtx) {
      const reason = classifyRendererErrorReason(createError)
      void trackFunnelStep({
        funnel: activeFunnelCtx.funnel,
        step: 'import_modpack',
        outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
        flowId: activeFunnelCtx.flowId,
        source: activeFunnelCtx.source,
        reason,
        durationMs: Date.now() - createStartedAt,
      })
    }
    return
  }
  if (activeFunnelCtx) {
    void trackFunnelStep({
      funnel: activeFunnelCtx.funnel,
      step: 'import_modpack',
      outcome: 'succeeded',
      flowId: activeFunnelCtx.flowId,
      source: activeFunnelCtx.source,
      durationMs: Date.now() - createStartedAt,
    })
  }
  if (isBedrock) {
    try {
      const instStatus = await getInstallation()
      if (!instStatus.installed) {
        installBedrock().catch((err) => {
          console.error('Failed to auto install Bedrock:', err)
        })
      }
    } catch (e) {
      console.error(e)
    }
  } else if (newPath === path.value) {
    const versionStartedAt = Date.now()
    if (activeFunnelCtx) {
      void trackFunnelStep({
        funnel: activeFunnelCtx.funnel,
        step: 'install_version',
        outcome: 'started',
        flowId: activeFunnelCtx.flowId,
        source: activeFunnelCtx.source,
      })
    }
    try {
      const fixResult = await fix(newPath)
      if (activeFunnelCtx) {
        const outcome =
          fixResult.outcome === 'cancelled'
            ? 'cancelled'
            : fixResult.outcome === 'failed'
              ? 'failed'
              : fixResult.outcome === 'skipped'
                ? 'skipped'
                : 'succeeded'
        void trackFunnelStep({
          funnel: activeFunnelCtx.funnel,
          step: 'install_version',
          outcome,
          flowId: activeFunnelCtx.flowId,
          source: activeFunnelCtx.source,
          reason: fixResult.reason,
          durationMs: Date.now() - versionStartedAt,
        })
      }
    } catch (e) {
      if (activeFunnelCtx) {
        const reason = classifyRendererErrorReason(e)
        void trackFunnelStep({
          funnel: activeFunnelCtx.funnel,
          step: 'install_version',
          outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
          flowId: activeFunnelCtx.flowId,
          source: activeFunnelCtx.source,
          reason,
          durationMs: Date.now() - versionStartedAt,
        })
      }
    }
  }
  // TODO: re-enable installing a selected collection into the new instance
  // once the Add Instance collection UX is redesigned.
  // if (!isBedrock && newPath) {
  //   await installCollectionToInstance(newPath).catch((e) => console.error(e))
  // }
}

const onUpdateExisting = async () => {
  const targetPath = selectedTargetInstancePath.value || existingInstance.value?.path
  if (!targetPath) return

  if (sharedProfileUpdateData.value) {
    const { files, runtime, upstream } = sharedProfileUpdateData.value
    hide()
    showInstanceInstallDialog({
      type: 'xmcl-profile',
      instancePath: targetPath,
      files,
      runtime,
      upstream,
    })
    return
  }

  if (!modpackFilePath.value) return
  const modpack = modpackFilePath.value
  const upstream = creation.data.upstream
  hide()
  showInstanceInstallDialog({
    type: 'local-modpack',
    instancePath: targetPath,
    modpack,
    upstream,
  })
}

// Stepper model
const valid = ref(false)
const step = ref(1)
const errorText = computed(() => {
  const err = error.value
  if (isException(ModpackException, err)) {
    if (err.exception.type === 'invalidModpack') {
      return t('errors.BadInstanceType', {
        type: err.exception.path,
      })
    } else if (err.exception.type === 'requireModpackAFile') {
      return 'errors.RequireModpackAFile'
    }
  }
  return t('errors.BadInstanceType', {
    type:
      type.value === 'mmc'
        ? 'MultiMC'
        : type.value === 'modrinth'
          ? 'Modrinth'
          : type.value === 'prism'
            ? 'PrismLauncher'
            : '',
  })
})
const steps = computed(() => {
  if (creationTab.value === 'server') {
    return ['serverConfig']
  }
  if (type.value === 'server') {
    return ['server', 'config']
  }

  return ['config']
})
function next() {
  if (step.value < steps.value.length) {
    step.value += 1
  }
}
function back() {
  if (step.value > 1) {
    step.value -= 1
  }
}

/** Switch between the client and server creation tabs, resetting the form. */
function onCreationTabChange(tab: 'client' | 'server') {
  if (tab === creationTab.value || loading.value) return
  creationTab.value = tab
  dialogResetRevision += 1
  step.value = 1
  type.value = 'template'
  valid.value = true
  existingInstance.value = undefined
  selectedTargetInstancePath.value = ''
  sharedProfileUpdateData.value = undefined
  modpackFilePath.value = ''
  activeModpackFunnel.value = undefined
  creation.reset()
  creation.asServer.value = tab === 'server'
}

// Server modpack import: hand the zip to the runtime, which extracts it into
// a new standalone server instance and registers its detected runtime.
const onImportServerModpack = () => {
  windowController
    .showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: t('importServerModpack.name'), extensions: ['zip'] }],
    })
    .then(async (res) => {
      if (res.canceled || !res.filePaths[0]) return
      const file = res.filePaths[0]
      try {
        loading.value = true
        const newPath = await installLocalServerPack(file)
        hide()
        path.value = newPath
        await router.push('/server-instance')
      } catch (e) {
        error.value = e
        notify({ level: 'error', title: t('importServerModpack.name'), body: getErrorMessage(e) })
      } finally {
        loading.value = false
      }
    })
}

function onSelectTemplate() {
  type.value = 'template'
  step.value = 1
}

// Manuall import
const onImportModpack = () => {
  windowController
    .showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: t('modpack.name', 2), extensions: ['zip', 'mrpack'] }],
    })
    .then(async (res) => {
      if (res.canceled || !res.filePaths[0]) return
      const file = res.filePaths[0]
      try {
        loading.value = true
        await onSelectModpack(file, 'file-picker')
        type.value = 'template'
        nextTick(() => {
          step.value = 1
        })
      } catch (e) {
        error.value = e
      } finally {
        loading.value = false
      }
    })
}

function openUrlDialog() {
  hide()
  showImportUrl()
}

// Server tab parity: the same URL import dialog, but routed to the
// server-pack installers instead of the client modpack flow.
function openServerUrlDialog() {
  hide()
  showImportUrl({ server: true })
}

// Peer
const { notify } = useNotifier()

const { show: onMigrateFromOther } = useDialog('migrate-wizard')
</script>

<style scoped>
/* Vuetify gives `.v-btn-group` (v-btn-toggle) its own fixed height per
   density (48/40/36px) that ignores the buttons inside it, so the toggles
   never line up with neighbouring `size="small"` buttons (28px). Pin both
   the group wrapper and every button in this row to one height. */
.add-instance-header-actions :deep(.v-btn),
.add-instance-header-actions :deep(.v-btn-group) {
  height: 28px;
}
</style>
