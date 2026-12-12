<template>
  <v-dialog
    v-model="model"
    max-width="760"
    content-class="elevation-0"
    transition="dialog-transition"
  >
    <div
      class="bp-subpage-card !m-0 !p-8 flex flex-col gap-3 max-h-[85vh] overflow-y-auto custom-scrollbar"
    >
      <!-- Header -->
      <div class="flex items-center justify-between pb-2 border-b border-[var(--color-border)]">
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-2xl bg-primary/20 flex items-center justify-center">
            <v-icon size="28" color="primary">add_circle</v-icon>
          </div>
          <div>
            <h2 class="text-2xl font-black text-white tracking-wide">
              {{ t('bigPicture.newInstanceTitle') }}
            </h2>
            <p class="text-xs text-white/50">
              {{ t('bigPicture.newInstanceDesc') }}
            </p>
          </div>
        </div>

        <button
          type="button"
          class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70"
          :aria-label="t('shared.close')"
          data-gamepad-focusable
          @click="model = false"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
          <v-icon v-else size="20">close</v-icon>
        </button>
      </div>

      <!-- Edition Selector (Java vs Bedrock) if bedrock is supported -->
      <div v-if="bedrockSupported" class="flex flex-col gap-2">
        <div class="text-xs font-bold uppercase tracking-wider text-white/50">
          {{ t('bigPicture.editionToggle') }}
        </div>
        <div class="grid grid-cols-2 gap-3 p-1.5 rounded-2xl bg-black/40 border border-[var(--color-border)]">
          <button
            type="button"
            class="relative flex items-center justify-center gap-3 py-3 px-5 rounded-xl transition-all duration-200 select-none cursor-pointer"
            :class="
              creation.data.edition === 'java'
                ? 'bg-gradient-to-r from-primary/25 to-primary/10 border-2 border-primary text-white font-bold shadow-[0_0_24px_rgba(var(--v-theme-primary),0.35)] scale-[1.01]'
                : 'bg-white/[0.04] hover:bg-white/[0.09] border border-[var(--color-border)] text-white/70 font-medium'
            "
            data-gamepad-focusable
            @click="onSelectEdition('java')"
          >
            <img
              :src="BuiltinImages.minecraft"
              class="w-6 h-6 object-contain drop-shadow"
              alt=""
            />
            <span class="text-sm tracking-wide">{{ t('instances.editionJava') }}</span>
            <v-icon v-if="creation.data.edition === 'java'" size="18" color="primary" class="ml-0.5"
              >check_circle</v-icon
            >
          </button>
          <button
            type="button"
            class="relative flex items-center justify-center gap-3 py-3 px-5 rounded-xl transition-all duration-200 select-none cursor-pointer"
            :class="
              creation.data.edition === 'bedrock'
                ? 'bg-gradient-to-r from-primary/25 to-primary/10 border-2 border-primary text-white font-bold shadow-[0_0_24px_rgba(var(--v-theme-primary),0.35)] scale-[1.01]'
                : 'bg-white/[0.04] hover:bg-white/[0.09] border border-[var(--color-border)] text-white/70 font-medium'
            "
            :disabled="!hasMinecraftLicense"
            :title="!hasMinecraftLicense ? t('bedrock.licenseRequired') : undefined"
            data-gamepad-focusable
            @click="onSelectEdition('bedrock')"
          >
            <img
              :src="BuiltinImages.bedrock"
              class="w-6 h-6 object-contain drop-shadow"
              alt=""
            />
            <span class="text-sm tracking-wide">{{ t('instances.editionBedrock') }}</span>
            <v-icon
              v-if="creation.data.edition === 'bedrock'"
              size="18"
              color="primary"
              class="ml-0.5"
              >check_circle</v-icon
            >
          </button>
        </div>
        <div v-if="!hasMinecraftLicense" class="text-xs text-warning">
          {{ t('bedrock.licenseRequired') }}
        </div>
      </div>

      <!-- Instance Name Input -->
      <div class="flex flex-col gap-2">
        <div class="text-xs font-bold uppercase tracking-wider text-white/50">
          {{ t('shared.name') }}
        </div>
        <v-text-field
          v-model="creation.data.name"
          :placeholder="effectivePlaceholderName"
          :append-inner-icon="gamepadActive ? 'keyboard' : undefined"
          variant="outlined"
          density="comfortable"
          rounded="xl"
          hide-details
          class="bg-white/5"
          data-gamepad-focusable
          @click:append-inner="openVirtualKeyboard()"
        />
      </div>

      <!-- Mod Loader & Version Selector (Java Only) -->
      <div v-if="creation.data.edition !== 'bedrock'" class="flex flex-col gap-2">
        <ModloaderSelector
          :data="creation.data"
          :versions="localVersions"
          :show-minecraft="true"
          :show-local="false"
          auto-select-latest-on-click
        />
      </div>

      <!-- Footer Buttons -->
      <div class="flex items-center justify-end gap-3 pt-2 border-t border-[var(--color-border)]">
        <button
          type="button"
          class="bp-play-btn !px-8 !py-3 font-bold !min-w-[180px]"
          :disabled="creating || !creation.canCreate.value"
          data-gamepad-focusable
          @click="onCreateInstance"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
          <v-progress-circular v-if="creating" indeterminate size="20" width="3" color="white" />
          <v-icon v-else size="20">add</v-icon>
          <span>{{ creating ? t('bigPicture.creatingGame') : t('bigPicture.createGame') }}</span>
        </button>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BuiltinImages } from '@/constant'
