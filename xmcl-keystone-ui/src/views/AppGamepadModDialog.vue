<template>
  <v-dialog
    v-model="dialogShown"
    max-width="500"
    transition="dialog-transition"
    content-class="elevation-0"
  >
    <div class="gp-dialog gp-mod-dialog">
      <div class="gp-dialog__glow gp-dialog__glow--accent" />

      <div class="gp-dialog__content">
        <div class="gp-dialog__icon-wrap">
          <div class="gp-dialog__icon-badge gp-dialog__icon-badge--accent">
            <v-icon size="28">extension</v-icon>
          </div>
        </div>

        <div class="text-lg font-bold tracking-tight mt-4 mb-1" style="color: rgba(var(--v-theme-on-surface), 0.95)">
          {{ $t('gamepad.modSuggestTitle') }}
        </div>

        <p class="text-sm pb-5" style="color: rgba(var(--v-theme-on-surface), 0.55); line-height: 1.6;">
          {{ $t('gamepad.modSuggestBody') }}
        </p>

        <!-- Mod card -->
        <div
          v-if="suggestedMod"
          class="gp-mod-card mb-5"
        >
          <div class="gp-mod-card__icon">
            <v-icon size="24" color="primary">extension</v-icon>
          </div>
          <div class="flex-1 min-w-0">
            <div class="text-sm font-bold mb-0.5" style="color: rgba(var(--v-theme-on-surface), 0.9)">
              {{ suggestedMod.name }}
            </div>
            <div class="text-xs" style="color: rgba(var(--v-theme-on-surface), 0.5); line-height: 1.5;">
              {{ t(suggestedMod.descriptionKey) }}
            </div>
            <div class="flex items-center gap-2 mt-2">
              <span class="gp-tag">
                <v-icon size="11" class="mr-0.5">settings</v-icon>
                {{ suggestedMod.loader }}
              </span>
              <span class="gp-tag">
                <v-icon size="11" class="mr-0.5">public</v-icon>
                {{ suggestedMod.sourceLabel }}
              </span>
            </div>
          </div>
        </div>

        <!-- Status alerts -->
        <Transition name="gp-fade">
          <div
            v-if="modInstallError"
            class="gp-status gp-status--error mb-4"
          >
            <v-icon size="16" color="error" class="mr-2 flex-shrink-0">error</v-icon>
            <span class="text-xs">{{ modInstallError }}</span>
          </div>
        </Transition>

        <Transition name="gp-fade">
          <div
            v-if="modInstallSuccess"
            class="gp-status gp-status--success mb-4"
          >
            <v-icon size="16" color="success" class="mr-2 flex-shrink-0">check_circle</v-icon>
            <span class="text-xs">{{ $t('gamepad.modInstalled') }}</span>
          </div>
        </Transition>

        <!-- Actions -->
        <div class="flex gap-3 w-full">
          <v-btn
            class="flex-1 gp-btn gp-btn--secondary"
            variant="flat"
            size="large"
            :disabled="modInstalling"
            @click="hide"
          >
            <span class="gp-btn__key mr-2">{{ buttonBLabel }}</span>
            {{ $t('gamepad.modSkip') }}
          </v-btn>
          <v-btn
            v-if="!modInstallSuccess"
            class="flex-1 gp-btn gp-btn--primary"
            variant="flat"
            size="large"
            :loading="modInstalling"
            :disabled="modInstalling"
            @click="installSuggestedMod"
          >
            <span class="gp-btn__key gp-btn__key--primary mr-2">{{ buttonALabel }}</span>
            {{ $t('gamepad.modInstall') }}
          </v-btn>
          <v-btn
            v-else
            class="flex-1 gp-btn gp-btn--success"
            variant="flat"
            size="large"
            @click="hide"
          >
            <span class="gp-btn__key gp-btn__key--primary mr-2">{{ buttonALabel }}</span>
            {{ $t('gamepad.modDone') }}
          </v-btn>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script lang="ts" setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNotifier } from '@/composables/notifier'
