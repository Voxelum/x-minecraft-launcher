<template>
  <div class="aot-panel mt-4">
    <div class="aot-panel__header">
      <v-avatar
        size="36"
        rounded="lg"
        :color="statusAvatar.color"
        variant="tonal"
        class="aot-panel__avatar"
      >
        <v-icon size="20">{{ statusAvatar.icon }}</v-icon>
      </v-avatar>

      <div class="min-w-0 flex-1">
        <div class="text-subtitle-2 font-weight-medium select-none">
          {{ t('aot.enable') }}
        </div>
        <div class="text-caption mt-0.5" :class="descriptionClass">
          {{ descriptionText }}
        </div>
      </div>

      <v-switch
        class="aot-panel__switch flex-shrink-0"
        :model-value="switchValue"
        :aria-label="t('aot.enable')"
        :disabled="switchDisabled"
        :loading="pendingAot !== undefined"
        :color="isStaleEnabled ? 'warning' : 'primary'"
        hide-details
        density="compact"
        @update:model-value="toggleAot(!!$event)"
      />
    </div>

    <v-progress-linear
      v-if="isTraining"
      indeterminate
      rounded
      height="3"
      class="mt-3"
      :color="aotPhase === 'stuck' ? 'warning' : 'primary'"
    />

    <div
      v-if="aotNotice && !isTraining"
      role="status"
      class="aot-panel__notice mt-3"
      :class="`aot-panel__notice--${noticeTone}`"
    >
      <v-icon size="16" class="flex-shrink-0 mt-0.5">{{ noticeIcon }}</v-icon>
      <span class="text-caption flex-1 min-w-0">{{ t('aot.' + aotNotice) }}</span>
      <v-btn
        icon
        variant="text"
        size="x-small"
        density="compact"
        :aria-label="t('shared.close')"
        @click="dismissAot"
      >
        <v-icon size="14">close</v-icon>
      </v-btn>
    </div>

    <div
      v-if="cacheError"
      role="alert"
      class="aot-panel__notice aot-panel__notice--error mt-3"
    >
      <v-icon size="16" class="flex-shrink-0 mt-0.5">error_outline</v-icon>
      <span class="text-caption flex-1 min-w-0">{{ t('shared.failed') }}</span>
    </div>

    <div v-if="showActionBar" class="aot-panel__actions mt-3">
      <v-btn
        v-if="isTraining"
        size="small"
        :color="aotPhase === 'stuck' ? 'error' : 'warning'"
        variant="tonal"
        @click="requestAotStop"
      >
        <v-icon start size="small">{{ aotPhase === 'stuck' ? 'stop_circle' : 'stop' }}</v-icon>
        {{ aotPhase === 'stuck' ? t('launch.forceKill') : t('aot.cancel') }}
      </v-btn>

      <v-btn
        v-if="canRetrain"
        size="small"
        color="primary"
        variant="tonal"
        :disabled="cacheBusy"
        @click="requestAotTraining"
      >
        <v-icon start size="small">refresh</v-icon>
        {{ t('aot.retry') }}
      </v-btn>

      <div class="flex-1" />

      <template v-if="showCacheActions">
        <v-btn
          v-if="cachePaths.length === 1"
          v-shared-tooltip="singleCacheTooltip"
          size="small"
          variant="text"
          color="error"
          :disabled="clearDisabled"
          :loading="clearingCache"
          @click="cacheToRemove = cachePaths[0]"
        >
          <v-icon start size="small">delete_outline</v-icon>
          {{ t('aotControls.clear') }}
        </v-btn>

        <v-menu v-else location="bottom end">
          <template #activator="{ props: menuProps }">
            <v-btn
              v-bind="menuProps"
              v-shared-tooltip="multiCacheTooltip"
              size="small"
              variant="text"
              color="error"
              :disabled="clearDisabled"
              :loading="clearingCache"
            >
              <v-icon start size="small">delete_outline</v-icon>
              {{ t('aotControls.clear') }} ({{ cachePaths.length }})
              <v-icon end size="small">arrow_drop_down</v-icon>
            </v-btn>
          </template>
          <v-list density="compact" max-width="340">
            <v-list-item
              v-for="(path, idx) in cachePaths"
              :key="path"
              v-shared-tooltip="path"
              @click="cacheToRemove = path"
            >
              <template #prepend>
                <v-icon size="small" color="error">delete_outline</v-icon>
              </template>
              <v-list-item-title class="text-body-2 font-mono">
                {{ formatCacheLabel(path, idx) }}
              </v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </template>
    </div>

    <SimpleDialog
      :model-value="!!cacheToRemove"
      :title="t('aotControls.clear')"
      :confirm="t('shared.delete')"
      confirm-icon="delete"
      color="error"
      :width="480"
      @update:model-value="cacheToRemove = undefined"
      @confirm="removeCache"
    >
      <div class="text-body-2 mb-3">{{ t('aotControls.confirm') }}</div>
      <div class="rounded-lg bg-[rgba(var(--v-theme-on-surface),0.05)] px-3 py-2.5">
        <div class="text-caption text-medium-emphasis break-all select-all font-mono">
          {{ cacheToRemove }}
        </div>
      </div>
    </SimpleDialog>
  </div>
</template>

<script lang="ts" setup>
import SimpleDialog from '@/components/SimpleDialog.vue'
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { getAotNoticeIcon, getAotNoticeTone } from '@/util/aotUi'
import { injection } from '@/util/inject'
import { LaunchServiceKey } from '@xmcl/runtime-api'

const { t } = useI18n()
const { instance: activeInstance } = injection(kInstance)
const {
  aotReason,
  aotPhase,
  aotNotice,
  setAot,
  requestAotTraining,
  requestAotStop,
  dismissAot,
} = injection(kInstanceLaunch)

