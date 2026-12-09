<template>
  <v-dialog
    v-model="isShown"
    width="700"
  >
    <v-card>
      <v-toolbar
        color="green en"
      >
        <v-toolbar-title>
          <template v-if="sharing">
            {{ t('AppShareInstanceDialog.editScopeTitle') }}
          </template>
          <template v-else>
            {{ t('AppShareInstanceDialog.downloadTitle') }}
          </template>
        </v-toolbar-title>
      </v-toolbar>

      <v-container
        ref="scrollElement"
        grid-list-sm
        class="visible-scroll max-h-[70vh]"
        style="overflow: auto;"
      >
        <v-card-text>
          <template v-if="sharing">
            {{ t('AppShareInstanceDialog.editScopeDescription') }}
          </template>
          <template v-else>
            {{ t('AppShareInstanceDialog.downloadDescription', { name }) }}
          </template>
        </v-card-text>
        <v-select
          v-if="sharing && runningInstanceItems.length > 1"
          v-model="sharingPath"
          class="mx-4"
          density="comfortable"
          :items="runningInstanceItems"
          item-title="title"
          item-value="value"
          :label="t('AppShareInstanceDialog.instanceToShare')"
        />
        <v-card-text v-if="!sharing">
          {{ t('AppShareInstanceDialog.alterDownloadDescription') }}
        </v-card-text>
        <v-list-subheader>{{ t('AppShareInstanceDialog.baseInfo') }}</v-list-subheader>
        <div class="flex flex-col p-5 ">
          <div class="flex gap-5">
            <InstanceVersionField
              v-for="field in versionFields"
              :key="field.label"
              :label="field.label"
              :value="field.value"
              :image="field.image"
            />
          </div>
          <div class="flex gap-5">
            <v-text-field
              v-if="vmOptions.length > 0"
              :model-value="vmOptions"
              readonly
              :label="t('instance.vmOptions')"
            />
          </div>
          <div class="flex gap-5">
            <v-text-field
              v-if="mcOptions.length > 0"
              :model-value="mcOptions"
              readonly
              :label="t('instance.mcOptions')"
            />
          </div>
        </div>
        <v-list-subheader>
          <template v-if="sharing">
            {{ t('AppShareInstanceDialog.filesToShare') }}
          </template>
          <template v-else>
            {{ t('AppShareInstanceDialog.filesToDownload') }}
          </template>
        </v-list-subheader>

        <div v-if="loading">
          <v-skeleton-loader
            class="!bg-transparent flex flex-col gap-3 overflow-auto"
            type="list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line, list-item-avatar-two-line"
          />
        </div>
        <InstanceManifestFileTree
          v-else
          v-model="selected"
          selectable
          multiple
          :scroll-element="scrollElement"
        />
      </v-container>
      <v-card-actions v-if="sharing">
        <v-btn
          @click="isShown = false"
          variant="text"
        >
          {{ t('shared.cancel') }}
        </v-btn>
        <v-spacer />
        <v-btn
          color="primary"
          :loading="saving"
          :disabled="!manifest || !sharingPath"
          @click="onSaveSharingScope"
         variant="text">
          <v-icon start>
            save
          </v-icon>
          {{ t('shared.save') }}
        </v-btn>
      </v-card-actions>
      <v-card-actions v-else>
        <v-btn
          @click="isShown = false"
         variant="text">
          {{ t('shared.cancel') }}
        </v-btn>
        <v-spacer />
        <v-btn
          @click="onCreateInstance"
         variant="text">
          <v-icon start>
            add
          </v-icon>
          {{ t('instances.add') }}
        </v-btn>
        <v-btn
          color="primary"
          @click="onDownloadInstance"
         variant="text">
          <v-icon start>
            download
          </v-icon>
          {{ t('shared.download') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { provideFileNodes, useInstanceFileNodesFromLocal } from '@/composables/instanceFileNodeData'
import { createScopedInstanceManifest, resolveInstanceSharingPath, useInstanceSharingPreferences } from '@/composables/instanceSharing'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { kInstances } from '@/composables/instances'
import { kPeerState } from '@/composables/peers'
import { injection } from '@/util/inject'
import { InstanceInstallServiceKey, InstanceManifest, InstanceManifestServiceKey, PeerServiceKey } from '@xmcl/runtime-api'
import { Ref } from 'vue'
import InstanceManifestFileTree from '../components/InstanceManifestFileTree.vue'
import InstanceVersionField from '../components/InstanceVersionField.vue'
import { useDialog } from '../composables/dialog'
import { useNotifier } from '../composables/notifier'
import { BuiltinImages } from '../constant'

const { isShown, parameter } = useDialog('share-instance')

const { installInstanceFiles } = useService(InstanceInstallServiceKey)
const { getInstanceManifest } = useService(InstanceManifestServiceKey)
const { shareInstance } = useService(PeerServiceKey)
const { path, name } = injection(kInstance)
const { instances } = injection(kInstances)
const { runningClientInstances } = injection(kPeerState)
const { t } = useI18n()
const { subscribeTask } = useNotifier()
const sharingPreferences = useInstanceSharingPreferences()

const sharing = computed(() => isShown.value && !parameter.value)
/**
 * The sharing user name. Only for sharing == false
 */
const currentUser = ref('')
const manifest: Ref<InstanceManifest | undefined> = shallowRef(undefined)
const selected = ref([] as string[])
const sharingPath = ref('')
const saving = ref(false)
const runningInstanceItems = computed(() => runningClientInstances.value.map((instancePath) => ({
  value: instancePath,
  title: instances.value.find((instance) => instance.path === instancePath)?.name || instancePath,
})))

provideFileNodes(useInstanceFileNodesFromLocal(computed(() => manifest.value?.files || [])))

const minecraft = computed(() => manifest.value?.runtime.minecraft)
const forge = computed(() => manifest.value?.runtime.forge)
const fabricLoader = computed(() => manifest.value?.runtime.fabricLoader)
const quiltLoader = computed(() => manifest.value?.runtime.quiltLoader)
const neoForged = computed(() => manifest.value?.runtime.neoForged)
const optifine = computed(() => manifest.value?.runtime.optifine)
const versionFields = computed(() => [
  { label: 'Minecraft', value: minecraft.value, image: BuiltinImages.minecraft },
  { label: 'Forge', value: forge.value, image: BuiltinImages.forge },
  { label: 'Fabric', value: fabricLoader.value, image: BuiltinImages.fabric },
  { label: 'Quilt', value: quiltLoader.value, image: BuiltinImages.quilt },
  // 展示用品牌名是 NeoForge（neoForged 只是运行时字段名）
  { label: 'NeoForge', value: neoForged.value, image: BuiltinImages.neoForged },
].filter((f): f is { label: string; value: string; image: string } => !!f.value))
const mcOptions = computed(() => manifest.value?.mcOptions || [])
const vmOptions = computed(() => manifest.value?.vmOptions || [])
const loading = ref(false)

const scrollElement = ref<HTMLElement | null>(null)

const onSaveSharingScope = async () => {
  if (!manifest.value || !sharingPath.value || saving.value) return
  saving.value = true
  try {
    sharingPreferences.setFiles(sharingPath.value, selected.value)
    const scoped = await createScopedInstanceManifest(manifest.value, selected.value)
    await shareInstance({ manifest: scoped, instancePath: sharingPath.value })
    isShown.value = false
  } finally {
    saving.value = false
  }
}

const isNoUpstreamOrSameUpstream = computed(() => {

})

const onDownloadInstance = () => {
  if (manifest.value) {
    const man = manifest.value
    let files = man.files
    const allow = new Set(selected.value)
    files = files.filter(f => allow.has(f.path))

    subscribeTask(installInstanceFiles({
      path: path.value,
      files,
      upstream: {
        type: 'peer',
        id: '',
      }
    }), t('AppShareInstanceDialog.downloadNotifyTitle', { user: currentUser.value }))

    isShown.value = false
  }
}

const { show } = useDialog(AddInstanceDialogKey)
const onCreateInstance = () => {
  if (manifest.value) {
    show({
      format: 'manifest',
      manifest: manifest.value,
    })
  }
}

let loadRevision = 0
async function loadSharingManifest(instancePath: string) {
  const revision = ++loadRevision
  loading.value = true
  try {
    const value = await getInstanceManifest({ path: instancePath })
    if (revision !== loadRevision) return
    manifest.value = value
    selected.value = sharingPreferences.getFiles(instancePath, value.files)
  } finally {
    if (revision === loadRevision) loading.value = false
  }
}

watch(sharingPath, (instancePath) => {
  if (isShown.value && sharing.value && instancePath) void loadSharingManifest(instancePath)
})

watch(runningClientInstances, (running) => {
  if (!isShown.value || !sharing.value) return
  const target = resolveInstanceSharingPath(running, path.value)
  if (sharingPath.value !== target) {
    sharingPath.value = target
  } else if (target && !manifest.value && !loading.value) {
    void loadSharingManifest(target)
  }
})

watch(isShown, async (shown) => {
  if (!shown) {
    loadRevision++
    loading.value = false
    manifest.value = undefined
    selected.value = []
    return
  }
  windowController.focus()
  if (parameter.value) {
    loadRevision++
    loading.value = false
    manifest.value = parameter.value as any
    selected.value = manifest.value?.files.map((file) => file.path) ?? []
  } else {
    const running = runningClientInstances.value
    const target = resolveInstanceSharingPath(running, path.value)
    if (sharingPath.value === target && target) void loadSharingManifest(target)
    else sharingPath.value = target
  }
}, { immediate: true })
</script>