import { useDialog } from '@/composables/dialog'
import { useService } from '@/composables/service'
import { kInstance } from '@/composables/instance'
import { injection } from '@/util/inject'
import { InstanceModsServiceKey, MarketType } from '@xmcl/runtime-api'
import { FileModLoaderType } from '@xmcl/curseforge'
import { clientModrinthV2, clientCurseforgeV1 } from '@/util/clients'
import { useGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'
import './gamepad.css'

const { t } = useI18n()
const { notify } = useNotifier()
const { isBigPicture } = useBigPicture()

const gamepad = useGamepad()
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

const { installFromMarket } = useService(InstanceModsServiceKey)
const { runtime, path: instancePath } = injection(kInstance)

const { isShown: dialogShown, show, hide } = useDialog('gamepadMod')

const modInstalling = ref(false)
const modInstallError = ref('')
const modInstallSuccess = ref(false)
let installSessionSeq = 0

// Known controller mods on Modrinth / CurseForge
const CONTROLLER_MODS: Record<
  string,
  { slug: string; name: string; descriptionKey: string; loader: string; sourceLabel: string }
> = {
  fabric: {
    slug: 'midnightcontrols',
    name: 'MidnightControls',
    descriptionKey: 'gamepad.modMidnightControlsDesc',
    loader: 'Fabric',
    sourceLabel: 'Modrinth',
  },
  quilt: {
    slug: 'midnightcontrols',
    name: 'MidnightControls',
    descriptionKey: 'gamepad.modMidnightControlsDesc',
    loader: 'Quilt',
    sourceLabel: 'Modrinth',
  },
  forge: {
    slug: 'controllable',
    name: 'Controllable',
    descriptionKey: 'gamepad.modControllableDesc',
    loader: 'Forge',
    sourceLabel: 'CurseForge',
  },
  neoforge: {
    slug: 'controllable',
    name: 'Controllable',
    descriptionKey: 'gamepad.modControllableDesc',
    loader: 'NeoForge',
    sourceLabel: 'CurseForge',
  },
}

const detectedLoader = computed(() => {
  const rt = runtime.value
  if (rt.fabricLoader) return 'fabric'
  if (rt.quiltLoader) return 'quilt'
  if (rt.neoForged) return 'neoforge'
  if (rt.forge) return 'forge'
  return null
})

const suggestedMod = computed(() => {
  const loader = detectedLoader.value
  if (!loader) return null
  return CONTROLLER_MODS[loader] ?? null
})

async function installSuggestedMod() {
  if (modInstalling.value) return
  const mod = suggestedMod.value
  const loader = detectedLoader.value
  const targetInstancePath = instancePath.value
  const mcVersion = runtime.value.minecraft
  if (!mod || !loader || !targetInstancePath) return

  const session = ++installSessionSeq
  modInstalling.value = true
  modInstallError.value = ''
  modInstallSuccess.value = false

  try {
    if (loader === 'forge' || loader === 'neoforge') {
      // Forge & NeoForge: Install Controllable + required dependencies from CurseForge
      const loaderType =
        loader === 'neoforge' ? FileModLoaderType.NeoForge : FileModLoaderType.Forge
      const { data: files } = await clientCurseforgeV1.getModFiles({
        modId: 317269, // Controllable CurseForge ID
        gameVersion: mcVersion,
        modLoaderType: loaderType,
      })

      if (!files || files.length === 0) {
        if (session === installSessionSeq) {
          modInstallError.value = t('gamepad.modNotFound', { loader: mod.loader, version: mcVersion })
        }
        return
      }

      const latestFile = files[0]
      const fileIdsToInstall: Array<{ fileId: number }> = [{ fileId: latestFile.id }]
      const requiredDeps = (latestFile.dependencies || []).filter((d) => d.relationType === 3)
      for (const dep of requiredDeps) {
        try {
          const { data: depFiles } = await clientCurseforgeV1.getModFiles({
            modId: dep.modId,
            gameVersion: mcVersion,
            modLoaderType: loaderType,
          })
          if (depFiles?.[0]) {
            fileIdsToInstall.push({ fileId: depFiles[0].id })
          }
        } catch {}
      }

      await installFromMarket({
        market: MarketType.CurseForge,
        file: fileIdsToInstall,
        instancePath: targetInstancePath,
      })
    } else {
      // Fabric & Quilt: Install MidnightControls + required Modrinth dependencies
      const versions = await clientModrinthV2.getProjectVersions(
        mod.slug,
        { loaders: [loader], gameVersions: [mcVersion] },
      )

      if (!versions || versions.length === 0) {
        if (session === installSessionSeq) {
          modInstallError.value = t('gamepad.modNotFound', { loader: mod.loader, version: mcVersion })
        }
        return
      }

      const version = versions[0]
      const versionsToInstall: Array<{ versionId: string }> = [{ versionId: version.id }]
      const requiredDeps = (version.dependencies || []).filter((d) => d.dependency_type === 'required')
      for (const dep of requiredDeps) {
        try {
          if (dep.version_id) {
            versionsToInstall.push({ versionId: dep.version_id })
          } else if (dep.project_id) {
            const depVersions = await clientModrinthV2.getProjectVersions(dep.project_id, {
              loaders: [loader],
              gameVersions: [mcVersion],
            })
            if (depVersions?.[0]) {
              versionsToInstall.push({ versionId: depVersions[0].id })
            }
          }
        } catch {}
      }

      await installFromMarket({
        market: MarketType.Modrinth,
        version: versionsToInstall,
        instancePath: targetInstancePath,
      })
    }

    localStorage.setItem(`gamepad_mod_offered_${targetInstancePath}`, 'installed')

    if (session === installSessionSeq) {
      modInstallSuccess.value = true
    }

    notify({
      title: t('gamepad.modSuggestTitle'),
      body: t('gamepad.modInstalledNotify', { name: mod.name }),
      level: 'success',
    })
  } catch (e: any) {
    if (session === installSessionSeq) {
      modInstallError.value = `${t('bigPicture.installFailed')}: ${e?.message ?? String(e)}`
    }
  } finally {
    if (session === installSessionSeq) {
      modInstalling.value = false
    }
  }
}

let suggestTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSuggest(delayMs = 0) {
  if (suggestTimer) clearTimeout(suggestTimer)
  if (delayMs > 0) {
    suggestTimer = setTimeout(() => {
      suggestTimer = null
      maybeSuggestControllerMod()
    }, delayMs)
  } else {
    maybeSuggestControllerMod()
  }
}

// Offer the controller mod once per instance when the gamepad is active.
function maybeSuggestControllerMod() {
  if (isBigPicture.value) return
  if (gamepad.disableModPrompt.value) return
  if (!gamepad.enabled.value || !gamepad.connected.value) return
  if (!suggestedMod.value || !instancePath.value) return
  const key = `gamepad_mod_offered_${instancePath.value}`
  if (localStorage.getItem(key)) return
  localStorage.setItem(key, 'offered')
  modInstallError.value = ''
  modInstallSuccess.value = false
  show()
}

// Trigger when enabled/connected, instance, or detected loader changes, and on mount.
watch(
  [gamepad.enabled, gamepad.connected, instancePath, detectedLoader],
  ([en, conn], [oldEn, oldConn]) => {
    if (en && conn) {
      const newlyActive = !oldEn || !oldConn
      scheduleSuggest(newlyActive ? 500 : 0)
    }
  },
)

onMounted(() => {
  if (gamepad.enabled.value && gamepad.connected.value) {
    scheduleSuggest(1000)
  }
})

// Route A/B while the dialog is open.
watch(dialogShown, (shown) => {
  if (shown) {
    gamepad.registerContext('mod-suggest', {
      onConfirm: () => {
        if (modInstalling.value) return
        const active = document.activeElement as HTMLElement | null
        if (active && active.closest('.gp-mod-dialog') && active.tagName === 'BUTTON') {
          active.click()
          return
        }
        if (!modInstallSuccess.value) void installSuggestedMod()
        else hide()
      },
      onCancel: () => {
        if (!modInstalling.value) hide()
      },
      root: () => document.querySelector('.gp-mod-dialog'),
    })
  } else {
    gamepad.unregisterContext('mod-suggest')
  }
})

onUnmounted(() => {
  if (suggestTimer) clearTimeout(suggestTimer)
  gamepad.unregisterContext('mod-suggest')
})
</script>
