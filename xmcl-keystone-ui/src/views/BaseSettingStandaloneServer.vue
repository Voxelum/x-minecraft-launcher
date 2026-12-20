<template>
  <SettingCard :title="t('version.name', 2)" icon="layers">
    <template v-if="setup === 'missingLoader' || setup === 'missingFiles'">
      <div class="text-caption opacity-70">
        {{ setup === 'missingLoader' ? t('server.packLoaderHint') : t('server.packBundledHint') }}
      </div>
      <ModloaderSelector :data="data" :versions="[]" :show-local="false" server-only />
    </template>
    <template v-else-if="setup">
      <div class="d-flex flex-column gap-1">
        <div class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:minecraft</v-icon>
          <span>Minecraft {{ instance.runtime.minecraft }}</span>
        </div>
        <div v-if="instance.runtime.forge" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:forge</v-icon>
          <span>Forge {{ instance.runtime.forge }}</span>
        </div>
        <div v-if="instance.runtime.neoForged" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:neoForged</v-icon>
          <span>NeoForge {{ instance.runtime.neoForged }}</span>
        </div>
        <div v-if="instance.runtime.fabricLoader" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:fabric</v-icon>
          <span>Fabric {{ instance.runtime.fabricLoader }}</span>
        </div>
        <div v-if="instance.runtime.quiltLoader" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:quilt</v-icon>
          <span>Quilt {{ instance.runtime.quiltLoader }}</span>
        </div>
      </div>
      <div class="text-caption opacity-70 mt-4">
        {{ setupHint }}
      </div>
    </template>
  </SettingCard>

  <SettingCard
    :title="t('server.propertiesTitle')"
    :subtitle="t('dedicatedServer.settingsNextStartHint')"
    icon="dns"
  >
    <template #header-action>
      <v-btn
        color="primary"
        prepend-icon="save"
        :disabled="!propertiesDirty || savingProperties"
        :loading="savingProperties"
        @click="saveProperties"
      >
        {{ t('shared.save') }}
      </v-btn>
    </template>

    <div class="flex flex-col flex-wrap gap-4">
      <v-text-field
        v-model="properties['motd']"
        :label="t('server.motd')"
        variant="outlined"
        density="compact"
        hide-details
        class="flex-grow-1"
        style="min-width: 12rem"
      />

      <div class="d-flex flex-row flex-wrap gap-4">
        <v-text-field
          v-model="properties['max-players']"
          :label="t('server.maxPlayers')"
          placeholder="20"
          type="number"
          variant="outlined"
          density="compact"
          hide-details
          style="max-width: 10rem"
        />
        <v-text-field
          v-model="properties['server-ip']"
          :label="t('server.ipAddress')"
          placeholder="localhost"
          type="text"
          variant="outlined"
          density="compact"
          hide-details
        />
        <v-text-field
          v-model="properties['server-port']"
          :label="t('server.port')"
          placeholder="25565"
          type="number"
          variant="outlined"
          density="compact"
          hide-details
          style="max-width: 10rem"
        />

        <div class="flex flex-row flex-grow-1 gap-4">
          <v-select
            v-model="properties['difficulty']"
            :items="difficultyOptions"
            :label="t('server.difficulty')"
            variant="outlined"
            density="compact"
            hide-details
            style="max-width: 10rem"
          />

          <div
            v-if="properties['white-list'] === 'true'"
            class="d-flex flex-row gap-4"
            style="min-width: 20rem; max-width: 24rem"
          >
            <v-text-field
              v-model="whitelistName"
              :aria-label="t('server.whitelist')"
              variant="outlined"
              density="compact"
              hide-details
              class="flex-grow-1"
              @keydown.enter.prevent="addWhitelistPlayer"
            />

            <v-btn
              color="primary"
              icon="add"
              size="small"
              variant="text"
              :aria-label="t('shared.add')"
              :loading="whitelistBusy"
              :disabled="!whitelistName.trim()"
              @click="addWhitelistPlayer"
            />
          </div>

          <v-spacer />

          <v-switch
            :model-value="properties['white-list'] === 'true'"
            :label="t('server.whitelist')"
            color="primary"
            density="compact"
            hide-details
            class="mr-1"
            @update:model-value="properties['white-list'] = $event ? 'true' : 'false'"
          />
        </div>
      </div>

      <!-- Whitelist management: only meaningful while the toggle is on. -->
      <div v-if="properties['white-list'] === 'true'">
        <v-divider v-if="whitelistPlayers.length > 0" class="mb-3" />

        <div
          v-for="player in whitelistPlayers"
          :key="player.uuid || player.name"
          class="d-flex flex-row items-center gap-2"
        >
          <v-icon size="small" class="opacity-70">person</v-icon>
          <span class="text-body-2">{{ player.name }}</span>
          <v-btn
            icon="close"
            size="x-small"
            variant="text"
            :aria-label="t('shared.remove')"
            :disabled="whitelistBusy"
            @click="removeWhitelistPlayer(player)"
          />
        </div>

        <v-divider v-if="whitelistPlayers.length > 0" class="mt-3" />
      </div>

      <!-- Every other key defined in server.properties, sorted alphabetically. -->
      <div v-if="extraPropertyKeys.length > 0" class="server-properties-extra mt-3">
        <div v-for="key in extraPropertyKeys" :key="key" class="server-properties-extra__row">
          <div class="server-properties-extra__label">{{ propertyLabel(key) }}</div>
          <v-spacer />
          <v-switch
            v-if="properties[key] === 'true' || properties[key] === 'false'"
            :model-value="properties[key] === 'true'"
            color="primary"
            density="compact"
            hide-details
            :aria-label="propertyLabel(key)"
            @update:model-value="properties[key] = $event ? 'true' : 'false'"
          />
          <v-text-field
            v-else
            v-model="properties[key]"
            variant="outlined"
            density="compact"
            hide-details
            :aria-label="propertyLabel(key)"
            class="flex-grow-1"
            style="max-width: 15rem"
          />
        </div>
      </div>
    </div>
  </SettingCard>

  <SettingCard :title="t('setting.minecraftOptions')" icon="tune">
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <div class="font-weight-medium mb-2 flex items-center">
          <v-icon start size="small">play_arrow</v-icon>
          {{ t('instance.preExecCommand') }}
          <BaseSettingGlobalLabel
            :global="isGlobalPreExecuteCommand"
            @clear="resetPreExecuteCommand"
            @click="gotoSetting"
          />
        </div>
        <v-text-field
          v-model="preExecuteCommand"
          variant="outlined"
          density="compact"
          hide-details
          :placeholder="t('instance.preExecCommandHint')"
        />
      </div>
      <div>
        <div class="font-weight-medium mb-2 flex items-center">
          <v-icon start size="small">tune</v-icon>
          {{ t('instance.mcOptions') }}
          <BaseSettingGlobalLabel
            :global="isGlobalMcOptions"
            @clear="resetMcOptions"
            @click="gotoSetting"
          />
        </div>
        <v-text-field
          v-model="mcOptions"
          variant="outlined"
          density="compact"
          hide-details
          :placeholder="t('instance.mcOptionsHint')"
        />
      </div>
    </div>
  </SettingCard>

  <SettingCard :title="t('instance.launchArguments')" icon="preview">
    <div class="flex flex-wrap items-center gap-2">
      <span class="font-weight-medium">{{ t('shared.server') }}</span>
      <v-divider vertical class="mx-1" />
      <v-btn
        v-shared-tooltip="() => t('instance.launchArguments')"
        icon
        variant="text"
        density="comfortable"
        @click="openPreview"
      >
        <v-icon>print</v-icon>
      </v-btn>
    </div>
  </SettingCard>

  <LaunchArgumentsPreviewDialog v-model="isPreviewShown" :preview="preview" />
