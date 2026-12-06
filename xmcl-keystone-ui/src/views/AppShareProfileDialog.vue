<template>
  <v-dialog
    :model-value="isShown"
    :width="560"
    transition="dialog-transition"
    @update:model-value="onModelUpdate"
  >
    <v-card
      data-testid="share-profile-dialog"
      class="share-profile-dialog relative overflow-hidden"
    >
      <div class="px-6 pt-6 pb-3 flex items-start justify-between gap-4">
        <div class="flex items-center gap-3">
          <div class="flex items-center justify-center rounded-xl bg-primary/15 text-primary p-2.5">
            <v-icon size="24">share</v-icon>
          </div>
          <div>
            <h2 class="text-lg font-bold leading-snug">
              {{ t('shareProfile.title') }}
            </h2>
            <p class="text-xs opacity-70 mt-0.5">
              {{ preview?.name || instance.name }}
            </p>
          </div>
        </div>

        <v-btn
          data-testid="share-profile-close-button"
          :aria-label="t('shared.close')"
          icon="close"
          variant="text"
          density="comfortable"
          @click="hide()"
        />
      </div>

      <v-card-text class="px-6 pt-2 pb-5 flex flex-col gap-4">
        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          density="comfortable"
          class="rounded-lg"
        >
          {{ errorMessage }}
        </v-alert>

        <!-- Loading preview -->
        <div v-if="loadingPreview" class="flex items-center gap-3 py-6 justify-center opacity-80">
          <v-progress-circular indeterminate size="22" width="2" color="primary" />
          <span class="text-sm">{{ t('shareProfile.scanningMods') }}</span>
        </div>

        <template v-else-if="preview">
          <!-- Link box when already shared (Office-like share link bar) -->
          <div
            v-if="activeLink"
            data-testid="share-profile-link-section"
            class="rounded-xl border border-primary/30 bg-primary/5 p-3.5 flex flex-col gap-2.5"
          >
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="font-medium text-primary flex items-center gap-1.5">
                <v-icon size="16" color="primary">link</v-icon>
                {{ t('shareProfile.linkReadyTitle') }}
              </span>
              <span class="opacity-70">
                {{ t('shareProfile.revisionLabel', { revision: activeLink.revision }) }}
              </span>
            </div>

            <div class="flex items-center gap-2">
              <v-text-field
                :model-value="activeLink.url"
                data-testid="share-profile-url-input"
                readonly
                hide-details
                density="compact"
                variant="outlined"
                class="flex-grow font-mono text-xs"
                @focus="($event.target as HTMLInputElement)?.select()"
              />
              <v-btn
                data-testid="share-profile-copy-button"
                :color="copied ? 'success' : 'primary'"
                variant="flat"
                class="shrink-0"
                @click="copyLink"
              >
                <v-icon start size="18">{{ copied ? 'check' : 'content_copy' }}</v-icon>
                {{ copied ? t('shareProfile.copied') : t('shareProfile.copyLink') }}
              </v-btn>
            </div>

            <p class="text-xs opacity-70 m-0">
              {{ t('shareProfile.friendPasteHint') }}
            </p>
          </div>

          <!-- Transparent explanation of what is uploaded and where -->
          <div class="rounded-xl surface-card-row p-3.5 flex flex-col gap-2 text-xs leading-relaxed">
            <div class="font-semibold text-sm flex items-center gap-1.5">
              <v-icon size="18" color="primary">cloud_upload</v-icon>
              {{ t('shareProfile.whatWillBeUploadedTitle') }}
            </div>
            <p class="m-0 opacity-85">
              {{ t('shareProfile.uploadDestinationNotice', { host: apiHost }) }}
            </p>
            <ul class="m-0 pl-4 flex flex-col gap-1 opacity-80">
              <li>{{ t('shareProfile.uploadIncludes', { count: preview.mods.length, mc: preview.runtime.minecraft || '?' }) }}</li>
              <li>{{ t('shareProfile.uploadExcludes') }}</li>
              <li>{{ t('shareProfile.publicReadNotice') }}</li>
            </ul>
          </div>

          <!-- Summary chips -->
          <div class="flex flex-wrap items-center gap-2">
            <v-chip size="small" variant="tonal" color="primary">
              <v-icon start size="15">extension</v-icon>
              {{ t('shareProfile.includedModsCount', { count: preview.mods.length }) }}
            </v-chip>
            <v-chip v-if="preview.runtime.minecraft" size="small" variant="tonal">
              Minecraft {{ preview.runtime.minecraft }}
            </v-chip>
            <v-chip v-if="loaderLabel" size="small" variant="tonal">
              {{ loaderLabel }}
            </v-chip>
          </div>

          <!-- Skipped local-only mods disclosure -->
          <div
            v-if="preview.skippedMods.length > 0"
            class="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs"
          >
            <button
              type="button"
              class="w-full flex items-center justify-between text-left font-medium text-amber-300"
              @click="showSkipped = !showSkipped"
            >
              <span class="flex items-center gap-1.5">
                <v-icon size="16" color="warning">info</v-icon>
                {{ t('shareProfile.skippedModsNotice', { count: preview.skippedMods.length }) }}
              </span>
              <v-icon size="18">{{ showSkipped ? 'expand_less' : 'expand_more' }}</v-icon>
            </button>
            <ul v-if="showSkipped" class="mt-2 mb-0 pl-5 max-h-32 overflow-y-auto opacity-85 font-mono">
              <li v-for="modFile in preview.skippedMods" :key="modFile">
                {{ modFile }}
              </li>
            </ul>
          </div>

          <!-- Account's existing shared profiles (list / recover / delete) -->
          <div
            v-if="accountProfiles.length > 0"
            data-testid="share-profile-account-list"
            class="rounded-xl border border-white/10 surface-card-row p-3 text-xs"
          >
            <button
              type="button"
              data-testid="share-profile-account-list-toggle"
              class="w-full flex items-center justify-between text-left font-medium"
              @click="showAccountProfiles = !showAccountProfiles"
            >
              <span class="flex items-center gap-1.5">
                <v-icon size="16" color="primary">folder_shared</v-icon>
                {{ t('shareProfile.mySharedLinksTitle', { count: accountProfiles.length, limit: accountProfileLimit }) }}
              </span>
              <v-icon size="18">{{ showAccountProfiles ? 'expand_less' : 'expand_more' }}</v-icon>
            </button>
            <div v-if="showAccountProfiles" class="mt-2.5 flex flex-col gap-1.5 max-h-44 overflow-y-auto">
              <div
                v-for="item in accountProfiles"
                :key="item.id"
                class="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 bg-black/15"
              >
                <div class="min-w-0 flex-1">
                  <div class="font-medium truncate flex items-center gap-1.5">
                    <span>{{ item.name }}</span>
                    <span class="opacity-60 font-normal">
                      {{ t('shareProfile.revisionLabel', { revision: item.revision }) }}
                    </span>
                    <v-chip
                      v-if="activeLink?.id === item.id"
                      size="x-small"
                      color="primary"
                      variant="tonal"
                    >
                      {{ t('shareProfile.currentLinkBadge') }}
                    </v-chip>
                  </div>
                  <div class="opacity-65 truncate">
                    Minecraft {{ item.runtime.minecraft || '?' }} · {{ t('shareProfile.includedModsCount', { count: item.modCount }) }}
                  </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <v-btn
                    v-if="activeLink?.id !== item.id"
                    size="x-small"
                    variant="tonal"
                    color="primary"
                    :loading="publishingTargetId === item.id"
                    :disabled="publishing || deleting || deletingId !== undefined"
                    @click="onReuseProfile(item.id)"
                  >
                    {{ t('shareProfile.overwriteThisLink') }}
                  </v-btn>
                  <v-btn
                    icon="content_copy"
                    size="x-small"
                    variant="text"
                    :aria-label="t('shareProfile.copyLink')"
                    @click="copyUrl(item.url)"
                  />
                  <v-btn
                    icon="delete_outline"
                    size="x-small"
                    variant="text"
                    color="error"
                    :aria-label="t('shareProfile.stopSharing')"
                    :loading="deletingId === item.id"
                    :disabled="publishing || deleting || (deletingId !== undefined && deletingId !== item.id)"
                    @click="onDeleteAccountProfile(item.id)"
                  />
                </div>
              </div>
            </div>
          </div>
        </template>
      </v-card-text>

      <v-divider />

      <v-card-actions class="px-6 py-3.5 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1">
          <v-btn
            v-if="activeLink"
            data-testid="share-profile-delete-button"
            variant="text"
            color="error"
            size="small"
            :loading="deleting"
            :disabled="publishing || loadingPreview"
            @click="onDeleteLink"
          >
            <v-icon start size="16">link_off</v-icon>
            {{ confirmDelete ? t('shareProfile.confirmStopSharing') : t('shareProfile.stopSharing') }}
          </v-btn>
          <v-btn
            v-else
            variant="text"
            size="small"
            class="opacity-75"
            @click="goToExportModpack"
          >
            {{ t('modpack.export') }}
          </v-btn>
        </div>

        <div class="flex items-center gap-2">
          <v-btn
            variant="text"
            :disabled="publishing || deleting"
            @click="hide()"
          >
            {{ activeLink ? t('shared.close') : t('shared.cancel') }}
          </v-btn>
          <v-btn
            data-testid="share-profile-publish-button"
            color="primary"
            variant="flat"
            :loading="publishing"
            :disabled="loadingPreview || deleting || !preview"
            @click="onPublish"
          >
            <v-icon start size="18">{{ activeLink ? 'sync' : 'share' }}</v-icon>
            {{ activeLink ? t('shareProfile.updateLink') : t('shareProfile.createLink') }}
          </v-btn>
        </div>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { useDialog } from '@/composables/dialog'
