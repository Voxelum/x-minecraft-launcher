<template>
  <SettingCard id="java-card" title="Java" icon="coffee">
    <!-- Hero Java row -->
    <div class="java-hero flex flex-wrap items-center gap-3 px-2">
      <v-avatar size="48" rounded="lg" :color="heroAvatar.color" :variant="heroAvatar.variant">
        <span
          v-if="displayJava.path && displayJava.valid && displayJava.majorVersion"
          class="text-h6 font-weight-bold"
        >
          {{ displayJava.majorVersion }}
        </span>
        <v-icon v-else-if="displayJava.path">error_outline</v-icon>
        <v-icon v-else-if="autoIssue === 'no-java'">error_outline</v-icon>
        <v-icon v-else-if="autoIssue === 'no-match'">download</v-icon>
        <v-icon v-else>memory</v-icon>
      </v-avatar>

      <div class="flex-1 min-w-[160px]">
        <div class="flex items-center gap-2 text-subtitle-1 font-weight-medium">
          <template v-if="displayJava.path && displayJava.valid">
            Java {{ displayJava.version }}
            <v-chip v-if="displayJava.arch" size="x-small" color="orange" label variant="outlined">
              {{ displayJava.arch }}
            </v-chip>
            <v-chip
              v-if="isAuto"
              v-shared-tooltip="() => t('java.allocatedLong')"
              size="x-small"
              color="primary"
              label
              variant="tonal"
            >
              <v-icon start size="x-small">smart_toy</v-icon>
              {{ t('java.allocatedShort') }}
            </v-chip>
          </template>
          <template v-else-if="displayJava.path">
            <span class="text-error">{{ t('java.invalid') }}</span>
          </template>
          <template v-else-if="autoIssue === 'no-java'">
            <span class="text-error">{{ t('HomeJavaIssueDialog.missingJava') }}</span>
          </template>
          <template v-else-if="autoIssue === 'no-match'">
            <span class="text-warning">{{ t('launchBlocked.launchNoProperJava.title') }}</span>
          </template>
          <template v-else>
            {{ t('java.allocatedLong') }}
          </template>
        </div>
        <div
          v-if="displayJava.path"
          v-shared-tooltip="displayJava.path"
          class="text-caption text-medium-emphasis truncate"
        >
          {{ displayJava.path }}
        </div>
        <div v-else-if="autoIssue === 'no-java'" class="text-caption text-medium-emphasis">
          {{ t('HomeJavaIssueDialog.missingJavaHint') }}
        </div>
        <div v-else-if="autoIssue === 'no-match'" class="text-caption text-medium-emphasis">
          {{ t('installJre.name') }}
        </div>
        <div v-else class="text-caption text-medium-emphasis">
          {{ t('java.locationHint') }}
        </div>
      </div>

      <v-btn
        v-if="displayJava.path && displayJava.valid"
        v-shared-tooltip="() => t('java.openFolder')"
        icon
        variant="text"
        density="comfortable"
        size="small"
        @click="showItemInDirectory(displayJava.path)"
      >
        <v-icon>folder_open</v-icon>
      </v-btn>

      <v-divider vertical class="mx-1 my-2" />

      <JavaActions @added="pickerOpen = true" />

      <v-menu v-model="pickerOpen" :close-on-content-click="false" location="bottom end">
        <template #activator="{ props: menuProps }">
          <v-btn v-bind="menuProps" variant="tonal" size="small">
            <v-icon start size="small">tune</v-icon>
            {{ t('java.change') }}
          </v-btn>
        </template>
        <v-card width="540" max-width="90vw" max-height="60vh" class="overflow-auto mt-3">
          <JavaList :value="java" :items="javas" :remove="onRemoveJava" @input="onPickJava" />
        </v-card>
      </v-menu>
    </div>

    <BaseSettingJavaForgeZip
      v-if="
        (runtime.forge || runtime.neoForged) &&
        !runtime.fabricLoader &&
        !runtime.quiltLoader &&
        !isStandaloneServer
      "
      :key="instance.path"
    />

    <v-divider class="mx-2 my-4" />

    <!-- Memory subsection -->
    <div class="java-subheader flex items-center px-2 mb-5">
      <v-icon start color="primary" size="small">memory</v-icon>
      <span class="text-subtitle-1 font-weight-medium select-none flex items-center">
        {{ t('java.memory') }}
      </span>
      <BaseSettingGlobalLabel
        :global="isGlobalAssignMemory"
        @click="gotoSetting"
        @clear="resetAssignMemory"
      />
      <v-spacer />
      <SettingJavaMemoryAssign :value="assignMemory" @input="assignMemory = $event" />
    </div>
    <div class="px-2">
      <SettingJavaMemory :assign-memory="assignMemory" v-model:min="minMem" v-model:max="maxMem" />
    </div>

    <v-divider class="mx-2 my-4" />

    <!-- Advanced subsection -->
    <div class="java-subheader flex items-center px-2 mb-5">
      <v-icon color="primary" size="small" class="mr-2">code</v-icon>
      <span class="text-subtitle-1 font-weight-medium select-none">
        {{ t('setting.advancedJavaOptions') }}
      </span>
    </div>

    <div class="px-2 mt-4">
      <div class="font-weight-medium mb-2 flex items-center text-body-2">
        <v-icon start size="small">settings_applications</v-icon>
        {{ t('instance.vmOptions') }}
        <BaseSettingGlobalLabel
          :global="isGlobalVmOptions"
          @clear="resetVmOptions"
          @click="gotoSetting"
        />
      </div>
      <v-text-field
        :model-value="isGlobalVmOptions ? '' : vmOptions"
        variant="outlined"
        density="compact"
        hide-details
        :placeholder="isGlobalVmOptions ? vmOptions : t('instance.vmOptionsHint')"
        @update:model-value="(value) => (vmOptions = value)"
      />
    </div>
    <div class="px-2 mt-4">
      <div class="font-weight-medium mb-2 flex items-center text-body-2">
        <v-icon start size="small">merge_type</v-icon>
        {{ t('instance.vmOptionsMergeMode') }}
      </div>
      <v-select
        v-model="vmOptionsMergeMode"
        :items="vmOptionsMergeModeItems"
        item-title="text"
        item-value="value"
        variant="outlined"
        density="compact"
        hide-details
        class="setting-item-select"
        :aria-label="t('instance.vmOptionsMergeMode')"
      />
    </div>
    <div class="px-2 mt-4">
      <div class="font-weight-medium mb-2 flex items-center text-body-2">
        <v-icon start size="small">terminal</v-icon>
        {{ t('instance.prependCommand') }}
        <BaseSettingGlobalLabel
          :global="isGlobalPrependCommand"
          @clear="resetPrependCommand"
          @click="gotoSetting"
        />
      </div>
      <v-text-field
        v-model="prependCommand"
        v-shared-tooltip="() => t('instance.prependCommandHint')"
        variant="outlined"
        density="compact"
        hide-details
        :placeholder="t('instance.prependCommandHint')"
      />
    </div>

    <v-divider class="mx-2 my-4" />

    <div class="java-subheader flex items-center gap-2 px-2 mb-3">
      <v-icon color="primary" size="small">eco</v-icon>
      <div class="min-w-0 flex-1">
        <div class="text-subtitle-1 font-weight-medium select-none">
          {{ t('instance.vmVar') }}
        </div>
        <div class="text-caption text-medium-emphasis">
          {{ t('instance.vmVarHint') }}
        </div>
      </div>
      <v-btn color="primary" variant="text" size="small" border @click="onAddEnvVar">
        <v-icon start size="small">add</v-icon>
        {{ t('shared.add') }}
      </v-btn>
    </div>

    <div class="px-2">
      <EnvVarTableItem :env="allEnv" :readonly="readonlyEnv" @delete="onEnvVarDeleted" />
      <EnvVarAddItem v-if="adding" @clear="onEnvVarCleared" @add="onEnvVarAdded" />
    </div>
  </SettingCard>
