<template>
  <div>
    <SettingItem :description="t('setting.linkedDirectoriesDescription')" :title-class="errorText ? 'text-error' : ''">
      <template #title>
        <v-icon start size="small" :color="errorText ? 'error' : 'primary'">folder</v-icon>
        {{ t('setting.location') }}
      </template>
      <template #action>
        <div class="flex items-center gap-2 flex-wrap justify-end">
          <v-btn variant="tonal" size="small" prepend-icon="local_shipping" @click="emit('migrate')">
            {{ t('setting.migrateFromOther') }}
          </v-btn>
          <v-btn
            v-if="linkedDirectories.length > 0"
            variant="tonal"
            size="small"
            :loading="scanningAll"
            prepend-icon="refresh"
            data-testid="linked-dirs-rescan-all"
            @click="onScanAll"
          >
            {{ t('setting.linkedDirectoriesScanAll') }}
          </v-btn>
          <v-btn
            color="primary"
            size="small"
            :loading="adding"
            prepend-icon="create_new_folder"
            data-testid="linked-dirs-add"
            @click="onAddDirectory"
          >
            {{ t('setting.linkedDirectoriesAdd') }}
          </v-btn>
        </div>
      </template>
    </SettingItem>

    <div class="px-4 pb-2 flex flex-col gap-2">
      <v-alert
        v-if="feedback"
        :type="feedback.type"
        variant="tonal"
        density="compact"
        closable
        @click:close="feedback = null"
      >
        {{ feedback.text }}
      </v-alert>

      <div class="dir-list">
        <div class="dir-row">
          <v-icon :color="errorText ? 'error' : 'primary'" size="20" class="shrink-0">folder</v-icon>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 min-w-0">
              <span class="text-body-2 font-weight-medium truncate">{{ primaryName }}</span>
              <v-chip size="x-small" variant="tonal" color="primary" label class="shrink-0">
                {{ t('setting.linkedDirectoriesPrimary') }}
              </v-chip>
              <span class="text-caption dir-muted shrink-0">
                {{ t('setting.linkedDirectoriesCount', { count: primaryInstanceCount }) }}
              </span>
            </div>
            <div
              class="text-caption truncate"
              :class="errorText ? 'text-error' : 'dir-muted'"
              :title="errorText || root"
            >
              {{ errorText || root }}
            </div>
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <v-btn
              variant="text"
              size="small"
              prepend-icon="edit"
              @click="emit('browse')"
            >
              {{ t('setting.changeRootLocation') }}
            </v-btn>
            <v-btn
              icon="folder_open"
              variant="text"
              size="small"
              density="compact"
              :title="t('setting.showRootLocation')"
              :aria-label="t('setting.showRootLocation')"
              @click="emit('show')"
            />
          </div>
        </div>

        <div
          v-for="dir in linkedDirectories"
          :key="dir.id"
          class="dir-row"
          :class="{ 'dir-row--disabled': !dir.enabled }"
        >
          <v-icon :color="dir.enabled ? 'primary' : undefined" size="20" class="shrink-0">
            {{ dir.enabled ? 'folder_special' : 'folder_off' }}
          </v-icon>
          <div class="min-w-0 flex-1">
            <div v-if="editingId === dir.id" class="flex items-center gap-1.5">
              <v-text-field
                ref="renameInputRef"
                v-model="editingName"
                density="compact"
                variant="outlined"
                hide-details
                class="max-w-60"
                @keydown.enter="commitRename(dir.id)"
                @keydown.esc="editingId = null"
                @blur="commitRename(dir.id)"
              />
            </div>
            <div v-else class="flex items-center gap-2 min-w-0">
              <span class="text-body-2 font-weight-medium truncate">{{ dir.name }}</span>
              <span class="text-caption dir-muted shrink-0">
                {{ t('setting.linkedDirectoriesCount', { count: countInstances(dir.path) }) }}
              </span>
            </div>
            <div class="text-caption dir-muted truncate" :title="dir.path">
              {{ dir.path }}
            </div>
          </div>

          <div class="flex items-center gap-0.5 shrink-0">
            <v-btn
              icon="edit"
              variant="text"
              size="small"
              density="compact"
              :title="t('setting.linkedDirectoriesRename')"
              :aria-label="t('setting.linkedDirectoriesRename')"
              @click="startRename(dir.id, dir.name)"
            />
            <v-btn
              icon="refresh"
              variant="text"
              size="small"
              density="compact"
              :loading="scanningId === dir.id"
              :disabled="!dir.enabled"
              :title="t('setting.linkedDirectoriesScan')"
              :aria-label="t('setting.linkedDirectoriesScan')"
              @click="onScanOne(dir.id)"
            />
            <v-btn
              icon="folder_open"
              variant="text"
              size="small"
              density="compact"
              :title="t('setting.showRootLocation')"
              :aria-label="t('setting.showRootLocation')"
              @click="openDirectory(dir.path)"
            />
            <v-btn
              icon="link_off"
              variant="text"
              size="small"
              density="compact"
              color="error"
              :title="t('setting.linkedDirectoriesUnlinkHint')"
              :aria-label="t('setting.linkedDirectoriesUnlink')"
              @click="onRemove(dir.id)"
            />
            <v-switch
              :model-value="dir.enabled"
              color="primary"
              density="compact"
              hide-details
              class="ml-1"
              @update:model-value="onToggle(dir.id, Boolean($event))"
            />
          </div>
        </div>
      </div>
    </div>

    <v-dialog v-model="conflictDialogOpen" max-width="580" persistent>
      <v-card class="conflict-dialog-card">
        <div class="px-5 pt-5 pb-3 flex items-start gap-3">
          <div class="conflict-header-icon">
            <v-icon color="warning" size="22">content_copy</v-icon>
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-h6 font-weight-bold leading-tight">
              {{ t('setting.linkedDirectoriesConflictTitle') }}
            </div>
            <div class="text-caption dir-muted mt-1">
              {{ t('setting.linkedDirectoriesConflictDescription') }}
            </div>
          </div>
        </div>

        <v-divider />

        <div class="px-5 py-4 flex flex-col gap-3 max-h-96 overflow-y-auto">
          <div
            v-for="(conflict, index) in pendingConflicts"
            :key="conflict.name + index"
            class="conflict-group"
          >
            <div class="conflict-group__header">
              <v-icon size="16" color="primary">layers</v-icon>
              <span class="text-body-2 font-weight-bold truncate">{{ conflict.name }}</span>
            </div>

            <div class="flex flex-col gap-1.5">
              <div
                v-for="cand in conflict.candidates"
                :key="cand.path"
                class="conflict-option"
                :class="{ 'conflict-option--selected': conflictSelections[index] === cand.path }"
                role="radio"
                tabindex="0"
                :aria-checked="conflictSelections[index] === cand.path"
                @click="conflictSelections[index] = cand.path"
                @keydown.enter.prevent="conflictSelections[index] = cand.path"
                @keydown.space.prevent="conflictSelections[index] = cand.path"
              >
                <v-icon
                  size="20"
                  :color="conflictSelections[index] === cand.path ? 'primary' : undefined"
                  class="shrink-0"
                  :class="{ 'dir-muted': conflictSelections[index] !== cand.path }"
                >
                  {{ conflictSelections[index] === cand.path ? 'radio_button_checked' : 'radio_button_unchecked' }}
                </v-icon>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <v-icon size="15" :color="cand.isPrimary ? 'primary' : undefined" class="shrink-0">
                      {{ cand.isPrimary ? 'folder' : 'folder_special' }}
                    </v-icon>
                    <span class="text-body-2 font-weight-medium">{{ cand.sourceName }}</span>
                    <v-chip v-if="cand.isPrimary" size="x-small" variant="tonal" color="primary" label>
                      {{ t('setting.linkedDirectoriesPrimary') }}
                    </v-chip>
                    <span v-if="cand.minecraft" class="conflict-meta-pill">{{ cand.minecraft }}</span>
                    <span v-if="cand.modloader" class="conflict-meta-pill">{{ cand.modloader }}</span>
                  </div>
                  <div class="text-caption dir-muted conflict-path truncate mt-0.5" :title="cand.path">
                    {{ cand.path }}
                  </div>
                </div>
              </div>

              <div
                class="conflict-option"
                :class="{ 'conflict-option--selected': conflictSelections[index] === KEEP_BOTH }"
                role="radio"
                tabindex="0"
                :aria-checked="conflictSelections[index] === KEEP_BOTH"
                @click="conflictSelections[index] = KEEP_BOTH"
                @keydown.enter.prevent="conflictSelections[index] = KEEP_BOTH"
                @keydown.space.prevent="conflictSelections[index] = KEEP_BOTH"
              >
                <v-icon
                  size="20"
                  :color="conflictSelections[index] === KEEP_BOTH ? 'primary' : undefined"
                  class="shrink-0"
                  :class="{ 'dir-muted': conflictSelections[index] !== KEEP_BOTH }"
                >
                  {{ conflictSelections[index] === KEEP_BOTH ? 'radio_button_checked' : 'radio_button_unchecked' }}
                </v-icon>
                <v-icon size="15" class="dir-muted shrink-0">library_add_check</v-icon>
                <span class="text-body-2 font-weight-medium">{{ t('setting.linkedDirectoriesConflictKeepBoth') }}</span>
              </div>
            </div>
          </div>
        </div>

        <v-divider />

        <v-card-actions class="px-5 py-3">
          <v-spacer />
          <v-btn variant="text" @click="closeConflictDialog">
            {{ t('shared.cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="resolvingConflicts"
            @click="applyConflictResolutions"
          >
            {{ t('setting.linkedDirectoriesConflictApply') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import SettingItem from '@/components/SettingItem.vue'
import { kInstances } from '@/composables/instances'
import { useService } from '@/composables/service'
import { injection } from '@/util/inject'
import {
  BaseServiceKey,
  InstanceServiceKey,
  type LinkedDirectoryConflict,
} from '@xmcl/runtime-api'
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const KEEP_BOTH = '__both__'

const props = defineProps<{
  root: string
  errorText?: string
}>()

const emit = defineEmits<{
  (e: 'browse'): void
  (e: 'show'): void
  (e: 'migrate'): void
}>()

const { t } = useI18n()
const { linkedDirectories, allInstances } = injection(kInstances)
const {
  addLinkedDirectory,
  removeLinkedDirectory,
  toggleLinkedDirectory,
  renameLinkedDirectory,
  scanLinkedDirectory,
  scanAllLinkedDirectories,
  resolveLinkedDirectoryConflicts,
} = useService(InstanceServiceKey)
const { openDirectory } = useService(BaseServiceKey)

const adding = ref(false)
const scanningAll = ref(false)
const scanningId = ref<string | null>(null)
const editingId = ref<string | null>(null)
const editingName = ref('')
const renameInputRef = ref<Array<{ focus?: () => void }> | { focus?: () => void } | null>(null)
const feedback = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const conflictDialogOpen = ref(false)
const pendingConflicts = ref<LinkedDirectoryConflict[]>([])
const conflictSelections = ref<string[]>([])
const resolvingConflicts = ref(false)

function openConflictDialog(conflicts: LinkedDirectoryConflict[]) {
  if (conflicts.length === 0) return
  pendingConflicts.value = conflicts
  conflictSelections.value = conflicts.map(c => c.candidates[0]?.path ?? KEEP_BOTH)
  conflictDialogOpen.value = true
}

function closeConflictDialog() {
  const unresolved = pendingConflicts.value
  conflictDialogOpen.value = false
  pendingConflicts.value = []
  conflictSelections.value = []
  if (unresolved.length > 0) {
    // Keep existing (first candidate) and hide incoming duplicates so pending entries don't linger
    const resolutions = unresolved.map(conflict => ({
      keepPaths: conflict.candidates.slice(0, 1).map(c => c.path),
      hidePaths: conflict.candidates.slice(1).map(c => c.path),
    }))
    void resolveLinkedDirectoryConflicts(resolutions).catch(() => undefined)
  }
}

async function applyConflictResolutions() {
  resolvingConflicts.value = true
  try {
    const resolutions = pendingConflicts.value.map((conflict, idx) => {
      const choice = conflictSelections.value[idx]
      if (choice === KEEP_BOTH) {
        return {
          keepPaths: conflict.candidates.map(c => c.path),
          hidePaths: [],
        }
      }
      return {
        keepPaths: conflict.candidates.filter(c => c.path === choice).map(c => c.path),
        hidePaths: conflict.candidates.filter(c => c.path !== choice).map(c => c.path),
      }
    })
    await resolveLinkedDirectoryConflicts(resolutions)
    conflictDialogOpen.value = false
    pendingConflicts.value = []
    conflictSelections.value = []
  } finally {
    resolvingConflicts.value = false
  }
}

function normalizePath(p: string) {
  const slash = p.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-zA-Z]:/.test(slash) ? slash.toLowerCase() : slash
}

const primaryName = computed(() => {
  const cleaned = props.root.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = cleaned.split('/')
  return parts[parts.length - 1] || props.root
})

function countInstances(dirPath: string): number {
  const base = normalizePath(dirPath)
  const prefix = `${base}/`
  return allInstances.value.reduce((count, inst) => {
    const p = normalizePath(inst.path)
    return (p === base || p.startsWith(prefix)) ? count + 1 : count
  }, 0)
}

const primaryInstanceCount = computed(() => countInstances(props.root))

async function onAddDirectory() {
  feedback.value = null
  const result = await windowController.showOpenDialog({
    title: t('setting.linkedDirectoriesAdd'),
    properties: ['openDirectory'],
  })
  if (result.canceled || !result.filePaths?.[0]) return

  adding.value = true
  try {
    const { directory, discoveredCount, conflicts } = await addLinkedDirectory({ path: result.filePaths[0] })
    feedback.value = {
      type: 'success',
      text: t('setting.linkedDirectoriesAdded', { name: directory.name, count: discoveredCount }),
    }
    openConflictDialog(conflicts)
  } catch (e: any) {
    const isManaged = e?.name === 'LinkedDirectoryManagedError'
    feedback.value = {
      type: 'error',
      text: isManaged ? t('setting.linkedDirectoriesManagedError') : t('setting.linkedDirectoriesAddError'),
    }
  } finally {
    adding.value = false
  }
}

async function onToggle(id: string, enabled: boolean) {
  feedback.value = null
  try {
    const { conflicts } = await toggleLinkedDirectory(id, enabled)
    openConflictDialog(conflicts)
  } catch {
    feedback.value = {
      type: 'error',
      text: t('setting.linkedDirectoriesAddError'),
    }
  }
}

async function onRemove(id: string) {
  feedback.value = null
  try {
    await removeLinkedDirectory(id)
  } catch {
    feedback.value = {
      type: 'error',
      text: t('setting.linkedDirectoriesAddError'),
    }
  }
}

async function onScanOne(id: string) {
  feedback.value = null
  scanningId.value = id
  try {
    const { discoveredCount, conflicts } = await scanLinkedDirectory(id)
    feedback.value = {
      type: 'success',
      text: t('setting.linkedDirectoriesScanned', { count: discoveredCount }),
    }
    openConflictDialog(conflicts)
  } catch {
    feedback.value = {
      type: 'error',
      text: t('setting.linkedDirectoriesAddError'),
    }
  } finally {
    scanningId.value = null
  }
}

async function onScanAll() {
  feedback.value = null
  scanningAll.value = true
  try {
    const { discoveredCount, conflicts } = await scanAllLinkedDirectories()
    feedback.value = {
      type: 'success',
      text: t('setting.linkedDirectoriesScanned', { count: discoveredCount }),
    }
    openConflictDialog(conflicts)
  } catch {
    feedback.value = {
      type: 'error',
      text: t('setting.linkedDirectoriesAddError'),
    }
  } finally {
    scanningAll.value = false
  }
}

function startRename(id: string, currentName: string) {
  editingId.value = id
  editingName.value = currentName
  void nextTick(() => {
    const target = Array.isArray(renameInputRef.value) ? renameInputRef.value[0] : renameInputRef.value
    target?.focus?.()
  })
}

async function commitRename(id: string) {
  if (editingId.value !== id) return
  const next = editingName.value.trim()
  editingId.value = null
  if (next) {
    await renameLinkedDirectory(id, next)
  }
}
</script>

<style scoped>
.dir-muted {
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.dir-list {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  border-radius: var(--card-item-radius, 10px);
  overflow: hidden;
}

.dir-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background-color: rgba(var(--v-theme-on-surface), 0.02);
}

.dir-row + .dir-row {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.dir-row:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.045);
}

.dir-row--disabled {
  opacity: 0.55;
}

.conflict-dialog-card {
  border-radius: 16px !important;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.conflict-header-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background-color: rgba(var(--v-theme-warning), 0.14);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.conflict-group {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  border-radius: 12px;
  padding: 12px;
  background-color: rgba(var(--v-theme-on-surface), 0.02);
}

.conflict-group__header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.07);
}

.conflict-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.06);
  background-color: rgba(var(--v-theme-on-surface), 0.015);
  cursor: pointer;
}

.conflict-option:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.05);
  border-color: rgba(var(--v-theme-on-surface), 0.14);
}

.conflict-option--selected {
  border-color: rgba(var(--v-theme-primary), 0.55) !important;
  background-color: rgba(var(--v-theme-primary), 0.1) !important;
}

.conflict-meta-pill {
  font-size: 11px;
  line-height: 18px;
  padding: 0 7px;
  border-radius: 6px;
  background-color: rgba(var(--v-theme-on-surface), 0.09);
  color: rgba(var(--v-theme-on-surface), 0.8);
  font-weight: 500;
}

.conflict-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
}
</style>
