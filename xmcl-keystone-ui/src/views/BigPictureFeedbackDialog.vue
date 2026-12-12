<template>
  <v-dialog
    :model-value="modelValue"
    max-width="650"
    content-class="elevation-0"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[85vh] flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex items-center justify-between pb-2">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
            <v-icon color="primary" size="24">bug_report</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-bold">{{ t('feedback.name') }}</h2>
            <div class="text-xs text-white/60">
              {{ t('feedback.description') }}
            </div>
          </div>
        </div>

        <button
          type="button"
          class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70"
          :aria-label="t('shared.close')"
          data-gamepad-focusable
          @click="$emit('update:modelValue', false)"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
          <v-icon v-else size="20">close</v-icon>
        </button>
      </div>

      <v-divider />

      <!-- Content -->
      <div class="flex-1 overflow-y-auto pt-3 custom-scrollbar flex flex-col gap-4">
        <!-- Community Channels (proper external browser links matching AppFeedbackDialog) -->
        <div class="flex flex-col gap-2">
          <!-- GitHub -->
          <a
            href="https://github.com/Voxelum/x-minecraft-launcher/issues/new"
            target="browser"
            class="bp-setting-row !p-4 cursor-pointer no-underline text-inherit"
            data-gamepad-focusable
          >
            <div class="flex items-center gap-3">
              <div
                class="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center text-white"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                  <path
                    fill-rule="evenodd"
                    clip-rule="evenodd"
                    d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                  />
                </svg>
              </div>
              <div class="flex flex-col">
                <div class="font-bold text-sm text-white">{{ t('feedback.github') }}</div>
                <div class="text-xs text-white/50">{{ t('feedback.githubDescription') }}</div>
              </div>
            </div>
            <v-icon size="20" class="text-white/40">open_in_new</v-icon>
          </a>

          <!-- Discord -->
          <a
            href="https://discord.gg/W5XVwYY7GQ"
            target="browser"
            class="bp-setting-row !p-4 cursor-pointer no-underline text-inherit"
            data-gamepad-focusable
          >
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-lg bg-[#5865F2]/20 flex items-center justify-center">
                <v-icon size="24">xmcl:discord</v-icon>
              </div>
              <div class="flex flex-col">
                <div class="font-bold text-sm text-white">{{ t('feedback.discord') }}</div>
                <div class="text-xs text-white/50">{{ t('feedback.discordDescription') }}</div>
              </div>
            </div>
            <v-icon size="20" class="text-white/40">open_in_new</v-icon>
          </a>

          <!-- Reddit -->
          <a
            href="https://www.reddit.com/r/XMCL/"
            target="browser"
            class="bp-setting-row !p-4 cursor-pointer no-underline text-inherit"
            data-gamepad-focusable
          >
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-lg bg-[#FF4500]/20 flex items-center justify-center">
                <v-icon size="24" color="#FF4500">xmcl:reddit</v-icon>
              </div>
              <div class="flex flex-col">
                <div class="font-bold text-sm text-white">{{ t('feedback.reddit') }}</div>
                <div class="text-xs text-white/50">{{ t('feedback.redditDescription') }}</div>
              </div>
            </div>
            <v-icon size="20" class="text-white/40">open_in_new</v-icon>
          </a>

          <!-- Export Diagnostic Report (same workflow as FeedbackCard.vue) -->
          <button
            type="button"
            class="bp-setting-row !p-4 cursor-pointer w-full text-left"
            :disabled="generatingReport"
            data-gamepad-focusable
            @click="exportDiagnosticReport"
          >
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-lg bg-warning/20 flex items-center justify-center">
                <v-progress-circular
                  v-if="generatingReport"
                  indeterminate
                  size="20"
                  width="2"
                  color="warning"
                />
                <v-icon v-else size="24" color="warning">folder_zip</v-icon>
              </div>
              <div class="flex flex-col">
                <div class="font-bold text-sm text-white">{{ t('feedback.generateReport') }}</div>
                <div class="text-xs text-white/50">{{ t('feedback.hint') }}</div>
              </div>
            </div>
            <v-icon size="20" class="text-white/40">download</v-icon>
          </button>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useService } from '@/composables/service'
import { useNotifier } from '@/composables/notifier'
import { BaseServiceKey } from '@xmcl/runtime-api'
import { useGamepad } from '@/composables/gamepad'

withDefaults(
  defineProps<{
    modelValue?: boolean
  }>(),
  {
    modelValue: false,
  },
)

defineEmits<{
  (e: 'update:modelValue', val: boolean): void
}>()

const { t } = useI18n()
const { notify } = useNotifier()
const { reportItNow } = useService(BaseServiceKey)

const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonBLabel = gamepad.buttonB

const generatingReport = ref(false)
async function exportDiagnosticReport() {
  if (generatingReport.value) return
  generatingReport.value = true
  try {
    const { filePath } = await windowController.showSaveDialog({
      title: t('feedback.generateSaveAs'),
      defaultPath: 'report.zip',
    })
    if (filePath) {
      await reportItNow({ destination: filePath })
      notify({
        level: 'success',
        title: t('feedback.generateReport'),
        body: filePath,
      })
    }
  } catch (err: any) {
    notify({
      level: 'error',
      title: t('feedback.generateReport'),
      body: err?.message || String(err),
    })
  } finally {
    generatingReport.value = false
  }
}
</script>