</template>

<script lang="ts" setup>
import EnvVarAddItem from '@/components/EnvVarAddItem.vue'
import EnvVarTableItem from '@/components/EnvVarTableItem.vue'
import SettingCard from '@/components/SettingCard.vue'
import JavaActions from '@/components/JavaActions.vue'
import { useService } from '@/composables'
import { kInstanceJava } from '@/composables/instanceJava'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { BaseServiceKey, JavaRecord } from '@xmcl/runtime-api'
import { resolvePinChoice, shouldClearPinOnRemove } from '@/util/javaPin'
import { InstanceEditInjectionKey } from '../composables/instanceEdit'
import { kJavaContext } from '../composables/java'
import BaseSettingGlobalLabel from '@/components/BaseSettingGlobalLabel.vue'
import { kInstance } from '@/composables/instance'
import BaseSettingJavaForgeZip from './BaseSettingJavaForgeZip.vue'
import JavaList from './BaseSettingJavaList.vue'
import SettingJavaMemory from './SettingJavaMemory.vue'
import SettingJavaMemoryAssign from './SettingJavaMemoryAssign.vue'

const { t } = useI18n()
const { all: javas, remove: removeJava } = injection(kJavaContext)
const { instance } = injection(kInstance)
// The Forge ZIP index agent is only attached on client launches
// (LaunchService), so the toggle is meaningless on dedicated servers.
const isStandaloneServer = computed(() => instance.value.instanceType === 'serverInstance')
const runtime = computed(() => instance.value.runtime)
const { java: selectedJava, status: javaStatus } = injection(kInstanceJava)
const { showItemInDirectory } = useService(BaseServiceKey)

