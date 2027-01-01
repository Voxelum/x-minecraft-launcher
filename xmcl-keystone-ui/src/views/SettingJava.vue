<template>
  <div class="flex flex-col gap-4">
    <!-- Java Memory Settings Card -->
    <SettingCard :title="t('java.memory')" icon="memory">
      <div class="d-flex align-center mb-3">
        <span class="font-weight-medium mr-3">{{ t('setting.memoryAssignment') }}</span>
        <v-spacer />
        <SettingJavaMemoryAssign :value="assignMemory" @input="assignMemory = $event" />
      </div>
      <SettingJavaMemory :assign-memory="assignMemory" v-model:min="minMem" v-model:max="maxMem" />
    </SettingCard>

    <!-- Java Profiles Card -->
    <SettingCard :title="t('setting.javaProfiles')" icon="dns">
      <!-- Java Preference -->
      <div class="flex flex-wrap items-center gap-3">
        <v-avatar
          size="40"
          rounded="lg"
          :color="preferredJava && preferredJava.valid ? 'primary' : 'surface-variant'"
          :variant="preferredJava && preferredJava.valid ? 'flat' : 'tonal'"
        >
          <span
            v-if="preferredJava && preferredJava.valid && preferredJava.majorVersion"
            class="text-subtitle-1 font-weight-bold"
          >
            {{ preferredJava.majorVersion }}
          </span>
          <v-icon v-else>smart_toy</v-icon>
        </v-avatar>
        <div class="flex-1 min-w-[160px]">
          <div class="text-subtitle-2 font-weight-medium">
            {{ t('setting.globalJava') }}
          </div>
          <div
            v-if="preferredJava && preferredJava.valid"
            class="text-caption text-medium-emphasis truncate"
          >
            Java {{ preferredJava.version }} — {{ preferredJava.path }}
          </div>
          <div v-else class="text-caption text-medium-emphasis">
            {{ t('setting.globalJavaHint') }}
          </div>
        </div>

        <JavaActions @added="javaPickerOpen = true" />

        <v-btn variant="tonal" color="primary" @click="showInstaller">
          <v-icon start>archive</v-icon>
          {{ t('setting.installJava') }}
        </v-btn>

        <v-menu v-model="javaPickerOpen" :close-on-content-click="false" location="bottom end">
          <template #activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" variant="tonal">
              <v-icon start>tune</v-icon>
              {{ t('java.change') }}
            </v-btn>
          </template>
          <v-card width="540" max-width="90vw" max-height="60vh" class="overflow-auto mt-3">
            <JavaList
              :value="preferredJava || emptyJava"
              :items="javas"
              :remove="onRemoveJava"
              @input="onPickJava"
            />
          </v-card>
        </v-menu>
      </div>

      <v-divider class="my-4" />

      <!-- Java Vendor Preference -->
      <SettingItemSelect
        v-model="preferredVendor"
        :title="t('setting.javaInstaller.preferredVendor')"
        :description="t('setting.javaInstaller.preferredVendorDescription')"
        :default-item="defaultPreferredJavaVendor"
        :items="vendors"
      />

      <v-divider class="my-4" />

      <!-- Global Default JVM Options & Prepend Command -->
      <div class="grid grid-cols-1 md:grid-cols-1 gap-4">
        <div>
          <div class="font-weight-medium mb-2">
            <v-icon start size="small">settings_applications</v-icon>
            {{ t('instance.vmOptions') }}
          </div>
          <v-text-field
            v-model="vmOptions"
            variant="outlined"
            density="compact"
            hide-details
            :placeholder="t('instance.vmOptionsHint')"
          />
        </div>
        <div>
          <div class="font-weight-medium mb-2">
            <v-icon start size="small">terminal</v-icon>
            {{ t('instance.prependCommand') }}
          </div>
          <v-text-field
            v-model="prependCommand"
            variant="outlined"
            density="compact"
            hide-details
            :placeholder="t('instance.prependCommandHint')"
          />
        </div>
      </div>

      <!-- Per-Java Override Button -->
      <div class="flex justify-end mt-4">
        <v-btn variant="tonal" color="primary" @click="perJavaDialogOpen = true">
          <v-icon start>tune</v-icon>
          {{ t('setting.javaPerVersionOverride') }}
        </v-btn>
      </div>
    </SettingCard>

    <!-- Per-Java Profiles Override Dialog -->
    <v-dialog v-model="perJavaDialogOpen" max-width="760" scrollable>
      <v-card max-height="70vh" class="flex flex-col">
        <v-card-title
          class="flex items-center gap-3 shrink-0 font-weight-bold"
          style="font-size: 1rem; margin-left: 4px"
        >
          <v-avatar size="32" color="primary" variant="tonal">
            <v-icon>dns</v-icon>
          </v-avatar>

          <span>{{ t('setting.javaPerVersionOverride') }}</span>

          <v-spacer />

          <v-btn icon variant="text" size="small" rounded="pill" @click="perJavaDialogOpen = false">
            <v-icon>close</v-icon>
          </v-btn>
        </v-card-title>

        <v-divider class="mx-4 mt-n2" />

        <v-card-text class="installed-java-content-layout pa-0 p-2.5">
          <v-list class="installed-java-list visible-scroll">
            <div
              v-for="(item, index) in javas"
              :key="item.path"
              class="java-profile-item"
              :class="{ 'has-divider': index !== javas.length - 1 }"
            >
              <v-list-item class="px-0" :color="item.valid ? 'primary' : 'error'">
                <template #prepend>
                  <v-avatar
                    rounded="lg"
                    :color="item.valid ? 'primary' : 'orange'"
                    :variant="item.valid ? 'flat' : 'tonal'"
                  >
                    <span class="font-weight-bold">
                      {{ item.majorVersion || '?' }}
                    </span>
                  </v-avatar>
                </template>

                <v-list-item-title v-if="item.valid" class="flex items-center gap-2">
                  Java {{ item.version }}
                  <v-chip
                    v-if="item.arch"
                    class="h-[20px]"
                    color="orange"
                    size="small"
                    label
                    variant="outlined"
                  >
                    {{ item.arch }}
                  </v-chip>
                  <v-chip
                    v-shared-tooltip="
                      () => t(item.isInternal ? 'java.internalJavaHint' : 'java.importedJavaHint')
                    "
                    class="installed-java-type h-[20px]"
                    :color="item.isInternal ? 'green' : 'blue'"
                    size="small"
                    label
                  >
                    {{ t(item.isInternal ? 'java.internalJava' : 'java.importedJava') }}
                  </v-chip>
                </v-list-item-title>
                <v-list-item-title v-else>
                  {{ t('java.invalid') }}
                </v-list-item-title>
                <v-list-item-subtitle class="mt-1">{{ item.path }}</v-list-item-subtitle>

                <template #append>
                  <div class="flex gap-2">
                    <v-btn
                      v-if="item.valid"
                      v-shared-tooltip="() => t('java.openFolder')"
                      icon
                      variant="text"
                      @click.stop="showItemInDirectory(item.path)"
                    >
                      <v-icon>folder_open</v-icon>
                    </v-btn>
                    <v-btn
                      v-shared-tooltip="() => t('shared.delete')"
                      icon
                      variant="text"
                      color="red"
                      @click.stop="onRemoveJava(item)"
                    >
                      <v-icon>delete</v-icon>
                    </v-btn>
                  </div>
                </template>
              </v-list-item>

              <div class="grid grid-cols-1 lg:grid-cols-1 gap-4 pl-14 pr-2 pt-3">
                <div>
                  <div class="font-weight-medium mb-2">
                    <v-icon start size="small">settings_applications</v-icon>
                    {{ t('instance.vmOptions') }}
                  </div>
                  <v-text-field
                    :model-value="item.vmOptions?.join(' ') ?? ''"
                    variant="outlined"
                    density="compact"
                    hide-details
                    :placeholder="getJavaVmOptionsMergeMode(item) === 'merge' && vmOptions ? vmOptions : t('instance.vmOptionsHint')"
                    @update:model-value="(value) => onVmOptionsChange(item, value)"
                  />
                </div>
                <div>
                  <div class="font-weight-medium mb-2">
                    <v-icon start size="small">merge_type</v-icon>
                    {{ t('setting.javaVmOptionsMergeMode') }}
                  </div>
                  <v-select
                    :model-value="getJavaVmOptionsMergeMode(item)"
                    :items="vmOptionsMergeModeItems"
                    item-title="text"
                    item-value="value"
                    variant="outlined"
                    density="compact"
                    hide-details
                    :aria-label="t('setting.javaVmOptionsMergeMode')"
                    @update:model-value="(value) => onVmOptionsMergeModeChange(item, value)"
                  />
                </div>
                <div>
                  <div class="font-weight-medium mb-2">
                    <v-icon start size="small">terminal</v-icon>
                    {{ t('instance.prependCommand') }}
                  </div>
                  <v-text-field
                    :model-value="item.prependCommand ?? ''"
                    variant="outlined"
                    density="compact"
                    hide-details
                    :placeholder="prependCommand || t('instance.prependCommandHint')"
                    @update:model-value="(value) => onPrependCommandChange(item, value)"
                  />
                </div>
              </div>
            </div>
          </v-list>
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { BaseServiceKey, getJavaVmOptionsMergeMode, JavaRecord } from '@xmcl/runtime-api'
import { useService } from '@/composables'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { javaVendors, kJavaContext } from '@/composables/java'
import { shouldClearPinOnRemove } from '@/util/javaPin'
import SettingCard from '@/components/SettingCard.vue'
import { kGlobalLaunchOptionsDraft, useGlobalSettings } from '@/composables/setting'
import { useEventListener } from '@vueuse/core'
import SettingJavaMemory from './SettingJavaMemory.vue'
import SettingJavaMemoryAssign from './SettingJavaMemoryAssign.vue'
import SettingItemSelect from '@/components/SettingItemSelect.vue'
import JavaList from './BaseSettingJavaList.vue'
import JavaActions from '@/components/JavaActions.vue'
import { useDialog } from '@/composables/dialog'

