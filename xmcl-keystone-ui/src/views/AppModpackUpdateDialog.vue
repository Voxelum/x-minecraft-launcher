<template>
  <v-dialog
    v-model="isShown"
    max-width="560"
    transition="dialog-transition"
    :persistent="installing"
  >
    <v-card class="flex flex-col">
      <v-card-title class="shrink-0 flex items-center gap-3 px-2 pt-1 pb-2 whitespace-normal">
        <div
          class="surface-rounded-item w-10 h-10 shrink-0 flex items-center justify-center bg-primary/15 text-primary"
        >
          <v-icon size="24">system_update_alt</v-icon>
        </div>

        <span class="text-base font-bold">{{ t('modpackUpdateOrCreate.title') }}</span>
      </v-card-title>

      <v-divider class="mx-4 mt-n2" />

      <v-card-text class="min-h-0 overflow-y-auto px-2 pb-3 pt-0">
        <p class="mt-0 text-sm opacity-80 leading-relaxed break-words">
          {{ t('modpackUpdateOrCreate.description', { name: instanceName }) }}
        </p>
      </v-card-text>

      <v-divider class="mx-4" />

      <v-card-actions class="shrink-0 flex-wrap justify-end gap-2 px-2 pt-3 pb-1">
        <v-btn
          variant="text"
          rounded="pill"
          class="!px-4"
          :disabled="installing"
          @click="isShown = false"
        >
          {{ t('shared.cancel') }}
        </v-btn>

        <v-spacer />

        <v-btn
          variant="tonal"
          rounded="pill"
          class="!px-4"
          :disabled="installing"
          @click="onCreateNew"
        >
          <v-icon start>add</v-icon>
          {{ t('modpackUpdateOrCreate.createNew') }}
        </v-btn>

        <v-btn
          color="primary"
          variant="elevated"
          rounded="pill"
          class="!px-5"
          :loading="installing"
          @click="onUpdate"
        >
          <v-icon start>update</v-icon>
          {{ t('modpackUpdateOrCreate.update') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { toRaw } from 'vue'
import { useDialog } from '@/composables/dialog'
import {
  ModpackUpdateDialogKey,
  ModpackUpdateDialogPayload,
  useModpackFinishInstall,
} from '@/composables/modpackInstaller'
import { trackFunnelStep } from '@/funnelTelemetry'

const { t } = useI18n()
const finishModpackInstall = useModpackFinishInstall()

const payload = ref(undefined as ModpackUpdateDialogPayload | undefined)
const installing = ref(false)
let decisionRecorded = false

const { isShown } = useDialog(
  ModpackUpdateDialogKey,
  (param) => {
    payload.value = param
    installing.value = false
    decisionRecorded = false
  },
  () => {
    if (payload.value && !decisionRecorded) {
      const ctx = payload.value.funnelContext
      void trackFunnelStep({
        funnel: ctx?.funnel ?? 'market_modpack',
        step: 'existing_instance_prompt',
        outcome: 'cancelled',
        flowId: ctx?.flowId,
        source: ctx?.source ?? payload.value.upstream?.type ?? 'unknown',
        reason: 'user-cancel',
      })
    }
    payload.value = undefined
    installing.value = false
    decisionRecorded = false
  },
)

const instanceName = computed(() => payload.value?.instanceName ?? '')

async function run(choice: 'update' | 'create-new', instancePath?: string) {
  const p = payload.value
  if (!p) return
  decisionRecorded = true
  const ctx = p.funnelContext
  void trackFunnelStep({
    funnel: ctx?.funnel ?? 'market_modpack',
    step: 'existing_instance_prompt',
    outcome: 'succeeded',
    flowId: ctx?.flowId,
    source: ctx?.source ?? p.upstream?.type ?? 'unknown',
    extra: { choice },
  })
  installing.value = true
  try {
    const rawUpstream = p.upstream ? JSON.parse(JSON.stringify(toRaw(p.upstream))) : undefined
    await finishModpackInstall(p.modpackFile, p.icon, rawUpstream, instancePath, undefined, ctx)
  } catch {
    // The installer reports the failure and selects any retained pending instance.
  } finally {
    installing.value = false
    isShown.value = false
  }
}

const onUpdate = () => run('update', payload.value?.instancePath)
const onCreateNew = () => run('create-new', undefined)
</script>
