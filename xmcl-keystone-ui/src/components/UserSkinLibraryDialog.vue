<template>
  <v-dialog
    :model-value="modelValue"
    :width="1040"
    max-width="calc(100vw - 32px)"
    content-class="elevation-0"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <v-card class="skin-library-dialog rounded-2xl flex flex-row h-[680px] overflow-hidden border border-[rgba(var(--v-theme-on-surface),0.1)]">
      <!-- Left Panel: 3D Preview & Actions -->
      <div class="w-[32%] flex-shrink-0 flex flex-col items-center justify-between overflow-y-auto p-4 lg:p-6 border-r border-[rgba(var(--v-theme-on-surface),0.08)] bg-black/25">
        <!-- Top Info Header -->
        <div class="w-full flex items-center justify-between">
          <div class="text-xs font-bold uppercase tracking-wider opacity-60">
            {{ t('userSkin.preview') }}
          </div>
          <v-btn-toggle
            v-model="previewAnimation"
            mandatory
            density="compact"
            variant="outlined"
            divided
            color="primary"
            class="preview-pose"
          >
            <v-btn value="idle" size="small" :title="t('userSkin.poseStand')" :aria-label="t('userSkin.poseStand')">
              <v-icon size="18">accessibility_new</v-icon>
            </v-btn>
            <v-btn value="walking" size="small" :title="t('userSkin.poseWalk')" :aria-label="t('userSkin.poseWalk')">
              <v-icon size="18">directions_walk</v-icon>
            </v-btn>
          </v-btn-toggle>
        </div>

        <!-- 3D Skin Viewer: the canvas fills this area, which keeps the height the viewer used to have -->
        <div class="w-full flex-1 min-h-[330px] flex items-center justify-center my-2 relative">
          <SkinView
            v-if="modelValue && previewUrl"
            :paused="false"
            :height="330"
            :skin="previewUrl"
            :slim="previewSlim"
            :cape="previewCape"
            :name="''"
            :animation="previewAnimation"
            :zoom="0.85"
            :facing="showingBack ? 'back' : 'front'"
            fill
            pan
            follow-pointer
            @model="onModelDetected"
            @error="onSkinLoadError"
          />
          <div v-else class="flex flex-col items-center gap-3 text-center opacity-40">
            <v-icon size="56">person</v-icon>
            <span class="text-sm font-medium">{{ t('userSkin.previewPlaceholder') }}</span>
          </div>
        </div>

        <!-- While adding or editing: the name and the model of the skin, beside its preview -->
        <div v-if="isEditorOpen" class="w-full flex flex-col gap-2.5">
          <v-text-field
            v-model="draftName"
            :label="t('userSkin.skinName')"
            :placeholder="t('userSkin.skinNamePlaceholder')"
            variant="outlined"
            density="compact"
            hide-details
          />
          <v-btn-toggle
            v-model="draftSlim"
            mandatory
            density="compact"
            variant="outlined"
            divided
            color="primary"
            class="preview-model w-full"
          >
            <v-btn :value="false" size="small" class="flex-1">
              {{ t('userSkin.classic') }}
            </v-btn>
            <v-btn :value="true" size="small" class="flex-1">
              {{ t('userSkin.slim') }}
            </v-btn>
          </v-btn-toggle>
        </div>

        <!-- Selected Skin Title & Controls -->
        <div v-else class="w-full flex flex-col gap-3">
          <div class="flex items-center justify-center gap-2 px-2">
            <div class="text-base font-bold truncate" :title="previewName">
              {{ previewName || t('userSkin.noSkinSelected') }}
            </div>
            <v-chip
              v-if="previewUrl"
              size="x-small"
              :color="previewSlim ? 'purple' : 'blue'"
              variant="tonal"
              class="flex-none font-medium"
            >
              {{ previewSlim ? t('userSkin.slim') : t('userSkin.classic') }}
            </v-chip>
          </div>

          <!-- Action Buttons -->
          <div class="flex flex-col gap-2.5">
            <v-btn
              :color="isCurrentlyEquipped ? 'success' : 'primary'"
              :variant="isCurrentlyEquipped ? 'tonal' : 'elevated'"
              size="large"
              block
              class="font-semibold"
              :disabled="isEditorOpen || !selectedSkin || isCurrentlyEquipped || isUploading || !canUploadSkin"
              :loading="isUploading"
              @click="equipSelectedSkin()"
            >
              <v-icon start>{{ isCurrentlyEquipped ? 'check_circle' : 'check' }}</v-icon>
              {{ isCurrentlyEquipped ? t('userSkin.equipped') : t('userSkin.equipToAccount') }}
            </v-btn>

            <div class="flex items-center gap-2">
              <v-btn
                variant="tonal"
                size="default"
                class="flex-1"
                height="40"
                :disabled="isEditorOpen || !selectedSkin"
                @click="selectedSkin && onEditItem(selectedSkin)"
              >
                <v-icon start size="16">edit</v-icon>
                {{ t('userSkin.edit') }}
              </v-btn>

              <v-btn
                variant="tonal"
                size="default"
                icon
                width="40"
                height="40"
                :title="t('userSkin.saveTitle')"
                :disabled="isEditorOpen || !selectedSkin"
                @click="exportSelectedSkin"
              >
                <v-icon size="18">download</v-icon>
              </v-btn>

              <v-btn
                variant="tonal"
                color="error"
                size="default"
                icon
                width="40"
                height="40"
                :title="t('shared.delete')"
                :aria-label="t('shared.delete')"
                :disabled="isEditorOpen || !selectedSkin"
                @click="selectedSkin && onDeleteItem(selectedSkin)"
              >
                <v-icon size="18">delete</v-icon>
              </v-btn>
            </div>
              <!-- Only while the skin on the account is not in the wardrobe yet: once it is, there is nothing to add -->
              <v-btn
                v-if="canSaveCurrentToLibrary || isSavingCurrentSkin"
                variant="text"
                size="default"
                block
                height="40"
                :disabled="isEditorOpen"
                :loading="isSavingCurrentSkin"
                @click="saveCurrentToLibrary"
              >
                <v-icon start size="16">bookmark_add</v-icon>
                {{ t('userSkin.saveAccountSkin') }}
              </v-btn>
          </div>
        </div>
      </div>

      <!-- Right Panel -->
      <div class="min-w-0 flex-1 flex flex-col p-4 lg:p-6 overflow-hidden bg-surface">
        <template v-if="isEditorOpen">
          <div class="flex items-center justify-between gap-3 mb-3 shrink-0">
            <div class="flex items-center gap-3 min-w-0">
              <v-btn icon size="small" variant="text" @click="closeEditor">
                <v-icon>arrow_back</v-icon>
              </v-btn>
              <div class="min-w-0">
                <h2 class="text-xl font-bold truncate">
                  {{ editingSkin ? t('userSkin.editSkin') : t('userSkin.addNewSkin') }}
                </h2>
                <div class="text-xs opacity-50 mt-0.5">
                  {{ t('userSkin.librarySubtitle') }}
                </div>
              </div>
            </div>

            <v-btn icon size="small" variant="text" @click="$emit('update:modelValue', false)">
              <v-icon>close</v-icon>
            </v-btn>
          </div>

          <div v-if="loadSkinError" class="mb-4 flex-none">
            <v-alert
              type="error"
              variant="tonal"
              density="compact"
              closable
              @click:close="loadSkinError = ''"
            >
              {{ loadSkinError }}
            </v-alert>
          </div>

          <div class="flex-1 min-h-0 flex flex-col">
            <div class="min-h-0 flex-1 overflow-y-auto pr-2">
              <div v-if="editingSkin" class="flex flex-col gap-6">
                <!-- The cape this skin goes on with: shown on the preview at once, kept with the skin -->
                <section>
                  <div class="text-xs font-bold uppercase opacity-70">{{ t('userSkin.skinCape') }}</div>
                  <div class="mt-1 mb-3 text-xs opacity-50">{{ t('userSkin.skinCapeHint') }}</div>
                  <div v-if="capes.length" role="radiogroup" :aria-label="t('userSkin.skinCape')" class="cape-choices">
                    <button
                      v-for="choice in capeChoices"
                      :key="choice.value"
                      type="button"
                      role="radio"
                      class="cape-choice"
                      :class="{ 'cape-choice--on': draftCape === choice.value }"
                      :aria-checked="draftCape === choice.value"
                      :title="choice.title"
                      @click="draftCape = choice.value"
                    >
                      <span class="cape-choice-picture">
                        <PlayerCape v-if="choice.url" :src="choice.url" class="cape-choice-cape" />
                        <v-icon v-else size="22" class="opacity-50">{{ choice.icon }}</v-icon>
                      </span>
                      <span class="cape-choice-name">{{ choice.title }}</span>
                    </button>
                  </div>
                  <div v-else class="text-sm opacity-60">{{ t('userSkin.noCapes') }}</div>
                </section>

                <!-- The skin's own file, as it is: what the figure on the left is drawn from -->
                <section>
                  <div class="mb-3 text-xs font-bold uppercase opacity-70">{{ t('userSkin.skinTexture') }}</div>
                  <div class="flex items-center gap-4">
                    <img :src="editingSkin.url" alt="" class="skin-texture" draggable="false" @load="onTextureLoad">
                    <div class="flex flex-col gap-1 text-sm">
                      <span v-if="textureSize" class="font-semibold tabular-nums">{{ textureSize }}</span>
                      <span class="opacity-60">{{ draftSlim ? t('userSkin.slim') : t('userSkin.classic') }}</span>
                      <span class="mt-2 text-xs opacity-50">{{ t('userSkin.editHint') }}</span>
                    </div>
                  </div>
                </section>
              </div>
              <div v-else>
                <v-tabs v-model="importTab" density="compact" color="primary" class="mb-3">
                  <v-tab value="file" class="font-semibold text-sm">
                    <v-icon size="19" class="mr-2">folder_open</v-icon>
                    {{ t('userSkin.localFile') }}
                  </v-tab>
                  <v-tab value="url" class="font-semibold text-sm">
                    <v-icon size="19" class="mr-2">link</v-icon>
                    {{ t('userSkin.urlOrPlayer') }}
                  </v-tab>
                  <v-tab value="mosaicary" class="font-semibold text-sm">
                    <v-icon size="19" class="mr-2">auto_awesome_mosaic</v-icon>
                    {{ t('userSkin.catalog') }}
                  </v-tab>
                </v-tabs>

                <v-window v-model="importTab">
                  <v-window-item value="file">
                    <div
                      class="file-drop-zone min-h-[205px] border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-200 hover:border-primary hover:bg-primary/5"
                      :class="draftUrl ? 'border-primary/60 bg-primary/5' : 'border-[rgba(var(--v-theme-on-surface),0.15)]'"
                      @click="pickFile"
                      @drop.prevent="onDropFile"
                      @dragover.prevent
                    >
                      <v-icon size="46" color="primary" class="mb-3">upload_file</v-icon>
                      <div class="text-base font-bold">{{ t('userSkin.dropFileHere') }}</div>
                      <div class="text-xs opacity-50 mt-1.5">{{ t('userSkin.supportedFormats') }}</div>
                    </div>
                  </v-window-item>

                  <v-window-item value="url">
                    <div class="min-h-[205px] flex flex-col justify-center gap-3">
                      <v-select
                        v-model="selectedAuthority"
                        :items="authorityItems"
                        item-title="title"
                        item-value="value"
                        variant="outlined"
                        density="comfortable"
                        hide-details
                        class="w-full flex-grow-0"
                      >
                        <template #selection="{ item }">
                          <div class="flex items-center gap-2 min-w-0">
                            <v-avatar v-if="item.icon" :image="item.icon" size="20" />
                            <v-icon v-else size="20">public</v-icon>
                            <span class="truncate">{{ item.title }}</span>
                          </div>
                        </template>
                        <template #item="{ props: itemProps, item }">
                          <v-list-item v-bind="itemProps">
                            <template #prepend>
                              <v-avatar v-if="item.icon" :image="item.icon" size="22" />
                              <v-icon v-else size="22">public</v-icon>
                            </template>
                          </v-list-item>
                        </template>
                      </v-select>
                      <div class="flex gap-2.5 items-center">
                        <v-text-field
                          v-model="urlInput"
                          :placeholder="t('userSkin.urlOrPlayerPlaceholder')"
                          variant="outlined"
                          density="comfortable"
                          hide-details
                          class="flex-1"
                          :loading="isFetchingUrl"
                          @keydown.enter.prevent="fetchFromUrl"
                        />
                        <v-btn
                          color="primary"
                          variant="tonal"
                          height="48"
                          class="px-5 font-semibold flex-shrink-0"
                          :loading="isFetchingUrl"
                          :disabled="!urlInput"
                          @click="fetchFromUrl"
                        >
                          <v-icon start size="18">download</v-icon>
                          {{ t('userSkin.fetch') }}
                        </v-btn>
                      </div>
                    </div>
                  </v-window-item>
                  <v-window-item value="mosaicary">
                    <UserSkinMosaicaryCatalog
                      v-if="modelValue && importTab === 'mosaicary'"
                      :selected-id="mosaicarySelection?.id || ''"
                      @select="selectMosaicarySkin"
                    />
                  </v-window-item>
                </v-window>
              </div>
            </div>

            <div ref="actions" class="flex items-center justify-end gap-2 mt-3 pt-3 shrink-0 flex-wrap border-t border-[rgba(var(--v-theme-on-surface),0.08)]">
              <v-btn variant="text" class="px-5" @click="closeEditor">
                {{ t('shared.cancel') }}
              </v-btn>
              <v-btn
                color="primary"
                :variant="editingSkin ? 'elevated' : 'tonal'"
                class="dialog-action px-6 font-semibold"
                :style="actionColors"
                :disabled="!canSaveDraft"
                @click="saveDraft(false)"
              >
                {{ editingSkin ? t('shared.save') : t('userSkin.saveToLibrary') }}
              </v-btn>
              <v-btn
                v-if="!editingSkin"
                color="success"
                variant="elevated"
                class="dialog-action px-6 font-semibold"
                :style="actionColors"
                :disabled="!canSaveDraft || !canUploadSkin"
                @click="saveDraft(true)"
              >
                {{ t('userSkin.saveAndEquip') }}
              </v-btn>
            </div>
          </div>
        </template>

        <template v-else>
        <!-- Top Toolbar -->
        <div class="flex items-center justify-between gap-3 mb-5">
          <div>
            <h2 class="text-xl font-bold flex items-center gap-2">
              <v-icon color="primary" size="24">accessibility</v-icon>
              {{ t('userSkin.libraryTitle') }}
            </h2>
            <div class="text-xs opacity-50 mt-0.5">
              {{ t('userSkin.librarySubtitle') }}
            </div>
          </div>

          <div class="flex items-center gap-2">
            <v-btn
              color="primary"
              size="default"
              class="font-medium"
              @click="openAddEditor"
            >
              <v-icon start size="18">add</v-icon>
              {{ t('userSkin.newSkin') }}
            </v-btn>

            <v-btn
              icon
              size="small"
              variant="text"
              @click="$emit('update:modelValue', false)"
            >
              <v-icon>close</v-icon>
            </v-btn>
          </div>
        </div>

        <div v-if="loadSkinError" class="mb-4 flex-none">
          <v-alert
            type="error"
            variant="tonal"
            density="compact"
            closable
            @click:close="loadSkinError = ''"
          >
            {{ loadSkinError }}
          </v-alert>
        </div>

        <!-- Filter and Search Row -->
        <div class="flex items-center justify-between gap-3 mb-4">
          <v-text-field
            v-model="searchQuery"
            :placeholder="t('shared.search')"
            prepend-inner-icon="search"
            variant="outlined"
            density="compact"
            hide-details
            clearable
            class="max-w-[280px]"
          />

          <div class="text-xs opacity-60 font-medium px-2 py-1 rounded-md bg-[rgba(var(--v-theme-on-surface),0.05)]">
            {{ customSkins.length }} {{ t('userSkin.savedCount') }}
          </div>
        </div>

        <!-- Skins Grid (Scrollable) -->
        <div class="flex-1 overflow-y-auto pr-1">
          <div
            v-if="filteredSkins.length > 0"
            class="grid grid-cols-4 gap-3"
          >
            <UserSkinCard
              v-for="item in filteredSkins"
              :key="item.id"
              :skin="item"
              :is-selected="selectedSkin?.id === item.id"
              :is-equipped="isItemEquipped(item)"
              @select="selectedSkin = item"
              @equip="onEquipItem"
            />
          </div>

          <!-- Empty State -->
          <div
            v-else
            class="w-full h-full flex flex-col items-center justify-center text-center opacity-50 py-16"
          >
            <v-icon size="56" class="mb-3">face</v-icon>
            <div class="text-base font-semibold">{{ t('userSkin.noSkinsFound') }}</div>
            <div class="text-xs opacity-60 mt-1 max-w-[280px]">{{ t('userSkin.tryAddingOne') }}</div>
          </div>
        </div>
        </template>
      </div>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import SkinView from '@/components/SkinView.vue'