const { t } = useI18n()
const { showItemInDirectory } = useService(BaseServiceKey)
const {
  globalAssignMemory,
  globalMaxMemory,
  globalMinMemory,
  globalJava,
  globalPreferredJavaVendor,
  defaultPreferredJavaVendor,
  globalPrependCommand,
  globalVmOptions,
  setGlobalJavaSettings,
} = useGlobalSettings()
const { show: showInstaller } = useDialog('java-installer')
const { all: javas, update: updateJava, remove: removeJava } = injection(kJavaContext)

const javaPickerOpen = ref(false)
const perJavaDialogOpen = ref(false)
const emptyJava: JavaRecord = {
  path: '',
  version: '',
  majorVersion: 0,
  valid: false,
}
const preferredJavaPath = ref(globalJava.value)
const preferredJava = computed(() => javas.value.find((j) => j.path === preferredJavaPath.value))
const assignMemory = ref(globalAssignMemory.value)
const minMem = ref(globalMinMemory.value)
const maxMem = ref(globalMaxMemory.value)
const preferredVendor = ref(globalPreferredJavaVendor.value)
const sharedLaunchOptionsDraft = inject(kGlobalLaunchOptionsDraft, undefined)
const vmOptions = sharedLaunchOptionsDraft?.vmOptions ?? ref(globalVmOptions.value.join(' '))
const prependCommand = sharedLaunchOptionsDraft?.prependCommand ?? ref(globalPrependCommand.value)
const vendors = computed(() =>
  javaVendors.map((vendor) => ({
    text: vendor.title,
    value: vendor.uid,
    icon: vendor.icon,
  })),
)

