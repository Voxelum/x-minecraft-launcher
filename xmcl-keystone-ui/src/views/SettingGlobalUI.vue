<template>
  <div>
    <SettingSidebarCard />

    <SettingCard class="mb-4" :title="t('setting.layoutTitle')" icon="view_quilt">
      <SettingItemSwitcher
        v-model="defaultExpanded"
        :title="t('setting.expandNewInstances')"
        :description="t('setting.expandNewInstancesDescription')"
        icon="unfold_more"
      />
      <SettingItemSwitcher
        v-model="modrinthLayout"
        data-testid="setting-modrinth-layout"
        :title="t('setting.modrinthLayout')"
        :description="t('setting.modrinthLayoutDescription')"
        icon="view_agenda"
      />
      <SettingItemSwitcher
        v-model="sidebarModpackVersion"
        data-testid="setting-sidebar-modpack-version"
        :title="t('setting.sidebarModpackVersion')"
        :description="t('setting.sidebarModpackVersionDescription')"
        icon="history"
      />
    </SettingCard>

    <SettingCard class="mb-4" :title="t('setting.themeSettings')" icon="style">
      <AppearanceItems :theme="currentTheme" hide-color-reset @save="onSave">
        <template #before-theme-select>
          <v-btn
            class="mr-3"
            variant="outlined"
            prepend-icon="restore"
            :disabled="themeColorsAndBlurDefault"
            @click="showResetThemeDialog = true"
          >
            {{ t('setting.resetTheme') }}
          </v-btn>
        </template>
      </AppearanceItems>

      <v-dialog v-model="showResetThemeDialog" max-width="400">
        <v-card class="theme-dialog pt-2">
          <v-card-title
            class="position-relative text-center text-base font-bold tracking-tight py-4"
          >
            <v-avatar size="32" color="primary" class="title-icon" variant="tonal">
              <v-icon>palette</v-icon>
            </v-avatar>
            {{ t('setting.resetTheme') }}
          </v-card-title>
          <v-divider class="mx-4" />
          <v-card-text class="py-4">{{ t('setting.resetThemeConfirm') }}</v-card-text>
          <v-divider class="mx-4" />
          <v-card-actions class="px-4 pb-4 pt-4">
            <v-spacer />
            <v-btn variant="text" rounded="pill" class="px-4" @click="showResetThemeDialog = false">
              {{ t('shared.cancel') }}
            </v-btn>
            <v-btn
              color="primary"
              variant="tonal"
              rounded="pill"
              class="px-4"
              :loading="resettingTheme"
              @click="confirmResetTheme"
            >
              {{ t('setting.resetTheme') }}
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <!-- Theme Store Management (always shown) -->
      <v-divider class="my-4" />
      <SettingItem
        :title="t('setting.communityThemes.title')"
        :description="t('setting.communityThemes.description')"
      >
        <template #action>
          <v-btn color="primary" variant="tonal" @click="showCommunityDialog = true">
            <v-icon start size="small">palette</v-icon>
            {{ t('setting.communityThemes.browse') }}
          </v-btn>
        </template>
      </SettingItem>
      <CommunityThemesDialog v-model="showCommunityDialog" />

      <v-divider class="my-4" />
      <SettingItem
        :title="t('setting.themeStore.name')"
        :description="t('setting.themeStore.description')"
      >
        <template #action>
          <v-btn variant="outlined" @click="showSaveDialog = true">
            <v-icon start size="small">save</v-icon>
            {{ t('setting.themeStore.saveToStore') }}
          </v-btn>
        </template>
      </SettingItem>

      <!-- Stored Themes List -->
      <div v-if="storedThemes.length > 0" class="mt-1 px-4 pb-2">
        <div class="text-caption grey--text mb-2">{{ t('setting.themeStore.savedThemes') }}</div>
        <div class="flex flex-wrap gap-2">
          <v-chip
            v-for="theme in storedThemes"
            :key="theme.name"
            closable
            density="compact"
            variant="outlined"
            class="theme-chip"
            @click="onLoadTheme(theme.name)"
            @click:close="onDeleteTheme(theme.name)"
          >
            <template #prepend>
              <v-icon size="small" class="mr-1">palette</v-icon>
            </template>
            {{ theme.name }}
          </v-chip>
        </div>
      </div>
      <div v-else class="mt-1 px-4 pb-2 text-caption grey--text">
        {{ t('setting.themeStore.noSavedThemes') }}
      </div>

      <!-- Save Theme Dialog -->
      <v-dialog v-model="showSaveDialog" max-width="400">
        <v-card class="pt-2">
          <v-card-title
            class="position-relative text-center text-base font-bold tracking-tight py-4"
          >
            <v-avatar size="32" color="primary" class="title-icon" variant="tonal">
              <v-icon>palette</v-icon>
            </v-avatar>
            {{ t('setting.themeStore.saveDialogTitle') }}
          </v-card-title>

          <v-divider class="mx-4" />

          <v-card-text class="py-4">
            <div id="save-theme-name-hint" class="text-body-2 opacity-70 mb-4">
              {{ t('setting.themeStore.themeNameHint') }}
            </div>
            <v-text-field
              v-model="newThemeName"
              :label="t('setting.themeStore.themeName')"
              aria-describedby="save-theme-name-hint"
              variant="outlined"
              hide-details
              autofocus
              @keydown.enter="onSaveToStore"
            />
          </v-card-text>

          <v-divider class="mx-4" />

          <v-card-actions class="px-4 pb-4 pt-4">
            <v-spacer />
            <v-btn variant="text" rounded="pill" class="px-4" @click="showSaveDialog = false">
              {{ t('shared.cancel') }}
            </v-btn>
            <v-btn
              color="primary"
              variant="tonal"
              rounded="pill"
              class="px-4"
              :disabled="!newThemeName.trim()"
              @click="onSaveToStore"
            >
              {{ t('modified.save') }}
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <!-- Load Theme Confirmation Dialog -->
      <v-dialog v-model="showLoadConfirmDialog" max-width="400">
        <v-card class="pt-2">
          <v-card-title
            class="position-relative text-center text-base font-bold tracking-tight py-4"
          >
            <v-avatar size="32" color="primary" class="title-icon" variant="tonal">
              <v-icon>palette</v-icon>
            </v-avatar>
            {{ t('setting.themeStore.loadConfirmTitle') }}
          </v-card-title>

          <v-divider class="mx-4" />

          <v-card-text class="py-4">
            {{ t('setting.themeStore.loadConfirmMessage') }}
          </v-card-text>

          <v-divider class="mx-4" />

          <v-card-actions class="px-4 pb-4 pt-4">
            <v-spacer />

            <v-btn
              variant="text"
              rounded="pill"
              class="px-4"
              @click="showLoadConfirmDialog = false"
            >
              {{ t('shared.cancel') }}
            </v-btn>

            <v-btn
              color="primary"
              variant="tonal"
              rounded="pill"
              class="px-4"
              @click="confirmLoadTheme"
            >
              {{ t('setting.themeStore.loadTheme') }}
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <template v-if="env && env.os === 'linux'">
        <v-divider class="my-4" />
        <SettingItemCheckbox
          v-model="linuxTitlebar"
          :title="t('setting.linuxTitlebar')"
          :description="t('setting.linuxTitlebarDescription')"
        />
      </template>
    </SettingCard>
  </div>
