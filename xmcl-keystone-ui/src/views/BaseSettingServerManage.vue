<template>
  <SettingCard
    class="base-setting-card--wide"
    :title="t('server.target')"
    icon="dns"
    data-testid="server-target-selector"
  >
    <div class="flex flex-wrap items-center gap-3 px-4 py-3">
      <v-btn-toggle
        v-model="target"
        mandatory
        divided
        variant="outlined"
        color="primary"
      >
        <v-btn value="local" prepend-icon="computer" data-testid="server-target-local">
          {{ t('server.targetLocal') }}
        </v-btn>
        <v-btn
          v-if="showTogetherTarget"
          value="together"
          prepend-icon="hub"
          data-testid="server-target-together"
        >
          {{ t('server.targetTogether') }}
        </v-btn>
        <v-btn value="remote" prepend-icon="cloud" data-testid="server-target-remote">
          {{ remoteLabel }}
        </v-btn>
      </v-btn-toggle>
      <span class="text-sm opacity-60">
        {{
          target === 'local'
            ? t('server.targetLocalHint')
            : target === 'remote'
              ? t('server.targetRemoteHint')
              : t('server.targetTogetherHint')
        }}
      </span>
    </div>
    <BaseSettingServerRemote v-if="target === 'remote'" />
  </SettingCard>

  <!-- Gentle Local -> Together migration nudge once local setup/world exists -->
  <v-card
    v-if="showLocalToTogetherNudge"
    class="base-setting-card--wide local-together-nudge pa-4"
    variant="tonal"
    color="primary"
    data-testid="local-to-together-nudge"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-start gap-3 min-w-0 flex-1">
        <v-avatar size="36" color="primary" variant="flat" class="shrink-0 mt-0.5">
          <v-icon size="20">cloud_upload</v-icon>
        </v-avatar>
        <div class="min-w-0 flex-1">
          <div class="text-sm font-semibold">
            {{ t('dedicatedServer.localNudgeTitle') }}
          </div>
          <div class="mt-0.5 text-xs opacity-80 leading-relaxed">
            {{ localNudgeDescription }}
          </div>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <v-btn
          color="primary"
          variant="flat"
          size="small"
          append-icon="arrow_forward"
          data-testid="local-to-together-nudge-cta"
          @click="target = 'together'"
        >
          {{ t('dedicatedServer.localNudgeAction') }}
        </v-btn>
        <v-btn
          icon="close"
          size="x-small"
          variant="text"
          :aria-label="t('shared.close')"
          @click="dismissNudge"
        />
      </div>
    </div>
  </v-card>

  <BaseSettingServerTogether
    v-if="target === 'together' && showTogetherTarget"
    @edit-local-mods="target = 'local'"
  />

  <template v-if="target !== 'together'">
    <BaseSettingServerRun :key="target" :target="target" />

    <!-- System service manager tucked under an expandable Advanced card so core setup stays first -->
    <SettingCard
      class="base-setting-card--wide"
      data-testid="server-service-advanced-card"
    >
      <button
        type="button"
        class="advanced-service-toggle flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left"
        data-testid="server-service-advanced-toggle"
        @click="serviceExpanded = !serviceExpanded"
      >
        <v-icon size="18" class="opacity-75">settings_system_daydream</v-icon>
        <span class="text-sm font-medium">{{ t('server.serviceManager') }}</span>
        <v-chip size="x-small" variant="tonal" class="opacity-75">
          {{ t('dedicatedServer.advancedBadge') }}
        </v-chip>
        <v-spacer />
        <v-icon size="18" class="opacity-70">
          {{ serviceExpanded ? 'expand_less' : 'expand_more' }}
        </v-icon>
      </button>
      <v-expand-transition>
        <div v-if="serviceExpanded" class="mt-3">
          <BaseSettingServerService :target="target" embedded />
        </div>
      </v-expand-transition>
    </SettingCard>
  </template>
</template>

