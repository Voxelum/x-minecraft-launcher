<template>
  <div class="overflow-auto max-h-[70vh] p-4">
    <v-form
      lazy-validation
      style="height: 100%"
      :value="valid"
      class="z-1 relative"
      @input="onUpdate"
    >
      <div class="grid grid-cols-4 gap-4 mb-4">
        <v-text-field
          v-model="content.name"
          data-testid="add-instance-server-name"
          variant="outlined"
          autofocus
          class="col-span-2"
          :loading="loading"
          :disabled="loading"
          persistent-hint
          persistent-placeholder
          :hint="t('instance.nameHint')"
          :placeholder="placeHolderName"
          :label="t('shared.name')"
          :rules="nameRules"
          required
        />
        <v-text-field
          v-model="content.author"
          :loading="loading"
          :disabled="loading"
          variant="outlined"
          class="col-span-2"
          persistent-hint
          :hint="t('instance.authorHint')"
          :label="t('shared.author')"
        />
        <v-text-field
          v-model="content.description"
          :loading="loading"
          :disabled="loading"
          class="col-span-4"
          variant="outlined"
          persistent-hint
          :hint="t('instance.descriptionHint')"
          :label="t('shared.description')"
        />
      </div>
    </v-form>
    <StepperAdvanceContent
      :valid="valid"
      server-only
      class="z-1 relative"
      @update:valid="onUpdate"
    />
  </div>
</template>

<script lang="ts" setup>
import StepperAdvanceContent from './StepperAdvanceContent.vue'
import { kInstances } from '@/composables/instances'
import { injection } from '@/util/inject'
import { required } from '@/util/props'
import { kInstanceCreation } from '../composables/instanceCreation'
import { getEffectiveInstanceName, validateInstanceName } from '@/util/instanceName'

defineProps({
  valid: required(Boolean),
})
const emit = defineEmits(['update:valid'])
const { t } = useI18n()
const { data: content, loading, placeHolderName } = injection(kInstanceCreation)
const { instances } = injection(kInstances)

// Mirrors StepConfig's name rules so server instances follow the same
// naming constraints as client ones.
const nameValidationErrors: Record<string, string> = {
  invalidChars: 'instance.nameInvalidChars',
  reservedName: 'instance.nameReservedName',
  pathTraversal: 'instance.namePathTraversal',
  whitespaceOnly: 'instance.nameWhitespaceOnly',
  trailingDotOrSpace: 'instance.nameTrailingDotOrSpace',
}
const nameRules = computed(() => [
  (v: any) => {
    const effectiveName = getEffectiveInstanceName(v, placeHolderName.value)
    if (!effectiveName) return t('instance.nameWhitespaceOnly')
    return !instances.value.some((i) => i.name === effectiveName) || t('instance.duplicatedName')
  },
  (v: any) => {
    if (!v) return true // empty is allowed, will use placeholder
    const result = validateInstanceName(v)
    if (result === true) return true
    return t(nameValidationErrors[result] ?? 'instance.nameInvalidChars')
  },
  (v: any) => !/\p{Script=Cyrillic}/u.test(v) || t('instance.nameNoCyrillic'),
])

const onUpdate = ($event: any) => {
  emit('update:valid', $event)
}
</script>