import { kInstance } from '@/composables/instance'
import { ShareProfileDialogKey } from '@/composables/instanceUpdate'
import { injection } from '@/util/inject'
import {
  SharedProfileServiceKey,
  type SharedProfilePayload,
  type SharedProfilePreview,
  type SharedProfileSummary,
} from '@xmcl/runtime-api'

const { t } = useI18n()
const router = useRouter()
const { path: currentInstancePath, instance } = injection(kInstance)
const {
  previewSharedProfile,
  listSharedProfiles,
  publishSharedProfile,
  deleteSharedProfile,
  deleteSharedProfileById,
} = useService(SharedProfileServiceKey)

const preview = ref<SharedProfilePreview | undefined>(undefined)
const published = ref<SharedProfilePayload | undefined>(undefined)
const accountProfiles = ref<SharedProfileSummary[]>([])
const accountProfileLimit = ref(20)
const showAccountProfiles = ref(false)
const loadingPreview = ref(false)
const publishing = ref(false)
const publishingTargetId = ref<string | undefined>(undefined)
const deleting = ref(false)
const deletingId = ref<string | undefined>(undefined)
const confirmDelete = ref(false)
const showSkipped = ref(false)
const copied = ref(false)
const errorMessage = ref('')
let copyTimer: ReturnType<typeof setTimeout> | undefined

