<template>
  <v-dialog v-model="isShown" width="600" persistent transition="dialog-transition">
    <v-card class="overflow-hidden pt-1 w-max max-w-full">
      <v-toolbar class="flex-1 flex-grow-0 pl-5 pr-2" color="transparent" height="64" flat>
        <div class="d-flex align-center justify-center ml-1 ga-3 flex-grow-1">
          <v-avatar size="32" color="primary" variant="tonal">
            <v-icon>local_shipping</v-icon>
          </v-avatar>

          <v-toolbar-title class="text-base font-weight-bold tracking-tight">
            {{ t('dataMigration.setRootTitle') }}
          </v-toolbar-title>
        </div>

        <v-btn
          class="non-moveable position-absolute"
          style="right: 8px"
          icon
          variant="text"
          color="medium-emphasis"
          size="small"
          :disabled="migrating"
          :aria-label="t('shared.close')"
          @click="cancelApply"
        >
          <v-icon size="22">close</v-icon>
        </v-btn>
      </v-toolbar>

      <v-divider class="mx-4 mt-n1" />

      <v-card-text class="flex flex-col gap-4">
        <div v-if="!migrating" class="text-center">
          {{ t('dataMigration.setRootDescription') }}
        </div>

        <v-btn
          block
          height="56"
          variant="outlined"
          :disabled="migrating"
          :color="errorText ? 'error' : 'default'"
          class="root-picker text-none px-4"
          @click="pickupFile"
        >
          <span class="text-truncate text-center">
            {{ root || t('dataMigration.placeholder') }}
          </span>

          <v-icon class="root-picker-icon">folder</v-icon>
        </v-btn>

        <div v-if="errorText" class="text-error">
          {{ errorText }}
        </div>

        <div v-if="!migrating" class="d-flex align-center justify-center ga-3 text-warning">
          <v-icon size="20">warning</v-icon>
          {{ t('dataMigration.setRootCause') }}
        </div>

        <div v-if="migrating" class="flex flex-col gap-4">
          <div class="d-flex align-center justify-center ga-3 text-warning">
            <v-icon size="20">warning</v-icon>
            {{ t('dataMigration.waitReload') }}
          </div>

          <v-progress-linear color="warning" buffer-value="0" indeterminate />
        </div>
      </v-card-text>

      <v-divider class="mx-4" />

      <v-card-actions class="px-6 pb-4 pt-4 gap-2">
        <v-spacer />

        <v-btn
          :disabled="!!errorText || !root"
          color="primary"
          :loading="migrating"
          @click="apply()"
          size="large"
          variant="tonal"
          rounded="pill"
          class="p-5"
        >
          <v-icon start> local_shipping </v-icon>
          {{ t('dataMigration.apply') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useRefreshable, useService } from '@/composables'
import { useGetDataDirErrorText } from '@/composables/dataRootErrors'
import { useGameDirectory } from '@/composables/setting'
import { useEventBus } from '@vueuse/core'
import { BaseServiceKey, MigrationException, isException } from '@xmcl/runtime-api'
import { useDialog } from '../composables/dialog'

const { showOpenDialog } = windowController
const { setGameDirectory, root: oldRoot } = useGameDirectory()
const { validateDataDictionary } = useService(BaseServiceKey)
const { t } = useI18n()

const { isShown, hide } = useDialog('migration')
const errorText = ref('')
const error = shallowRef(undefined as undefined | Error)
const root = ref('')

const getErrorText = useGetDataDirErrorText()

async function pickupFile() {
  const { filePaths } = await showOpenDialog({
    title: t('SettingMigrationDialog.selectRootDirectory'),
    defaultPath: root.value,
    properties: ['openDirectory', 'createDirectory'],
  })
  if (filePaths && filePaths.length !== 0) {
    errorText.value = ''
    root.value = filePaths[0]
    validateDataDictionary(root.value).then((result) => {
      if (result) {
        errorText.value = getErrorText(result)
      }
    })
  }
}

function cancelApply() {
  if (migrating.value) return
  hide()
}

const migrationBus = useEventBus<{ oldRoot: string; newRoot: string }>('migration')

const { refresh: apply, refreshing: migrating } = useRefreshable(async () => {
  try {
    migrationBus.emit({ oldRoot: oldRoot.value, newRoot: root.value })
    await setGameDirectory(root.value)
  } catch (e) {
    if (isException(MigrationException, e)) {
      errorText.value = getErrorText(e.exception.code)
    } else {
      errorText.value = t('dataMigration.unknownError')
    }
    error.value = e as any
  }
})
</script>

<style scoped>
:deep(.v-field__input) {
  text-align: center;
}

.root-picker {
  position: relative;
  border: var(--surface-border);
}

.root-picker :deep(.v-btn__content) {
  width: 100%;
}

.root-picker-icon {
  position: absolute;
  right: 16px;
}
</style>