const { listAotCaches, clearAotCache } = useService(LaunchServiceKey)
const cacheInfo = ref<Awaited<ReturnType<typeof listAotCaches>>>()
const pendingAot = ref<boolean>()
const cacheToRemove = ref<string>()
const clearingCache = ref(false)
const cacheError = ref(false)

const cacheBusy = computed(() => clearingCache.value || pendingAot.value !== undefined)
const isTraining = computed(() => !!aotPhase.value)
const isIncompatible = computed(() => !!aotReason.value && aotReason.value !== 'busy')
const isStaleEnabled = computed(() => !!activeInstance.value.vanillaAot && isIncompatible.value && !isTraining.value)
const cachePaths = computed(() => cacheInfo.value?.paths ?? [])
const showCacheActions = computed(() => !isIncompatible.value && cachePaths.value.length > 0)

const switchValue = computed(
  () => pendingAot.value ?? (isTraining.value || !!activeInstance.value.vanillaAot),
)
const switchDisabled = computed(
  () => cacheBusy.value || isTraining.value || (!!aotReason.value && !activeInstance.value.vanillaAot),
)
const canRetrain = computed(
  () => !!activeInstance.value.vanillaAot && !aotReason.value && !isTraining.value,
)
const clearDisabled = computed(
  () => cacheBusy.value || isTraining.value || aotReason.value === 'busy' || !showCacheActions.value,
)
const showActionBar = computed(() => isTraining.value || canRetrain.value || showCacheActions.value)

const descriptionText = computed(() => t('aot.' + (aotPhase.value || aotReason.value || 'hint')))
const descriptionClass = computed(() => {
  if (aotPhase.value === 'stuck' || isStaleEnabled.value) return 'text-warning'
  if (isTraining.value) return 'text-primary'
  return 'text-medium-emphasis'
})

const statusAvatar = computed(() => {
  if (aotPhase.value === 'stuck' || isStaleEnabled.value) {
    return { color: 'warning', icon: 'warning_amber' }
  }
  if (isTraining.value || (activeInstance.value.vanillaAot && !isIncompatible.value)) {
    return { color: 'primary', icon: 'bolt' }
  }
  return { color: 'surface-variant', icon: 'bolt' }
})

const noticeTone = computed(() => getAotNoticeTone(aotNotice.value))
const noticeIcon = computed(() => getAotNoticeIcon(noticeTone.value))

const singleCacheTooltip = computed(() => {
  const p = cachePaths.value[0]
  return p ? `${t('aotControls.clear')} · ${p}` : t('aotControls.clear')
})
const multiCacheTooltip = computed(() => {
  const dir = cacheInfo.value?.directory
  return dir ? `${t('aotControls.clear')} · ${dir}` : t('aotControls.clear')
})

function formatCacheLabel(filePath: string, index: number) {
  const base = filePath.split(/[\\/]/).pop() || filePath
  if (base.length <= 28) return base
  return `${base.slice(0, 10)}…${base.slice(-10)} (#${index + 1})`
}

async function refreshCaches() {
  const version = activeInstance.value.runtime.minecraft
  if (!version) return
  const result = await listAotCaches(version)
  if (version === activeInstance.value.runtime.minecraft) cacheInfo.value = result
  return result
}

watch(
  [() => activeInstance.value.path, () => activeInstance.value.runtime.minecraft, aotPhase],
  async () => {
    cacheToRemove.value = undefined
    cacheInfo.value = undefined
    cacheError.value = false
    if (!aotPhase.value) {
      await refreshCaches().catch(() => { cacheError.value = true })
    }
  },
  { immediate: true },
)

async function toggleAot(enabled: boolean) {
  if (cacheBusy.value) return
  const instance = activeInstance.value
  pendingAot.value = enabled
  cacheError.value = false
  try {
    if (!enabled) return await setAot('off')
    const info = await refreshCaches()
    if (!info || instance.path !== activeInstance.value.path) return
    if (info.paths.length) await setAot('use')
    else requestAotTraining()
  } catch {
    cacheError.value = true
  } finally {
    pendingAot.value = undefined
  }
}

async function removeCache() {
  const path = cacheToRemove.value
  cacheToRemove.value = undefined
  if (!path || !cacheInfo.value?.paths.includes(path) || clearDisabled.value) return
  clearingCache.value = true
  cacheError.value = false
  try {
    const instancePath = activeInstance.value.path
    const version = activeInstance.value.runtime.minecraft
    await clearAotCache({ version, path })
    const remaining = await refreshCaches()
    if (
      remaining?.paths.length === 0 &&
      activeInstance.value.path === instancePath &&
      activeInstance.value.runtime.minecraft === version
    ) {
      await setAot('off')
    }
  } catch {
    cacheError.value = true
  } finally {
    clearingCache.value = false
  }
}
</script>

<style scoped>
.aot-panel {
  border-radius: 8px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  background-color: rgba(var(--v-theme-on-surface), 0.025);
  padding: 12px 14px;
}
.aot-panel__header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.aot-panel__avatar {
  flex-shrink: 0;
  margin-top: 2px;
}
.aot-panel__switch {
  margin-top: -2px;
}
.aot-panel__notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border-radius: 6px;
  padding: 8px 10px;
}
.aot-panel__notice--success {
  background-color: rgba(var(--v-theme-success), 0.12);
  color: rgb(var(--v-theme-success));
}
.aot-panel__notice--warning {
  background-color: rgba(var(--v-theme-warning), 0.12);
  color: rgb(var(--v-theme-warning));
}
.aot-panel__notice--error {
  background-color: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
}
.aot-panel__notice--info {
  background-color: rgba(var(--v-theme-primary), 0.1);
  color: rgb(var(--v-theme-primary));
}
.aot-panel__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.06);
}
</style>