const pickerOpen = ref(false)

function onPickJava(value: JavaRecord) {
  const next = resolvePinChoice(value)
  if (next === undefined) {
    java.value = undefined
  } else {
    // Preserve the full record so the picker shows correct metadata even
    // before the next java-status refresh round-trips.
    java.value = value
  }
  pickerOpen.value = false
}

async function onRemoveJava(value: JavaRecord) {
  if (shouldClearPinOnRemove(value.path, javaPath.value)) {
    java.value = undefined
  }

  await removeJava(value, true)
}

const {
  isGlobalAssignMemory,
  isGlobalVmOptions,
  assignMemory,
  isGlobalPrependCommand,
  prependCommand,
  env,
  globalEnv,
  resetPrependCommand,
  resetAssignMemory,
  resetVmOptions,
  maxMemory: maxMem,
  vmOptions,
  vmOptionsMergeMode,
  minMemory: minMem,
  javaPath,
} = injection(InstanceEditInjectionKey)

const vmOptionsMergeModeItems = computed(() => [
  { text: t('instance.vmOptionsMergeModeFollowJavaProfile'), value: 'followJavaProfile' },
  {
    text: t('instance.vmOptionsMergeModeMergeGlobalAndJavaProfile'),
    value: 'mergeGlobalAndJavaProfile',
  },
  {
    text: t('instance.vmOptionsMergeModeMergeGlobalAndLocal'),
    value: 'mergeGlobalAndLocal',
  },
  { text: t('instance.vmOptionsMergeModeMergeJavaProfile'), value: 'mergeJavaProfileAndLocal' },
  { text: t('instance.vmOptionsMergeModeOnlyLocal'), value: 'onlyLocal' },
])

const allEnv = computed(() => ({
  ...globalEnv.value,
  ...env.value,
}))
const readonlyEnv = computed(() => {
  const envs = { ...globalEnv.value }
  for (const e in envs) {
    if (env.value[e] !== undefined) {
      delete envs[e]
    }
  }
  return Object.keys(envs)
})

const java = computed({
  get: () =>
    javas.value.find((v) => v.path === javaPath.value) || {
      path: '',
      valid: false,
      majorVersion: 0,
      version: '',
    },
  set: (v: JavaRecord | undefined) => {
    javaPath.value = v?.path ?? ''
  },
})

// When the user has not pinned a Java (auto mode), fall back to whatever
// the launcher would actually run with. `selectedJava` from kInstanceJava is
// resolved by the same logic used at launch time, so the user can see what
// will be picked instead of a generic "system default" placeholder.
const isAuto = computed(() => !javaPath.value)
const displayJava = computed<
  JavaRecord & {
    path: string
    valid: boolean
    majorVersion: number
    version: string
  }
>(() => {
  if (!isAuto.value) return java.value as any
  const auto = selectedJava.value
  if (auto && auto.path) {
    return {
      ...auto,
      valid: auto.valid !== false,
    } as any
  }
  return java.value as any
})

// In auto mode the resolver may decide no installed Java is compatible (e.g.
// the version needs Java 25 but only 18/21 are installed). Surface that to
// the user instead of pretending we'd "use system default": show a missing
// state when no Java is installed at all, or an install-pending hint when
// some Java exists but none satisfies the requirement.
const autoIssue = computed<'none' | 'no-java' | 'no-match'>(() => {
  if (!isAuto.value) return 'none'
  const stat = javaStatus.value
  if (!stat) return 'none'
  if (stat.noJava) return 'no-java'
  if (!stat.java) return 'no-match'
  return 'none'
})

const heroAvatar = computed(() => {
  if (displayJava.value.path && displayJava.value.valid) {
    return { color: 'primary', variant: 'flat' as const }
  }
  if (displayJava.value.path) {
    return { color: 'error', variant: 'tonal' as const }
  }
  if (autoIssue.value === 'no-java') {
    return { color: 'error', variant: 'tonal' as const }
  }
  if (autoIssue.value === 'no-match') {
    return { color: 'warning', variant: 'tonal' as const }
  }
  return { color: 'surface-variant', variant: 'tonal' as const }
})

const { push } = useRouter()
const gotoSetting = () => {
  push('/setting')
}

const adding = ref(false)
function onAddEnvVar() {
  adding.value = true
}
function onEnvVarCleared() {
  adding.value = false
}
function onEnvVarAdded(key: string, value: string) {
  adding.value = false
  if (key === '') return
  env.value = { ...env.value, [key]: value }
}
function onEnvVarDeleted(key: string) {
  const { [key]: _, ...rest } = env.value
  env.value = rest
}
</script>

<style scoped>
.java-hero {
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.03);
  padding-top: 12px;
  padding-bottom: 12px;
}
</style>

<style>
.v-textarea.v-text-field--enclosed .v-text-field__slot textarea {
  word-break: break-all;
}
</style>