</template>

<script setup lang="ts">
import SettingCard from '@/components/SettingCard.vue'
import BaseSettingGlobalLabel from '@/components/BaseSettingGlobalLabel.vue'
import LaunchArgumentsPreviewDialog from '@/components/LaunchArgumentsPreviewDialog.vue'
import ModloaderSelector from '@/components/ModloaderSelector.vue'
import { kInstance } from '@/composables/instance'
import { InstanceEditInjectionKey } from '@/composables/instanceEdit'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { useNotifier } from '@/composables/notifier'
import { useService } from '@/composables/service'
import { kUserContext } from '@/composables/user'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { LaunchServiceKey, type ServerWhitelistPlayer } from '@xmcl/runtime-api'
import { vSharedTooltip } from '@/directives/sharedTooltip'

const { t } = useI18n()
const { instance, path } = injection(kInstance)
const { data, mcOptions, vmOptions, javaPath, isGlobalMcOptions, isGlobalVmOptions, preExecuteCommand, isGlobalPreExecuteCommand, resetPreExecuteCommand, resetMcOptions } =
  injection(InstanceEditInjectionKey)
const { push } = useRouter()
const gotoSetting = () => {
  push('/setting')
}
const { userProfile } = injection(kUserContext)
const { generateLaunchOptions } = injection(kInstanceLaunch)
const {
  generateServerPackArguments,
  getServerPackSetup,
  getServerProperties,
  setServerProperty,
  getServerWhitelist,
  addServerWhitelistPlayer,
  removeServerWhitelistPlayer,
} = useService(LaunchServiceKey)
const { notify } = useNotifier()
const preview = ref<string[]>([])
const isPreviewShown = ref(false)
const setup = ref<'ready' | 'bundled' | 'missingLoader' | 'missingFiles' | 'incomplete'>()
// 'ready' means the launcher already exists in the server folder; 'bundled'
// means the pack only ships the installer (or ServerStarterJar) which is
// provisioned on first start. Keep the hint accurate for both states.
const setupHint = computed(() => {
  switch (setup.value) {
    case 'incomplete': return t('server.packLoaderIncomplete')
    case 'bundled': return t('server.packBundledHint')
    default: return t('server.packVersionsHint')
  }
})

