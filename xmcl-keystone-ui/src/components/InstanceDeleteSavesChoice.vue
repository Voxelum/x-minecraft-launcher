<template>
  <div class="pt-1" data-testid="instance-delete-saves-choice">
    <div class="text-sm font-semibold mb-1">
      {{ t('instance.deleteSavesTitle', { count }) }}
    </div>
    <v-radio-group v-model="action" density="comfortable" hide-details>
      <v-radio value="moveToShared" class="mb-2">
        <template #label>
          <div class="flex flex-col">
            <div class="text-sm">{{ t('instance.deleteSavesShared') }}</div>
            <div class="text-xs text-medium-emphasis">{{ t('instance.deleteSavesSharedHint') }}</div>
          </div>
        </template>
      </v-radio>
      <v-radio value="delete">
        <template #label>
          <div class="flex flex-col">
            <div class="text-sm">{{ t('instance.deleteSavesDelete') }}</div>
            <div class="text-xs text-medium-emphasis">{{ t('instance.deleteSavesDeleteHint') }}</div>
          </div>
        </template>
      </v-radio>
    </v-radio-group>
  </div>
</template>

<script lang="ts" setup>
const { t } = useI18n()
const action = defineModel<'moveToShared' | 'delete'>({ default: 'moveToShared' })
defineProps<{ count: number }>()
</script>