<script setup lang="ts">
import SettingCard from '@/components/SettingCard.vue'
import { useService } from '@/composables'
import { useDedicatedServerBindings, useDedicatedServersFeatureEnabled } from '@/composables/dedicatedServerBindings'
import { kInstance } from '@/composables/instance'
import { kInstanceServerLaunch } from '@/composables/instanceServerLaunch'
import { kRemoteServer, useRemoteServer } from '@/composables/remoteServer'
import { injection } from '@/util/inject'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalLocalMigrationSummary,
} from '@xmcl/runtime-api'
import { useLocalStorage } from '@vueuse/core'
import BaseSettingServerRemote from './BaseSettingServerRemote.vue'
import BaseSettingServerRun from './BaseSettingServerRun.vue'
import BaseSettingServerService from './BaseSettingServerService.vue'
import BaseSettingServerTogether from './BaseSettingServerTogether.vue'

type ServerTarget = 'local' | 'remote' | 'together'

const { t } = useI18n()
const { path, instance } = injection(kInstance)
const serverLaunch = injection(kInstanceServerLaunch)
const showTogetherTarget = useDedicatedServersFeatureEnabled()
const dedicatedService = useService(DedicatedRentalServiceKey)
const { bindings } = useDedicatedServerBindings()
const remote = useRemoteServer(path, instance)
provide(kRemoteServer, remote)

const targets = useLocalStorage<Record<string, ServerTarget>>('instanceServerTargets', {})
const dismissedNudges = useLocalStorage<Record<string, boolean>>('togetherLocalNudgeDismissed', {})

const target = computed<ServerTarget>({
  get: () => {
    const saved = targets.value[path.value] ?? 'local'
    if (saved === 'together' && !showTogetherTarget.value) {
      return 'local'
    }
    return saved
  },
  set: (value: ServerTarget) => {
    targets.value = { ...targets.value, [path.value]: value }
    serverLaunch.target.value = value
  },
})

const remoteLabel = computed(() => instance.value.remoteServer?.name || instance.value.remoteServer?.host || t('server.targetRemote'))
const serviceExpanded = ref(false)
const localSummary = ref<DedicatedRentalLocalMigrationSummary>()

watch(
  [path, () => instance.value.serverConfig?.service.enabled],
  ([, enabled]) => {
    serviceExpanded.value = enabled === true
  },
  { immediate: true },
)

async function refreshLocalSummary() {
  if (!showTogetherTarget.value || !path.value) {
    localSummary.value = undefined
    return
  }
  try {
    localSummary.value = await dedicatedService.inspectLocalServerMigration(path.value)
  } catch {
    localSummary.value = undefined
  }
}

watch(
  [path, target, () => instance.value.serverConfig],
  ([, currentTarget]) => {
    if (currentTarget === 'local') {
      void refreshLocalSummary()
    }
  },
  { immediate: true },
)

const isAlreadyBoundToTogether = computed(() =>
  Object.values(bindings.value).includes(path.value),
)

const showLocalToTogetherNudge = computed(() => {
  if (target.value !== 'local' || !showTogetherTarget.value) return false
  if (isAlreadyBoundToTogether.value) return false
  if (dismissedNudges.value[path.value]) return false
  const s = localSummary.value
  if (!s) return false
  return s.eulaAccepted || !!s.localServerWorld || (s.selectedModCount ?? 0) > 0
})

const localNudgeDescription = computed(() => {
  const s = localSummary.value
  const parts: string[] = []
  if (s?.selectedModCount !== undefined) {
    parts.push(t('dedicatedServer.migrationModsShort', { count: s.selectedModCount }))
  }
  if (s && s.configFileCount > 0) {
    parts.push(t('dedicatedServer.migrationConfigsShort', { count: s.configFileCount }))
  }
  if (s?.localServerWorld) {
    parts.push(t('dedicatedServer.migrationLocalWorldShort'))
  }
  if (parts.length > 0) {
    return t('dedicatedServer.localNudgeDescriptionWithAssets', { assets: parts.join(' · ') })
  }
  return t('dedicatedServer.localNudgeDescription')
})

function dismissNudge() {
  dismissedNudges.value = { ...dismissedNudges.value, [path.value]: true }
}

watch(target, (value) => { serverLaunch.target.value = value }, { immediate: true })
</script>

<style scoped>
.local-together-nudge {
  border-radius: var(--card-radius, 16px);
  border: 1px solid rgba(var(--v-theme-primary), 0.28);
}

.advanced-service-toggle {
  appearance: none;
  background: transparent;
  border: none;
  color: inherit;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.advanced-service-toggle:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
}
</style>
