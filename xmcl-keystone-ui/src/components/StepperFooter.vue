<template>
  <div class="flex gap-4">
    <v-btn
      v-if="cancel"
      data-testid="add-instance-cancel"
      :disabled="creating"
      variant="text"
      rounded="pill"
      @click="emit('quit')"
    >
      {{ t('shared.cancel') }}
    </v-btn>

    <v-spacer />

    <slot />

    <v-btn
      v-if="next"
      data-testid="add-instance-next"
      color="primary"
      variant="flat"
      rounded="pill"
      :loading="creating"
      :disabled="disabled"
      @click="emit('next')"
    >
      {{ t('shared.next') }}
    </v-btn>

    <v-btn
      v-if="create"
      data-testid="add-instance-create"
      color="primary"
      variant="flat"
      rounded="pill"
      :loading="creating"
      :disabled="disabled || createDisabled"
      @click="emit('create')"
    >
      {{ t('create') }}
    </v-btn>

    <v-btn
      v-if="import"
      data-testid="add-instance-import"
      color="primary"
      variant="tonal"
      rounded="pill"
      :loading="creating"
      :disabled="disabled || importDisabled"
      @click="emit('create')"
    >
      {{ t('import') }}
    </v-btn>
  </div>
</template>

<script lang="ts" setup>
withDefaults(
  defineProps<{
    disabled: boolean
    createDisabled?: boolean
    importDisabled?: boolean
    creating: boolean
    cancel?: boolean
    create?: boolean
    import?: boolean
    next?: boolean
  }>(),
  {
    cancel: true,
  },
)

const emit = defineEmits(['quit', 'next', 'create', 'back'])

const { t } = useI18n()
</script>