</template>

<script setup lang="ts">
import AppearanceItems from '@/components/AppearanceItems.vue'
import SettingCard from '@/components/SettingCard.vue'
import CommunityThemesDialog from '@/components/CommunityThemesDialog.vue'
import SettingItem from '@/components/SettingItem.vue'
import SettingItemCheckbox from '@/components/SettingItemCheckbox.vue'
import SettingItemSwitcher from '@/components/SettingItemSwitcher.vue'
import SettingSidebarCard from '@/components/SettingSidebarCard.vue'
import { kEnvironment } from '@/composables/environment'
import { kSettingsState } from '@/composables/setting'
import { kTheme } from '@/composables/theme'
import { useInstanceLayoutPreferences, useModrinthInstanceLayout } from '@/composables/uiLayout'
import { injection } from '@/util/inject'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const { defaultExpanded } = useInstanceLayoutPreferences()
const modrinthLayout = useModrinthInstanceLayout()

const env = injection(kEnvironment)
const {
  currentTheme,
  saveCurrentTheme,
  resetThemeColorsAndBlur,
  themeColorsAndBlurDefault,
  storedThemes,
  saveToStore,
  loadFromStore,
  deleteFromStore,
} = injection(kTheme)
const { state } = injection(kSettingsState)

const linuxTitlebar = computed({
  get: () => state.value?.linuxTitlebar ?? false,
  set: (v) => state.value?.linuxTitlebarSet(v),
})
const sidebarModpackVersion = computed({
  get: () => state.value?.sidebarModpackVersion ?? false,
  set: (v) => state.value?.sidebarModpackVersionSet(v),
})

function onSave() {
  saveCurrentTheme()
}

const showResetThemeDialog = ref(false)
const resettingTheme = ref(false)
async function confirmResetTheme() {
  resettingTheme.value = true
  try {
    await resetThemeColorsAndBlur()
    showResetThemeDialog.value = false
  } finally {
    resettingTheme.value = false
  }
}

// --- Theme Store Management ---
const showSaveDialog = ref(false)
const showCommunityDialog = ref(false)
const showLoadConfirmDialog = ref(false)
const newThemeName = ref('')
const pendingLoadThemeName = ref('')

async function onSaveToStore() {
  const name = newThemeName.value.trim()
  if (!name) return
  newThemeName.value = ''
  showSaveDialog.value = false
  await saveToStore(name)
}

function onLoadTheme(name: string) {
  pendingLoadThemeName.value = name
  showLoadConfirmDialog.value = true
}

async function confirmLoadTheme() {
  await loadFromStore(pendingLoadThemeName.value)
  showLoadConfirmDialog.value = false
  pendingLoadThemeName.value = ''
}

async function onDeleteTheme(name: string) {
  await deleteFromStore(name)
}
</script>

<style scoped>
.theme-chip {
  padding-top: 16px;
  padding-bottom: 16px;
  padding-right: 16px;
}

.title-icon {
  position: absolute;
  left: 16px;
  top: 50%;
  transform: translateY(-50%);
}
</style>