const { isShown, parameter, hide } = useDialog(
  ShareProfileDialogKey,
  (param) => {
    void loadPreview(param)
  },
  () => {
    confirmDelete.value = false
    copied.value = false
    if (copyTimer) {
      clearTimeout(copyTimer)
      copyTimer = undefined
    }
  },
)

const targetInstancePath = computed(() => parameter.value || currentInstancePath.value)

const activeLink = computed(() => {
  if (published.value) {
    return {
      id: published.value.id,
      url: published.value.url,
      revision: published.value.revision,
    }
  }
  if (preview.value?.existing) {
    return {
      id: preview.value.existing.id,
      url: preview.value.existing.url,
      revision: preview.value.existing.revision,
    }
  }
  return undefined
})

const apiHost = computed(() => {
  const origin = preview.value?.apiOrigin
  if (!origin) return 'api.xmcl.app'
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
})

const loaderLabel = computed(() => {
  const rt = preview.value?.runtime
  if (!rt) return ''
  if (rt.fabricLoader) return `Fabric ${rt.fabricLoader}`
  if (rt.neoForged) return `NeoForge ${rt.neoForged}`
  if (rt.forge) return `Forge ${rt.forge}`
  if (rt.quiltLoader) return `Quilt ${rt.quiltLoader}`
  return ''
})

