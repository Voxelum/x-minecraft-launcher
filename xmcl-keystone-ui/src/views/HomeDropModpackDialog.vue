<template>
  <SimpleDialog
    :title="t('modpackImportConfirm.title')"
    :width="500"
    :persistent="true"
    v-model="isShown"
    @confirm="onConfirm"
    @cancel="onCancel"
    :confirm="t('shared.yes')"
    :confirm-icon="'check'"
    color="primary"
  >
    {{ t('modpackImportConfirm.description') }}
    <div class="select-text mt-4 p-2 px-4 dark:bg-[rgba(0,0,0,0.4)] light:bg-[rgba(255,255,255,0.1)] rounded">
      {{ target }}
    </div>
  </SimpleDialog>
</template>
<script setup lang="ts">
import SimpleDialog from '@/components/SimpleDialog.vue';
import { useDialog } from '@/composables/dialog';
import { AddInstanceDialogKey } from '@/composables/instanceTemplates';
import { createFunnelContext, trackFunnelStep, type FunnelContext } from '@/funnelTelemetry';

const { t } = useI18n()
const target = ref('')
const dropContext = ref<FunnelContext | undefined>(undefined)
let confirmed = false
const { show } = useDialog(AddInstanceDialogKey)
const { isShown } = useDialog('HomeDropModpackDialog', (v) => {
  target.value = v
  confirmed = false
  const ctx = createFunnelContext('local_modpack', 'drop')
  dropContext.value = ctx
  const ext = v.toLowerCase().endsWith('.mrpack') ? 'mrpack' : v.toLowerCase().endsWith('.zip') ? 'zip' : 'other'
  void trackFunnelStep({
    funnel: ctx.funnel,
    step: 'drop_confirm',
    outcome: 'started',
    flowId: ctx.flowId,
    source: ctx.source,
    extra: { extension: ext },
  })
}, () => {
  if (!confirmed && dropContext.value) {
    void trackFunnelStep({
      funnel: dropContext.value.funnel,
      step: 'drop_confirm',
      outcome: 'cancelled',
      flowId: dropContext.value.flowId,
      source: dropContext.value.source,
      reason: 'user-cancel',
    })
  }
  target.value = ''
  dropContext.value = undefined
  confirmed = false
})

function onCancel() {
  isShown.value = false
}

function onConfirm() {
  const ctx = dropContext.value ?? createFunnelContext('local_modpack', 'drop')
  confirmed = true
  void trackFunnelStep({
    funnel: ctx.funnel,
    step: 'drop_confirm',
    outcome: 'succeeded',
    flowId: ctx.flowId,
    source: ctx.source,
  })
  show({
    format: 'modpack',
    path: target.value,
    funnelContext: ctx,
  })
}
</script>