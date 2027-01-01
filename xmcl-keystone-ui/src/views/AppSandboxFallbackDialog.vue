<template>
  <v-dialog
    :model-value="!!active"
    aria-labelledby="sandbox-fallback-title"
    max-width="480"
    :persistent="true"
  >
    <v-card v-for="prompt in active ? [active] : []" :key="prompt.id">
      <div class="flex items-center gap-3 px-5 pt-5">
        <v-icon color="warning" size="24">shield</v-icon>
        <v-card-title id="sandbox-fallback-title" class="text-base font-bold p-0">
          {{ t('sandboxFallback.title') }}
        </v-card-title>
      </div>

      <v-divider class="mx-4 mt-3" />

      <v-card-text class="pt-4">
        <p class="text-sm text-medium-emphasis">
          {{ t('sandboxFallback.description') }}
        </p>
        <p class="mt-2 text-sm">
          {{ reasonText }}
          <strong class="block break-all">{{ prompt.instance }}</strong>
        </p>
        <p class="mt-3 text-sm font-medium">
          {{ t('sandboxFallback.question') }}
        </p>
      </v-card-text>

      <v-card-actions class="px-4 pb-4">
        <v-spacer />
        <v-btn
          variant="text"
          rounded="pill"
          data-testid="sandbox-fallback-cancel"
          @click="answer(prompt.id, false)"
        >
          {{ t('sandboxFallback.cancel') }}
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          rounded="pill"
          class="px-5 font-semibold"
          data-testid="sandbox-fallback-launch"
          @click="answer(prompt.id, true)"
        >
          {{ t('sandboxFallback.launch') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { sandboxFallbackQueue } from '@/composables/sandboxFallback'

const { t } = useI18n()
const { active, answer, clear } = sandboxFallbackQueue
onUnmounted(clear)
const reasonText = computed(() => {
  const reason = active.value?.reason
  if (reason === 'module-missing' || reason === 'host-unsupported') return t('sandboxFallback.reasonModuleMissing')
  if (reason === 'init-failed') return t('sandboxFallback.reasonInitFailed')
  return t('sandboxFallback.reasonUnsupportedLaunch')
})
</script>