async function refreshAccountProfiles() {
  try {
    const res = await listSharedProfiles()
    accountProfiles.value = res.profiles
    accountProfileLimit.value = res.limit
  } catch {
    // Non-blocking: account list is supplementary
  }
}

async function loadPreview(explicitPath?: string) {
  const instPath = explicitPath || parameter.value || currentInstancePath.value
  if (!instPath) return
  loadingPreview.value = true
  errorMessage.value = ''
  confirmDelete.value = false
  showSkipped.value = false
  published.value = undefined
  try {
    const [previewResult] = await Promise.all([
      previewSharedProfile(instPath),
      refreshAccountProfiles(),
    ])
    preview.value = previewResult
    // Auto-expand existing links if this instance isn't bound yet but the account already has shared links
    showAccountProfiles.value = !previewResult.existing && accountProfiles.value.length > 0
  } catch (e: any) {
    errorMessage.value = e?.message || t('shareProfile.previewFailed')
  } finally {
    loadingPreview.value = false
  }
}

function onModelUpdate(val: boolean) {
  if (!val) hide()
}

async function publishToTarget(targetProfileId?: string) {
  const instPath = targetInstancePath.value
  if (!instPath) return
  publishing.value = true
  publishingTargetId.value = targetProfileId
  errorMessage.value = ''
  confirmDelete.value = false
  try {
    const result = await publishSharedProfile({
      instancePath: instPath,
      targetProfileId,
    })
    published.value = result
    if (preview.value) {
      preview.value = {
        ...preview.value,
        existing: {
          id: result.id,
          url: result.url,
          revision: result.revision,
          updatedAt: result.updatedAt,
        },
      }
    }
    await refreshAccountProfiles()
  } catch (e: any) {
    errorMessage.value = e?.message || t('shareProfile.publishFailed')
  } finally {
    publishing.value = false
    publishingTargetId.value = undefined
  }
}

async function onPublish() {
  await publishToTarget()
}

async function onReuseProfile(profileId: string) {
  await publishToTarget(profileId)
}

async function onDeleteLink() {
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  const instPath = targetInstancePath.value
  if (!instPath) return
  deleting.value = true
  errorMessage.value = ''
  try {
    await deleteSharedProfile(instPath)
    published.value = undefined
    confirmDelete.value = false
    if (preview.value) {
      preview.value = {
        ...preview.value,
        existing: undefined,
      }
    }
    await refreshAccountProfiles()
  } catch (e: any) {
    errorMessage.value = e?.message || t('shareProfile.deleteFailed')
  } finally {
    deleting.value = false
  }
}

async function onDeleteAccountProfile(profileId: string) {
  deletingId.value = profileId
  errorMessage.value = ''
  try {
    await deleteSharedProfileById(profileId)
    if (activeLink.value?.id === profileId) {
      published.value = undefined
      confirmDelete.value = false
      if (preview.value) {
        preview.value = {
          ...preview.value,
          existing: undefined,
        }
      }
    }
    await refreshAccountProfiles()
  } catch (e: any) {
    errorMessage.value = e?.message || t('shareProfile.deleteFailed')
  } finally {
    deletingId.value = undefined
  }
}

function copyUrl(url: string) {
  windowController.writeClipboard(url)
}

function copyLink() {
  const url = activeLink.value?.url
  if (!url) return
  copyUrl(url)
  copied.value = true
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copied.value = false
  }, 3000)
}

function goToExportModpack() {
  hide()
  void router.push('/base-setting?target=modpack')
}
</script>