// Full editor for `server.properties`: the common keys stay on top with
// dedicated widgets and every other key the file defines is listed
// alphabetically below. Only changed keys are written, so untouched
// settings keep their server-side defaults.
const IMPORTANT_PROPERTY_KEYS = [
  'motd',
  'max-players',
  'server-ip',
  'server-port',
  'difficulty',
  'white-list',
]
const properties = ref<Record<string, string>>({})
const savedProperties = ref<Record<string, string>>({})
const savingProperties = ref(false)

const extraPropertyKeys = computed(() =>
  Object.keys(properties.value)
    .filter((key) => !IMPORTANT_PROPERTY_KEYS.includes(key))
    .sort((a, b) => a.localeCompare(b)),
)

function propertyLabel(key: string): string {
  const humanized = key.replace(/[-_.]+/g, ' ')
  return humanized.charAt(0).toUpperCase() + humanized.slice(1)
}

const propertiesDirty = computed(() => {
  const keys = new Set([...Object.keys(properties.value), ...Object.keys(savedProperties.value)])
  for (const key of keys) {
    if ((properties.value[key] ?? '') !== (savedProperties.value[key] ?? '')) return true
  }
  return false
})

// Vanilla writes `difficulty` as a numeric id (0-3) before 1.14.4 and as the
// difficulty name (`easy`, ...) from 1.14.4 on, where legacy numbers are still
// accepted and silently converted to names. Mirror the format that the
// server's own Minecraft version uses. Numeric ids stay parseable on every
// version, so unknown versions fall back to them.
const DIFFICULTY_VALUES = ['peaceful', 'easy', 'normal', 'hard'] as const
const DIFFICULTY_NAME_TO_ID: Record<string, string> = {
  peaceful: '0',
  easy: '1',
  normal: '2',
  hard: '3',
}

function usesNamedDifficulty(): boolean {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(instance.value.runtime.minecraft?.trim() ?? '')
  if (!match) return false // Unknown version: numeric ids parse everywhere.
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3] ?? 0)
  return major > 1 || (major === 1 && (minor > 14 || (minor === 14 && patch >= 4)))
}

function formatDifficulty(id: string): string {
  if (!usesNamedDifficulty()) return id
  return DIFFICULTY_VALUES[Number(id)] ?? id
}

const difficultyOptions = computed(() =>
  DIFFICULTY_VALUES.map((name, id) => ({
    title: t(`difficulty.${name}`),
    value: usesNamedDifficulty() ? name : String(id),
  })),
)

async function loadProperties() {
  try {
    const raw = await getServerProperties(path.value)
    const rawDifficulty = raw['difficulty']?.trim().toLowerCase()
    // Keep the original value in the saved snapshot so normalizing counts as
    // a pending change and gets written back in the server's own format.
    savedProperties.value = { ...raw }
    if (rawDifficulty === undefined) {
      raw['difficulty'] = formatDifficulty('2')
    } else {
      const id = DIFFICULTY_NAME_TO_ID[rawDifficulty] ?? (/^[0-3]$/.test(rawDifficulty) ? rawDifficulty : undefined)
      if (id !== undefined) raw['difficulty'] = formatDifficulty(id)
    }
    properties.value = raw
  } catch (error) {
    notify({ level: 'error', title: t('server.propertiesTitle'), body: getErrorMessage(error) })
  }
}

