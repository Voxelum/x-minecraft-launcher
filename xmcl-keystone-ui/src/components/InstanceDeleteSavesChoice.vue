<template>
  <div class="pt-1" data-testid="instance-delete-saves-choice">
    <div class="text-sm font-semibold mb-1">
      {{ t('instance.deleteSavesTitle', { count }) }}
    </div>
    <v-radio-group v-model="action" density="comfortable" hide-details>
      <v-radio
        v-for="(opt, index) in options"
        :key="opt.value"
        :value="opt.value"
        :class="index < options.length - 1 ? 'mb-2' : undefined"
      >
        <template #label>
          <div class="flex flex-col">
            <div class="text-sm">{{ opt.label }}</div>
            <div class="text-xs text-medium-emphasis">{{ opt.hint }}</div>
          </div>
        </template>
      </v-radio>
    </v-radio-group>
  </div>
</template>

<script lang="ts" setup>
const { t } = useI18n()
const action = defineModel<'moveToShared' | 'delete'>({ default: 'moveToShared' })
const props = defineProps<{ count: number; permanent: boolean }>()

// Keep the pre-selected option on top: with the trash enabled the
// trash-aware option is the default, otherwise the shared-pool rescue is.
const options = computed(() => {
  const shared = {
    value: 'moveToShared' as const,
    label: t('instance.deleteSavesShared'),
    hint: t('instance.deleteSavesSharedHint'),
  }
  const withInstance = {
    value: 'delete' as const,
    label: props.permanent ? t('instance.deleteSavesDelete') : t('instance.deleteSavesMoveToTrash'),
    hint: props.permanent ? t('instance.deleteSavesDeleteHint') : t('instance.deleteSavesMoveToTrashHint'),
  }
  return props.permanent ? [shared, withInstance] : [withInstance, shared]
})
</script>
