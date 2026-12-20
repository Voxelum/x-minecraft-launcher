<template>
  <v-dialog
    v-model="isShown"
    max-width="620"
    transition="dialog-transition"
  >
    <v-card class="flex flex-col">
      <v-card-title class="shrink-0 flex items-center gap-3 px-2 pt-1 pb-2 whitespace-normal">
        <div
          class="surface-rounded-item w-10 h-10 shrink-0 flex items-center justify-center bg-warning/15 text-warning"
        >
          <v-icon size="24">warning_amber</v-icon>
        </div>

        <span class="text-base font-bold">{{ t('modpackMissingFiles.title') }}</span>
      </v-card-title>

      <v-divider class="mx-4 mt-n2" />

      <v-card-text class="min-h-0 overflow-y-auto px-2 pb-3 pt-3">
        <p class="mt-0 text-sm opacity-80 leading-relaxed break-words">
          {{ t('modpackMissingFiles.description') }}
        </p>

        <ul class="m-0 p-0 list-none flex flex-col gap-2">
          <li
            v-for="file in files"
            :key="file.fileId"
            class="surface-rounded-item flex items-center gap-3 px-3 py-2"
          >
            <div class="min-w-0 flex-1">
              <div class="text-sm font-semibold break-all">
                {{ file.projectName || file.fileName }}
              </div>
              <div class="text-xs opacity-70 break-all">
                {{ file.fileName }}
              </div>
              <div class="text-xs opacity-70 break-all">
                {{ t('modpackMissingFiles.targetPath') }}: <code>{{ file.path }}</code>
              </div>
            </div>

            <v-btn
              v-if="file.projectUrl"
              variant="tonal"
              rounded="pill"
              size="small"
              class="shrink-0 !px-3"
              @click="openPage(file.projectUrl)"
            >
              <v-icon start>open_in_new</v-icon>
              {{ t('modpackMissingFiles.openPage') }}
            </v-btn>
          </li>
        </ul>
      </v-card-text>

      <v-divider class="mx-4" />

      <v-card-actions class="shrink-0 justify-end px-2 pt-3 pb-1">
        <v-btn
          color="primary"
          variant="elevated"
          rounded="pill"
          class="!px-5"
          @click="isShown = false"
        >
          {{ t('shared.close') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { useDialog } from '@/composables/dialog'
import {
  ModpackMissingFilesDialogKey,
  ModpackMissingFilesDialogPayload,
} from '@/composables/modpackInstaller'

const { t } = useI18n()

const files = ref([] as ModpackMissingFilesDialogPayload['files'])

const { isShown } = useDialog(
  ModpackMissingFilesDialogKey,
  (param) => {
    files.value = param.files
  },
  () => {
    files.value = []
  },
)

function openPage(url: string) {
  window.open(url, 'browser')
}
</script>
