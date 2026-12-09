<template>
  <v-dialog
    v-model="isShown"
    hide-overlay
    transition="dialog-transition"
    scrollable
    max-width="900"
    width="fit-content"
  >
    <v-card class="overflow-hidden pt-1 w-max max-w-full">
      <v-toolbar class="flex-1 flex-grow-0 pl-5 pr-2" color="transparent" height="64" flat>
        <div class="d-flex align-center justify-center ml-1 ga-3 flex-grow-1">
          <v-avatar size="32" color="primary" variant="tonal">
            <v-icon>local_shipping</v-icon>
          </v-avatar>

          <v-toolbar-title class="text-base font-weight-bold tracking-tight">
            {{ t('setting.migrateFromOther') }}
          </v-toolbar-title>
        </div>

        <v-btn
          class="non-moveable position-absolute"
          style="right: 8px"
          icon
          variant="text"
          color="medium-emphasis"
          size="small"
          :aria-label="t('shared.close')"
          @click="cancel"
        >
          <v-icon size="22">close</v-icon>
        </v-btn>
      </v-toolbar>

      <v-divider class="mx-4 mt-n1 mb-n2" />

      <ErrorView v-if="error" class="mx-6 my-4" :error="error" no-refresh />

      <v-window v-model="step" class="visible-scroll overflow-y-auto mx-4 mt-4 mb-2">
        <v-window-item class="max-h-[70vh]" :value="1">
          <StepSelect @select="onSelectType" />
        </v-window-item>

        <v-window-item class="max-h-[70vh]" :value="2">
          <template v-if="manifest">
            <v-list class="!bg-transparent px-6">
              <v-list-subheader>
                {{ t('instanceDiscover.gameFolder', { count: activeFolders.length }) }}
              </v-list-subheader>

              <v-list-item
                v-for="folder in activeFolders"
                :key="folder"
                class="py-2"
                @click="onEnableFolder(folder)"
              >
                <template #prepend>
                  <v-avatar>
                    <v-icon>folder</v-icon>
                  </v-avatar>
                </template>

                <v-list-item-title>{{ basename(folder) }}</v-list-item-title>

                <v-list-item-subtitle>
                  {{ folder }}
                </v-list-item-subtitle>

                <template #append>
                  <v-checkbox
                    :model-value="included.includes(folder)"
                    hide-details
                    readonly
                    class="no-checkbox-hover ml-2"
                  />
                </template>
              </v-list-item>

              <v-list-subheader>
                {{ t('instanceDiscover.instanceFolder', { count: manifest.instances.length }) }}
              </v-list-subheader>

              <InstanceItem
                v-for="m of manifest.instances"
                :key="m.path"
                :value="included.includes(m.path)"
                :runtime="m.options.runtime || { minecraft: '' }"
                :name="m.options.name"
                :icon="m.options.icon"
                @select="onEnableFolder(m.path)"
              />
            </v-list>
          </template>
        </v-window-item>
      </v-window>

      <div v-if="isOnStep2">
        <v-divider class="mx-4" />

        <StepperFooter
          class="px-4 pb-4 pt-4"
          :disabled="importing"
          :importDisabled="!importAvailable"
          :creating="importing"
          cancel
          import
          @quit="showMainWindow"
          @create="onConfirm"
        />
      </div>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import InstanceItem from '@/components/InstanceItem.vue'
import ErrorView from '@/components/ErrorView.vue'
import StepperFooter from '@/components/StepperFooter.vue'
import StepSelect from '@/components/StepSelect.vue'
import { useDialog } from '@/composables/dialog'
import { useService } from '@/composables/service'
import { basename } from '@/util/basename'
import { InstanceIOServiceKey, InstanceType, ThirdPartyLauncherManifest } from '@xmcl/runtime-api'

const { t } = useI18n()
const step = ref(1)
const error = shallowRef<unknown>()
const importing = ref(false)
const manifest = shallowRef(undefined as ThirdPartyLauncherManifest | undefined)
const { isShown, hide: cancel } = useDialog('migrate-wizard', showMainWindow)

function showMainWindow() {
  step.value = 1
  error.value = undefined
  manifest.value = undefined
}

const isOnStep2 = computed(() => step.value !== 1)
const importAvailable = computed(() => included.value.length > 0)

const included = shallowRef([] as string[])

const { getGameDefaultPath, importLauncherData, parseLauncherData } =
  useService(InstanceIOServiceKey)
const onSelectType = async (type: InstanceType) => {
  const defaultPath =
    type === 'modrinth'
      ? await getGameDefaultPath('modrinth')
      : type === 'curseforge'
        ? await getGameDefaultPath('curseforge')
        : type === 'vanilla'
          ? await getGameDefaultPath('vanilla')
          : undefined

  const dir = await windowController.showOpenDialog({
    properties: ['openDirectory'],
    defaultPath,
  })
  if (dir.canceled) {
    return
  }
  const instancePath = dir.filePaths[0]
  error.value = undefined
  const man = await parseLauncherData(instancePath, type).catch((e) => {
    error.value = e
    return undefined
  })
  manifest.value = man

  const newIncluded = [] as string[]

  if (man) {
    newIncluded.push(...man.instances.map((i) => i.path))

    if (man.folder.assets) {
      newIncluded.push(man.folder.assets)
    }
    if (man.folder.libraries) {
      newIncluded.push(man.folder.libraries)
    }
    if (man.folder.versions) {
      newIncluded.push(man.folder.versions)
    }
    if (man.folder.jre) {
      newIncluded.push(man.folder.jre)
    }
  }

  included.value = newIncluded

  if (!error.value) {
    nextTick().then(() => {
      step.value += 1
    })
  }
}

const activeFolders = computed(() =>
  manifest.value ? Object.values(manifest.value.folder).filter((v) => !!v) : [],
)

async function onConfirm() {
  if (!manifest.value || importing.value) {
    return
  }
  const man = manifest.value
  const instances = man.instances.filter((i) => included.value.includes(i.path))
  const newMan: ThirdPartyLauncherManifest = {
    instances,
    folder: {
      assets: included.value.includes(man.folder.assets) ? man.folder.assets : '',
      versions: included.value.includes(man.folder.versions) ? man.folder.versions : '',
      libraries: included.value.includes(man.folder.libraries) ? man.folder.libraries : '',
      jre: man.folder.jre && included.value.includes(man.folder.jre) ? man.folder.jre : '',
    },
  }

  importing.value = true
  error.value = undefined
  try {
    await importLauncherData(newMan)
    cancel()
  } catch (e) {
    error.value = e
  } finally {
    importing.value = false
  }
}

function onEnableFolder(folder: string) {
  included.value = included.value.includes(folder)
    ? included.value.filter((item) => item !== folder)
    : [...included.value, folder]
}
</script>

<style>
.v-stepper__content {
  padding: 0;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}

.v-stepper__wrapper {
  display: flex;
  flex-direction: column;
}

.v-stepper__step span {
  margin-right: 12px !important;
}

.v-stepper__step div {
  display: flex !important;
}
</style>

<style scoped>
.no-checkbox-hover :deep(.v-selection-control__input::before) {
  opacity: 0 !important;
}
</style>