watch(path, loadProperties, { immediate: true })

async function saveProperties() {
  savingProperties.value = true
  try {
    const changes: [string, string][] = []
    const keys = new Set([...Object.keys(properties.value), ...Object.keys(savedProperties.value)])
    for (const key of keys) {
      const value = properties.value[key] ?? ''
      const before = savedProperties.value[key] ?? ''
      if (value === before) continue
      // Never create empty entries for keys the file never had.
      if (value === '' && !(key in savedProperties.value)) continue
      changes.push([key, value])
    }
    for (const [key, value] of changes) {
      await setServerProperty(path.value, key, value)
    }
    savedProperties.value = { ...properties.value }
    notify({ level: 'success', title: t('server.propertiesSaved') })
  } catch (error) {
    notify({ level: 'error', title: t('server.propertiesTitle'), body: getErrorMessage(error) })
  } finally {
    savingProperties.value = false
  }
}

// Whitelist management rides on the toggle: entries live in `whitelist.json`
// and adding one resolves the username through the Mojang profile API.
const whitelistPlayers = ref<ServerWhitelistPlayer[]>([])
const whitelistName = ref('')
const whitelistBusy = ref(false)

async function loadWhitelist() {
  try {
    whitelistPlayers.value = await getServerWhitelist(path.value)
  } catch (error) {
    notify({ level: 'error', title: t('server.whitelist'), body: getErrorMessage(error) })
  }
}

watch(path, loadWhitelist, { immediate: true })

async function addWhitelistPlayer() {
  const name = whitelistName.value.trim()
  if (!name || whitelistBusy.value) return
  whitelistBusy.value = true
  try {
    await addServerWhitelistPlayer(path.value, name)
    whitelistName.value = ''
    await loadWhitelist()
  } catch (error) {
    notify({ level: 'error', title: t('server.whitelist'), body: getErrorMessage(error) })
  } finally {
    whitelistBusy.value = false
  }
}

async function removeWhitelistPlayer(player: ServerWhitelistPlayer) {
  if (whitelistBusy.value) return
  whitelistBusy.value = true
  try {
    await removeServerWhitelistPlayer(path.value, player.name)
    await loadWhitelist()
  } catch (error) {
    notify({ level: 'error', title: t('server.whitelist'), body: getErrorMessage(error) })
  } finally {
    whitelistBusy.value = false
  }
}

watch(
  path,
  async (value, _old, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    setup.value = undefined
    try {
      const result = await getServerPackSetup(value)
      if (active) setup.value = result
    } catch (error) {
      if (active)
        notify({ level: 'error', title: t('version.name', 2), body: getErrorMessage(error) })
    }
  },
  { immediate: true },
)

async function showPreview() {
  try {
    const options = await generateLaunchOptions(
      path.value,
      userProfile.value,
      '',
      'server',
      {
        version: instance.value.runtime.minecraft || 'server',
        ...(javaPath.value ? { java: javaPath.value } : {}),
        ...(!isGlobalVmOptions.value
          ? { vmOptions: vmOptions.value.split(' ').filter(Boolean) }
          : {}),
        ...(!isGlobalMcOptions.value
          ? { mcOptions: mcOptions.value.split(' ').filter(Boolean) }
          : {}),
        nogui: true,
      },
      true,
    )
    preview.value = await generateServerPackArguments(options)
    return true
  } catch (error) {
    notify({ level: 'error', title: t('instance.launchArguments'), body: getErrorMessage(error) })
    return false
  }
}

async function openPreview() {
  if (await showPreview()) {
    isPreviewShown.value = true
  }
}
</script>

<style scoped>
.server-properties-extra {
  max-height: 36rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 14px;
}

.server-properties-extra__row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
}

.server-properties-extra__label {
  flex: 0 1 auto;
  min-width: 9rem;
  font-size: 0.85rem;
  color: rgba(var(--v-theme-on-surface), 0.72);
}

/* Values sit right-aligned so the column reads against the card edge. */
.server-properties-extra :deep(.v-field input) {
  text-align: right;
}
</style>
