<template>
  <v-dialog v-model="model" :width="720">
    <v-card class="flex max-h-[85vh] flex-col overflow-hidden">
      <!-- Sized to match the tasks dialog header (~63.75px): height 64 with
           38px (size="small") buttons leaves a 13px centering offset, and
           px-[0.6rem] (9px) + Vuetify's 4px edge-button margin also lands on
           13px — equal from every edge (rem units dodge the px->rem(16) quirk). -->
      <v-toolbar color="primary" flat height="64" class="px-[0.6rem]">
        <v-app-bar-nav-icon icon="terminal" size="small" :ripple="false" style="cursor: default" />
        <v-toolbar-title class="text-base font-bold">
          {{ t('instance.launchArguments') }}
        </v-toolbar-title>
        <v-spacer />
        <v-chip
          size="small"
          variant="flat"
          color="white"
          class="text-primary mr-2 font-mono font-medium"
        >
          {{ preview.length }}
        </v-chip>
        <v-btn
          v-shared-tooltip="() => (previewCopied ? 'Copied' : 'Copy')"
          :icon="previewCopied ? 'check' : 'content_copy'"
          size="small"
          variant="text"
          @click="copyPreview"
        />
        <v-btn icon="close" size="small" variant="text" rounded="pill" @click="model = false" />
      </v-toolbar>

      <div
        class="visible-scroll launch-args-scroll flex-1 overflow-auto p-3 font-mono text-xs"
        style="background-color: rgba(var(--v-theme-on-surface), 0.04)"
      >
        <div
          v-for="(arg, i) in preview"
          :key="i"
          class="group flex items-start gap-3 rounded px-2 py-1 transition-colors hover:bg-[rgba(var(--v-theme-primary),0.08)]"
        >
          <span class="select-none text-right opacity-50" style="min-width: 2.5rem">{{
            i + 1
          }}</span>
          <span class="break-all leading-relaxed" :style="{ color: argColor(arg) }">{{ arg }}</span>
        </div>
      </div>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { vSharedTooltip } from '@/directives/sharedTooltip'

const props = defineProps<{ preview: string[] }>()
const model = defineModel<boolean>({ required: true })

const { t } = useI18n()
const previewText = computed(() => props.preview.join('\n'))
const previewCopied = ref(false)
const copyPreview = () => {
  windowController.writeClipboard(previewText.value)
  previewCopied.value = true
  setTimeout(() => {
    previewCopied.value = false
  }, 2000)
}
function argColor(arg: string) {
  if (arg.startsWith('-D') || arg.startsWith('-X')) {
    return 'rgb(var(--v-theme-info))'
  }
  if (arg.startsWith('--')) {
    return 'rgb(var(--v-theme-warning))'
  }
  if (arg.startsWith('-')) {
    return 'rgb(var(--v-theme-success))'
  }
  return undefined
}
</script>

<style scoped>
/* The dialog card has a 32px corner radius, so the scrollbar track needs
   clearance from the bottom edge or the thumb clips into the rounded
   corner. A 16px lane with a 4px-transparent-bordered thumb (clipped to
   the padding box) centers an 8px thumb, giving the scrollbar visible
   padding on both sides. Pattern follows AppGameExitDialog/MarketBase. */
.launch-args-scroll::-webkit-scrollbar {
  width: 16px;
  height: 16px;
}

.launch-args-scroll::-webkit-scrollbar-thumb:vertical {
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-radius: 6px;
  background-clip: padding-box;
}

.launch-args-scroll::-webkit-scrollbar-track {
  margin-top: 8px;
  margin-bottom: 24px;
}
</style>