import UserSkinCard from '@/components/UserSkinCard.vue'
import UserSkinMosaicaryCatalog from '@/components/UserSkinMosaicaryCatalog.vue'
import PlayerCape from '@/components/PlayerCape.vue'
import { useLocalStorage } from '@vueuse/core'
import { getDropFilePaths } from '@/composables/dropHandler'
import { useLocaleError } from '@/composables/error'
import { useNotifier } from '@/composables/notifier'
import { useService } from '@/composables/service'
import { SkinLibraryItem, useUserSkinLibrary } from '@/composables/userSkinLibrary'
import { UserSkinModel } from '@/composables/userSkin'
import { AUTHORITY_MICROSOFT, AuthorityMetadata, GameProfileAndTexture, UserProfile, UserServiceKey } from '@xmcl/runtime-api'

const props = defineProps<{
  modelValue: boolean
  user: UserProfile
  profile: GameProfileAndTexture
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const { t } = useI18n()
const { notify } = useNotifier()
const toLocaleError = useLocaleError()
const { customSkins, allSkins, equippedSkinIds, refresh, addSkin, removeSkin, updateSkin, setEquippedSkin, fetchSkinFromUsername } = useUserSkinLibrary()
const { showOpenDialog } = windowController
const { getSupportedAuthorityMetadata } = useService(UserServiceKey)

const skinModel = inject(UserSkinModel)
const canUploadSkin = computed(() => skinModel?.canUploadSkin.value ?? false)

const searchQuery = ref('')
const selectedSkin = ref<SkinLibraryItem | null>(null)
const isEditorOpen = ref(false)
const editingSkin = ref<SkinLibraryItem | null>(null)
const isUploading = ref(false)
const isSavingDraft = ref(false)
const draftName = ref('')
const draftUrl = ref('')
const draftSlim = ref(false)
/** What the figure in the preview does: stands, or walks. */
const previewAnimation = ref<'idle' | 'walking'>('idle')

/**
 * The cape each skin goes on with, by skin id: a cape id of the account, `none` for no cape, or no
 * entry to leave the account's cape as it is. Kept with the window's own storage: the library's
 * records belong to the launcher's service and have no field for it.
 */
const capeMemory = useLocalStorage<Record<string, string>>('skinLibrary_capes', {}, { writeDefaults: false })
const KEEP_CAPE = 'keep'
const NO_CAPE = 'none'
const draftCape = ref(KEEP_CAPE)
/** A cape is worn on the back: the figure turns round for a moment when one is chosen, to show it. */
const showingBack = ref(false)
let turnBack: ReturnType<typeof setTimeout> | undefined
watch(draftCape, (choice, before) => {
  if (!editingSkin.value || before === undefined || choice === KEEP_CAPE || choice === NO_CAPE) return
  showingBack.value = true
  clearTimeout(turnBack)
  turnBack = setTimeout(() => { showingBack.value = false }, 2200)
})
const capes = computed(() => props.profile?.capes ?? [])
const capeChoices = computed(() => [
  { value: KEEP_CAPE, title: t('userSkin.keepCape'), icon: 'history', url: '' },
  { value: NO_CAPE, title: t('userCape.noCape'), icon: 'block', url: '' },
  ...capes.value.map(cape => ({ value: cape.id, title: cape.alias || cape.id, icon: '', url: cape.url })),
])

/** The cape a remembered choice stands for: a url, `null` for none, `undefined` to leave it. */
function capeOf(choice: string | undefined): string | null | undefined {
  if (!choice || choice === KEEP_CAPE) return undefined
  if (choice === NO_CAPE) return null
  return capes.value.find(cape => cape.id === choice)?.url
}

const textureSize = ref('')
function onTextureLoad(event: Event) {
  const image = event.target as HTMLImageElement
  textureSize.value = `${image.naturalWidth} × ${image.naturalHeight}`
}
const importTab = ref('file')

/**
 * Text on the filled buttons below, dark or light by the theme's own colour. A light theme colour
 * (the default green among them) with white on it is hard to read, and the colour is the user's
 * to choose, so it is measured rather than assumed. Set on the buttons themselves: each carries the
 * theme's class, which would set the colours again under anything set on the row.
 */
const actions = ref<HTMLElement>()
const actionColors = ref<Record<string, string>>({})
function readableOn(rgb: string) {
  const [r, g, b] = rgb.split(',').map(part => Number(part.trim()) / 255)
  if ([r, g, b].some(part => Number.isNaN(part))) return undefined
  const linear = (c: number) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  const light = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  // WCAG contrast against black and against white: the larger one wins.
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? '0,0,0' : '255,255,255'
}
function measureActionColors() {
  if (!actions.value) return
  const style = getComputedStyle(actions.value)
  const colors: Record<string, string> = {}
  for (const name of ['primary', 'success']) {
    const on = readableOn(style.getPropertyValue(`--v-theme-${name}`))
    if (on) colors[`--v-theme-on-${name}`] = on
  }
  actionColors.value = colors
}
watch(actions, () => nextTick(measureActionColors))
const mosaicarySelection = ref<{ id: string; name: string; url: string; slim: boolean }>()
const urlInput = ref('')
const isFetchingUrl = ref(false)
const loadSkinError = ref('')
const selectedAuthority = ref(AUTHORITY_MICROSOFT)
const authorities = ref<AuthorityMetadata[]>([])
const savingCurrentSkinCount = ref(0)
const currentSkinSaves = new Map<string, Promise<SkinLibraryItem>>()
let selectionRequest = 0

const currentCape = computed(() => skinModel?.cape.value)
/** The cape on the preview: the one being chosen while editing, else the one kept for the skin. */
const previewCape = computed(() => {
  const chosen = capeOf(isEditorOpen.value && editingSkin.value ? draftCape.value : selectedSkin.value ? capeMemory.value[selectedSkin.value.id] : undefined)
  if (chosen === null) return undefined
  return chosen ?? currentCape.value
})
const authorityItems = computed(() => [
  {
    title: 'Minecraft',
    value: AUTHORITY_MICROSOFT,
    icon: '',
  },
  ...authorities.value
    .filter(metadata => metadata.kind === 'yggdrasil')
    .map(metadata => ({
      title: metadata.authlibInjector?.meta.serverName || new URL(metadata.authority).host,
      value: metadata.authority,
      icon: metadata.favicon || '',
    })),
])
const mosaicaryPreviewUrl = computed(() => {
  if (!mosaicarySelection.value) return ''
  const url = new URL(mosaicarySelection.value.url)
  url.searchParams.set('for', 'view')
  return url.href
})
const previewUrl = computed(() => isEditorOpen.value
  ? mosaicarySelection.value ? mosaicaryPreviewUrl.value : draftUrl.value
  : selectedSkin.value?.url || '')
const previewSlim = computed(() => isEditorOpen.value ? draftSlim.value : selectedSkin.value?.slim || false)
const previewName = computed(() => isEditorOpen.value ? draftName.value : selectedSkin.value?.name || '')
const canSaveDraft = computed(() => !isSavingDraft.value && !!draftUrl.value && !!draftName.value.trim())
const activeProfileSkinUrl = computed(() => (props.profile?.skins ? props.profile.skins.find(s => s.state === 'ACTIVE')?.url : undefined) || props.profile?.textures?.SKIN?.url || '')
const currentSkinDefaultName = computed(() => `${props.profile.name}@${getAuthorityName(props.user.authority)}`)
const currentSkinLegacyName = computed(() => `${props.profile.name}@${props.user.authority}`)
const isSavingCurrentSkin = computed(() => savingCurrentSkinCount.value > 0)
const accountKey = computed(() => `${props.user.id}:${props.profile.id}`)
const activeProfileSlim = computed(() => {
  const active = props.profile?.skins?.find(s => s.state === 'ACTIVE')
  if (active) return active.variant === 'SLIM'
  return props.profile?.textures?.SKIN?.metadata?.model === 'slim'
})

const filteredSkins = computed(() => {
  if (!searchQuery.value) return allSkins.value
  const q = searchQuery.value.toLowerCase()
  return allSkins.value.filter(s => s.name.toLowerCase().includes(q))
})

const currentEquippedSkinId = computed(() => {
  if (activeProfileSkinUrl.value) {
    const found = allSkins.value.find(s => isSkinSource(s, activeProfileSkinUrl.value))
    if (found) return found.id
  }
  const equippedSkinId = equippedSkinIds.value[accountKey.value]
  if (equippedSkinId && allSkins.value.some(s => s.id === equippedSkinId)) {
    return equippedSkinId
  }
  return ''
})

const isCurrentlyEquipped = computed(() => {
  if (!selectedSkin.value) return false
  return isItemEquipped(selectedSkin.value)
})

function isItemEquipped(item: SkinLibraryItem): boolean {
  return item.id === currentEquippedSkinId.value
}

const canSaveCurrentToLibrary = computed(() => {
  if (!activeProfileSkinUrl.value || isSavingCurrentSkin.value) return false
  return !customSkins.value.some(s => isSkinSource(s, activeProfileSkinUrl.value) || isCurrentSkinDefault(s))
})

function getAuthorityName(authority: string) {
  if (authority === AUTHORITY_MICROSOFT) return 'mojang'
  if (authority.startsWith('http://') || authority.startsWith('https://')) {
    return new URL(authority).hostname
  }
  return authority.replace(/^x:\/\//, '')
}

function isSkinSource(skin: SkinLibraryItem, source: string) {
  return skin.source === source || skin.url === source
}

function isCurrentSkinDefault(skin: SkinLibraryItem) {
  return skin.name === currentSkinDefaultName.value || skin.name === currentSkinLegacyName.value
}

async function normalizeCurrentSkinName(skin: SkinLibraryItem) {
  if (skin.name === currentSkinLegacyName.value && skin.name !== currentSkinDefaultName.value) {
    return updateSkin(skin.id, { name: currentSkinDefaultName.value })
  }
  return skin
}

watch([() => props.modelValue, accountKey, activeProfileSkinUrl], async ([open]) => {
  const request = ++selectionRequest
  if (!open) return
  loadSkinError.value = ''
  isEditorOpen.value = false
  editingSkin.value = null
  try {
    await refresh()
    if (request !== selectionRequest || !props.modelValue) return
    const active = allSkins.value.find(s => isItemEquipped(s))
    if (active) {
      selectedSkin.value = await normalizeCurrentSkinName(active)
    } else if (activeProfileSkinUrl.value) {
      const saved = await persistCurrentSkin()
      if (saved && request === selectionRequest && props.modelValue) selectedSkin.value = saved
    } else if (allSkins.value.length > 0) {
      selectedSkin.value = allSkins.value[0]
    }
  } catch (e) {
    if (request === selectionRequest) {
      loadSkinError.value = toLocaleError(e)
    }
  }
})

watch([urlInput, selectedAuthority, importTab], () => {
  loadSkinError.value = ''
})

watch(importTab, (tab, previous) => {
  if (tab === 'mosaicary' || previous === 'mosaicary') {
    mosaicarySelection.value = undefined
    draftUrl.value = ''
    draftName.value = ''
    draftSlim.value = false
  }
}, { flush: 'sync' })

function selectMosaicarySkin(skin: NonNullable<typeof mosaicarySelection.value>) {
  mosaicarySelection.value = skin
  draftUrl.value = skin.url
  draftName.value = skin.name
  draftSlim.value = skin.slim
  loadSkinError.value = ''
}

function openAddEditor() {
  editingSkin.value = null
  draftName.value = ''
  draftUrl.value = ''
  draftSlim.value = false
  urlInput.value = ''
  selectedAuthority.value = props.user.authority?.startsWith('http') ? props.user.authority : AUTHORITY_MICROSOFT
  importTab.value = 'file'
  loadSkinError.value = ''
  isEditorOpen.value = true
  void loadAuthorities()
}

async function loadAuthorities() {
  try {
    authorities.value = await getSupportedAuthorityMetadata()
    if (!authorityItems.value.some(item => item.value === selectedAuthority.value)) {
      selectedAuthority.value = AUTHORITY_MICROSOFT
    }
  } catch (e) {
    notify({ level: 'error', title: t('shared.failed'), body: toLocaleError(e) })
  }
}

function onEditItem(item: SkinLibraryItem) {
  importTab.value = 'file'
  textureSize.value = ''
  draftCape.value = capeMemory.value[item.id] ?? KEEP_CAPE
  editingSkin.value = item
  draftName.value = item.name
  draftUrl.value = item.url
  draftSlim.value = item.slim
  isEditorOpen.value = true
}

function closeEditor() {
  isEditorOpen.value = false
  editingSkin.value = null
  loadSkinError.value = ''
}

function onModelDetected(modelType: 'default' | 'slim') {
  if (isEditorOpen.value && !editingSkin.value && !mosaicarySelection.value && !draftUrl.value.includes('http://launcher/media')) {
    draftSlim.value = modelType === 'slim'
  }
}

function onSkinLoadError() {
  loadSkinError.value = t('userSkin.invalidImage')
}

async function pickFile() {
  const { filePaths } = await showOpenDialog({
    title: t('userSkin.importFile'),
    filters: [{ extensions: ['png'], name: 'PNG Images' }],
  })
  if (filePaths?.[0] && isEditorOpen.value && importTab.value === 'file') setFileSkin(filePaths[0])
}

function onDropFile(event: DragEvent) {
  if (!event.dataTransfer) return
  const [filePath] = getDropFilePaths(event.dataTransfer.files)
  if (filePath?.toLowerCase().endsWith('.png')) setFileSkin(filePath)
}

function setFileSkin(filePath: string) {
  loadSkinError.value = ''
  draftUrl.value = `http://launcher/media?path=${filePath}`
  if (!draftName.value) {
    draftName.value = filePath.split(/[/\\]/).pop()?.replace(/\.png$/i, '') || 'Skin'
  }
}

async function fetchFromUrl() {
  const input = urlInput.value.trim()
  if (!input) return
  loadSkinError.value = ''
  isFetchingUrl.value = true
  try {
    if (input.startsWith('http://') || input.startsWith('https://')) {
      draftUrl.value = input
      if (!draftName.value) draftName.value = 'Web Skin'
    } else {
      const resolved = await fetchSkinFromUsername(input, selectedAuthority.value)
      if (!isEditorOpen.value || importTab.value !== 'url') return
      draftUrl.value = resolved.url
      draftSlim.value = resolved.slim
      if (!draftName.value) draftName.value = `${input}@${getAuthorityName(selectedAuthority.value)}`
    }
  } catch (e) {
    loadSkinError.value = toLocaleError(e)
  } finally {
    isFetchingUrl.value = false
  }
}

async function onDeleteItem(item: SkinLibraryItem) {
  try {
    await removeSkin(item.id)
    if (item.id in capeMemory.value) {
      const { [item.id]: _forgotten, ...others } = capeMemory.value
      capeMemory.value = others
    }
    if (selectedSkin.value?.id === item.id) {
      selectedSkin.value = allSkins.value[0] || null
    }
  } catch (e) {
    notify({ level: 'error', title: t('userSkin.skinDeleteFailed'), body: toLocaleError(e) })
  }
}

async function saveDraft(equipImmediately: boolean) {
  if (!canSaveDraft.value || (equipImmediately && !canUploadSkin.value)) return
  isSavingDraft.value = true
  try {
    if (editingSkin.value) {
      const updated = await updateSkin(editingSkin.value.id, { name: draftName.value.trim(), slim: draftSlim.value })
      const { [editingSkin.value.id]: _previous, ...others } = capeMemory.value
      capeMemory.value = draftCape.value === KEEP_CAPE ? others : { ...others, [editingSkin.value.id]: draftCape.value }
      selectedSkin.value = updated
      notify({ level: 'success', title: t('userSkin.skinUpdated') })
    } else {
      const created = await addSkin({ name: draftName.value.trim(), url: draftUrl.value, slim: draftSlim.value })
      selectedSkin.value = created
      if (equipImmediately) {
        await equipSelectedSkin(created)
      }
    }
    closeEditor()
  } catch (e) {
    if (editingSkin.value) {
      notify({ level: 'error', title: t('userSkin.saveFailed'), body: toLocaleError(e) })
    } else {
      loadSkinError.value = toLocaleError(e)
    }
  } finally {
    isSavingDraft.value = false
  }
}

async function persistCurrentSkin() {
  const url = activeProfileSkinUrl.value
  const name = currentSkinDefaultName.value
  const slim = activeProfileSlim.value
  if (!url) return undefined
  const existing = customSkins.value.find(s => isSkinSource(s, url) || isCurrentSkinDefault(s))
  if (existing) return normalizeCurrentSkinName(existing)

  const saving = currentSkinSaves.get(url)
  if (saving) return saving

  const promise = addSkin({ name, url, slim })
  currentSkinSaves.set(url, promise)
  savingCurrentSkinCount.value++
  try {
    return await promise
  } finally {
    currentSkinSaves.delete(url)
    savingCurrentSkinCount.value--
  }
}

async function saveCurrentToLibrary() {
  try {
    const saved = await persistCurrentSkin()
    if (saved) selectedSkin.value = saved
  } catch (e) {
    loadSkinError.value = toLocaleError(e)
  }
}

async function exportSelectedSkin() {
  if (!selectedSkin.value) return
  const { showSaveDialog } = windowController
  const fileName = selectedSkin.value.name.replace(/[<>:"/\\|?*]/g, '_')
  const { filePath } = await showSaveDialog({
    title: t('userSkin.saveTitle'),
    defaultPath: `${fileName}.png`,
    filters: [{ extensions: ['png'], name: 'PNG Images' }],
  })
  if (filePath && skinModel?.exportTo) {
    try {
      await skinModel.exportTo({ path: filePath, url: selectedSkin.value.url })
      notify({ level: 'success', title: t('userSkin.saveSuccess') })
    } catch (e) {
      notify({
        level: 'error',
        title: t('userSkin.saveFailed'),
        body: toLocaleError(e),
      })
    }
  }
}

async function equipSelectedSkin(targetSkin?: SkinLibraryItem) {
  const item = targetSkin || selectedSkin.value
  if (!item || !item.url || !skinModel) return
  isUploading.value = true
  try {
    skinModel.skin.value = item.url
    skinModel.slim.value = item.slim
    // The cape kept for this skin goes on with it; a cape the account no longer has is left alone.
    const cape = capeOf(capeMemory.value[item.id])
    if (cape !== undefined && skinModel.canUploadCape.value) skinModel.cape.value = cape ?? undefined
    await skinModel.save()
    await setEquippedSkin(accountKey.value, item.id)
    selectedSkin.value = item
  } catch (e) {
    notify({
      level: 'error',
      title: t('userSkin.uploadFailed'),
      body: toLocaleError(e),
    })
  } finally {
    isUploading.value = false
  }
}

function onEquipItem(item: SkinLibraryItem) {
  selectedSkin.value = item
  equipSelectedSkin(item)
}
</script>

<style scoped>
.skin-library-dialog {
  background: rgba(var(--v-theme-surface), 0.95);
  backdrop-filter: blur(20px);
  max-height: calc(100dvh - 48px);
}

.file-drop-zone {
  background: rgba(var(--v-theme-surface), 0.5);
}

.authority-select {
  width: 190px;
}

.cape-choices {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(5.25rem, 1fr));
  gap: 0.625rem;
}

.cape-choice {
  display: flex;
  border: 0;
  flex-direction: column;
  align-items: center;
  gap: 0.375rem;
  padding: 0.5rem 0.375rem;
  border-radius: 0.75rem;
  background: rgba(var(--v-theme-on-surface), 0.03);
  color: inherit;
  cursor: pointer;
  transition: background 0.3s ease, box-shadow 0.3s ease;
}

.cape-choice:hover {
  background: rgba(var(--v-theme-on-surface), 0.07);
}

.cape-choice.cape-choice--on {
  background: rgba(var(--v-theme-primary), 0.1);
  box-shadow: inset 0 0 0 1.5px rgba(var(--v-theme-primary), 0.5);
}

.cape-choice:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

.cape-choice-picture {
  display: flex;
  width: 40px;
  height: 60px;
  align-items: center;
  justify-content: center;
}

/* The launcher's cape picture is 80 by 120; here it sits at half that. */
.cape-choice-cape {
  flex: none;
  transform: scale(0.5);
}

.cape-choice-name {
  max-width: 100%;
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.75;
}

.skin-texture {
  width: 128px;
  height: 128px;
  flex: none;
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
  background-image:
    linear-gradient(45deg, rgba(var(--v-theme-on-surface), 0.05) 25%, transparent 25%, transparent 75%, rgba(var(--v-theme-on-surface), 0.05) 75%),
    linear-gradient(45deg, rgba(var(--v-theme-on-surface), 0.05) 25%, transparent 25%, transparent 75%, rgba(var(--v-theme-on-surface), 0.05) 75%);
  background-position: 0 0, 8px 8px;
  background-size: 16px 16px;
  image-rendering: pixelated;
}

.preview-pose .v-btn {
  min-width: 0;
  padding: 0 0.5rem;
}

.preview-model .v-btn {
  min-width: 0;
  padding: 0 0.5rem;
  text-transform: none;
  letter-spacing: normal;
}

/* Disabled, these read as disabled: grey, not the same colour faded to white on white. */
.dialog-action.v-btn--disabled {
  opacity: 1;
  background: rgba(var(--v-theme-on-surface), 0.08) !important;
  color: rgba(var(--v-theme-on-surface), 0.38) !important;
  box-shadow: none !important;
}
</style>