function onPickJava(value: JavaRecord) {
  preferredJavaPath.value = value.path
  javaPickerOpen.value = false
  saveOnLeave()
}

function onPrependCommandChange(item: JavaRecord, value: string) {
  const trimmed = value.trim()
  updateJava(item, trimmed || undefined, item.vmOptions)
}

function onVmOptionsChange(item: JavaRecord, value: string) {
  const vmOptions = value.trim() ? value.trim().split(/\s+/) : undefined

  updateJava(item, item.prependCommand, vmOptions, getJavaVmOptionsMergeMode(item))
}

const vmOptionsMergeModeItems = computed(() => [
  { text: t('setting.javaVmOptionsMergeModeMerge'), value: 'merge' },
  { text: t('setting.javaVmOptionsMergeModeOnly'), value: 'only' },
])

function onVmOptionsMergeModeChange(item: JavaRecord, value: string) {
  updateJava(item, item.prependCommand, item.vmOptions, value as 'merge' | 'only')
}

async function onRemoveJava(value: JavaRecord) {
  if (shouldClearPinOnRemove(value.path, preferredJavaPath.value)) {
    preferredJavaPath.value = ''
    await save()
  }

  await removeJava(value, true)
}

onMounted(() => {
  assignMemory.value = globalAssignMemory.value
  minMem.value = globalMinMemory.value
  maxMem.value = globalMaxMemory.value
  preferredJavaPath.value = globalJava.value
  preferredVendor.value = globalPreferredJavaVendor.value
  vmOptions.value = globalVmOptions.value.join(' ')
  prependCommand.value = globalPrependCommand.value
})

function save() {
  return setGlobalJavaSettings({
    globalAssignMemory: assignMemory.value,
    globalMaxMemory: maxMem.value,
    globalMinMemory: minMem.value,
    globalJava: preferredJavaPath.value,
    globalPreferredJavaVendor: preferredVendor.value,
    globalVmOptions: vmOptions.value.trim() ? vmOptions.value.trim().split(/\s+/) : [],
    globalPrependCommand: prependCommand.value.trim(),
  })
}

// Save settings when the component is unmounted or the user leaves the page
function saveOnLeave() {
  save().catch((error) => console.error('Failed to save Java settings', error))
}

onUnmounted(saveOnLeave)
useEventListener('beforeunload', saveOnLeave)
</script>

<style scoped>
.java-profile-item.has-divider {
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  padding-bottom: 16px;
  margin-bottom: 16px;
}

.v-card {
  transition: all 0.2s ease;
}

.v-card:hover {
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

.installed-java-content-layout {
  display: flex;

  min-width: 0;
  min-height: 0;

  overflow: hidden;
}

.installed-java-list {
  background: transparent !important;
  padding: 0px 8px;

  width: 100%;

  overflow-y: auto;
  overflow-x: hidden;

  overscroll-behavior: contain;
  scroll-behavior: smooth;
}

.installed-java-list::-webkit-scrollbar-track {
  margin-bottom: 20px;
}

.installed-java-type {
  border-radius: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
