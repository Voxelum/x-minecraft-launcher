<template>
  <div
    data-testid="setup-account"
    class="setup-step-content relative flex h-full flex-col px-6 py-5"
  >
    <div class="select-none text-xl font-bold tracking-tight">
      {{ t('setup.account.storyTitle') }}
    </div>
    <div class="select-none pt-1 text-sm opacity-75">
      {{ t('setup.account.description') }}
    </div>

    <div class="mt-4 rounded-2xl border p-3 account-switcher-card">
      <UserAccountSwitcher
        :show-refresh="false"
        density="comfortable"
      />
    </div>

    <div class="mt-4 flex flex-wrap gap-2">
      <v-btn
        data-testid="setup-account-add"
        color="primary"
        variant="flat"
        rounded="xl"
        :disabled="loading"
        @click="openAddAccountDialog"
      >
        <v-icon start>person_add</v-icon>
        {{ t('userAccount.add') }}
      </v-btn>
      <v-btn
        data-testid="setup-account-skip"
        variant="tonal"
        rounded="xl"
        :loading="loading"
        @click="emit('skip')"
      >
        {{ t('setup.account.skip') }}
      </v-btn>
    </div>

    <!-- Collapsible Smart Data Directory Bar -->
    <div class="mt-auto pt-4">
      <div
        class="data-root-bar rounded-2xl border transition-all"
        :class="{ 'data-root-bar--error': hasPathError }"
      >
        <div class="flex items-center justify-between gap-3 px-4 py-2.5">
          <div class="flex min-w-0 items-center gap-2.5">
            <v-icon size="18" :color="hasPathError ? 'error' : 'primary'">
              {{ hasPathError ? 'error_outline' : 'folder' }}
            </v-icon>
            <div class="min-w-0">
              <div class="truncate text-xs font-medium">
                {{ t('setup.dataRoot.compactLabel', { path: dataPath }) }}
              </div>
              <div v-if="hasPathError" class="text-[11px] text-red-400">
                {{ t('setup.error.badDataRoot') }}
              </div>
            </div>
          </div>
          <v-btn
            data-testid="setup-data-root-toggle"
            variant="text"
            size="small"
            rounded="xl"
            @click="showDataRoot = !showDataRoot"
          >
            {{ showDataRoot ? t('shared.collapse') : t('setup.dataRoot.change') }}
            <v-icon end size="16">
              {{ showDataRoot ? 'expand_less' : 'expand_more' }}
            </v-icon>
          </v-btn>
        </div>

        <v-expand-transition>
          <div v-if="showDataRoot" class="border-t px-2 pb-2 pt-1 data-root-expand">
            <SetDataRoot
              :model-value="dataPath"
              :error="pathError"
              :default-path="defaultPath"
              :drives="drives"
              @update:model-value="emit('update:dataPath', $event)"
            />
          </div>
        </v-expand-transition>
      </div>
    </div>
  </div>
</template>
<script lang="ts" setup>
import UserAccountSwitcher from '@/components/UserAccountSwitcher.vue'
import { useUserMenuControl } from '@/composables/userMenu'
import type { Drive, InvalidDirectoryErrorCode } from '@xmcl/runtime-api'
import SetDataRoot from './SetupDataRoot.vue'

const props = defineProps<{
  loading?: boolean
  dataPath: string
  defaultPath: string
  pathError?: InvalidDirectoryErrorCode
  drives: Drive[]
}>()

const { show: showUserProfileDialog } = useUserMenuControl()
const emit = defineEmits<{
  (event: 'skip'): void
  (event: 'update:dataPath', value: string): void
}>()
const { t } = useI18n()

const hasPathError = computed(() => !!props.pathError && props.pathError !== 'exists')
const showDataRoot = ref(false)

watch(hasPathError, (val) => {
  if (val) {
    showDataRoot.value = true
  }
}, { immediate: true })

function openAddAccountDialog() {
  showUserProfileDialog('login')
}
</script>

<style scoped>
.account-switcher-card {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
  background: rgba(var(--v-theme-on-surface), 0.03);
}

.data-root-bar {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: rgba(var(--v-theme-on-surface), 0.03);
}

.data-root-bar--error {
  border-color: rgba(239, 68, 68, 0.55);
}

.data-root-expand {
  max-height: 220px;
  overflow-y: auto;
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}
</style>