import ModloaderSelector from '@/components/ModloaderSelector.vue'
import { useGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'
import { useNotifier } from '@/composables/notifier'
import { useService } from '@/composables'
import { injection } from '@/util/inject'
import { kUserContext } from '@/composables/user'
import { kInstances } from '@/composables/instances'
import { kInstance } from '@/composables/instance'
import { kInstanceVersionInstall } from '@/composables/instanceVersionInstall'
import { useInstanceCreation } from '@/composables/instanceCreation'
import { useHasMinecraftLicense } from '@/composables/minecraftLicense'
import { useMinecraftVersions } from '@/composables/version'
import { kLocalVersions } from '@/composables/versionLocal'
import { BedrockServiceKey } from '@xmcl/runtime-api'

type InstanceEdition = 'java' | 'bedrock'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const model = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const { t } = useI18n()
const { notify } = useNotifier()
const { openVirtualKeyboard } = useBigPicture()
const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

const { gameProfile } = injection(kUserContext)
const { instances } = injection(kInstances)
const { select } = injection(kInstance)
const { installRuntime } = injection(kInstanceVersionInstall)
const { versions: localVersions } = injection(kLocalVersions)

const creation = useInstanceCreation(gameProfile, instances)
const { placeHolderName } = creation

const { getInstallation, install: installBedrock, isSupported } = useService(BedrockServiceKey)
const bedrockSupported = ref(false)
isSupported()
  .then((v) => {
    bedrockSupported.value = v
  })
  .catch(() => {
    bedrockSupported.value = false
  })
const { hasMinecraftLicense } = useHasMinecraftLicense()

const effectivePlaceholderName = computed(() =>
  creation.data.edition === 'bedrock' ? t('instances.editionBedrock') : placeHolderName.value,
)

// Editions (preserve user-typed name instead of overwriting with hardcoded 'Bedrock')
function onSelectEdition(edition: InstanceEdition) {
  if (edition === 'bedrock' && !hasMinecraftLicense.value) return
  creation.data.edition = edition
}

// Minecraft Versions
const { release: latestRelease } = useMinecraftVersions()

watch(
  latestRelease,
  (rel) => {
    if (rel && !creation.data.runtime.minecraft) {
      creation.data.runtime.minecraft = rel.id
    }
  },
  { immediate: true },
)

// Creation
const creating = ref(false)
let dialogSessionId = 0

async function onCreateInstance() {
  if (creating.value) return
  const isBedrock = creation.data.edition === 'bedrock'
  if (isBedrock && !hasMinecraftLicense.value) {
    notify({
      level: 'error',
      title: t('bigPicture.createInstanceFailed'),
      body: t('bedrock.licenseRequired'),
    })
    return
  }

  // Snapshot draft metadata before creation.create() resets the form.
  const sessionAtStart = dialogSessionId
  const createdNameSnapshot = creation.data.name.trim() || effectivePlaceholderName.value
  const runtimeSnapshot = { ...creation.data.runtime }

  creating.value = true
  try {
    let selectedOnce = false
    const newPath = await creation.create((path) => {
      selectedOnce = true
      select(path)
      if (sessionAtStart === dialogSessionId) {
        model.value = false
      }
    })

    if (newPath) {
      if (!selectedOnce) {
        select(newPath)
        if (sessionAtStart === dialogSessionId) {
          model.value = false
        }
      }

      notify({
        level: 'success',
        title: t('bigPicture.instanceCreatedSuccess', { title: createdNameSnapshot }),
      })

      if (isBedrock) {
        try {
          const instStatus = await getInstallation()
          if (!instStatus.installed) {
            await installBedrock()
          }
        } catch (err: any) {
          notify({
            level: 'error',
            title: t('bedrock.installFailed'),
            body: err?.message || String(err),
          })
        }
      } else if (runtimeSnapshot.minecraft) {
        void installRuntime(newPath, runtimeSnapshot).catch((err: any) => {
          notify({
            level: 'error',
            title: t('bigPicture.installFailed'),
            body: err?.message || String(err),
          })
        })
      }
    }
  } catch {
    // useInstanceCreation already notifies the user on creation failure.
  } finally {
    creating.value = false
  }
}

watch(model, (open) => {
  if (open) {
    dialogSessionId++
    creation.reset()
    if (latestRelease.value) {
      creation.data.runtime.minecraft = latestRelease.value.id
    }
  }
})
</script>
