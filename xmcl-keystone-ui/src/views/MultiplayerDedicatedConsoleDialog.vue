<template>
  <v-dialog
    :model-value="modelValue"
    max-width="760"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card v-if="service" data-testid="dedicated-console-dialog">
      <v-card-item>
        <div class="flex items-start justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2">
            <v-icon color="primary" size="20">terminal</v-icon>
            <span class="truncate text-lg font-semibold">
              {{ service.name }} · {{ t('dedicatedServer.consoleTitle') }}
            </span>
          </div>

          <v-btn
            icon="close"
            variant="text"
            size="small"
            rounded="pill"
            :aria-label="t('shared.close')"
            @click="emit('update:modelValue', false)"
          />
        </div>
      </v-card-item>

      <v-card-text class="pt-1">
        <BaseSettingServerTogetherConsole
          :service="service"
          :active="modelValue"
          test-id-prefix="dedicated-console"
        />
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import type { DedicatedRentalServiceRecord } from '@xmcl/runtime-api'
import BaseSettingServerTogetherConsole from './BaseSettingServerTogetherConsole.vue'

defineProps<{
  modelValue: boolean
  service?: DedicatedRentalServiceRecord
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const { t } = useI18n()
</script>
