<template>
  <v-menu :close-on-content-click="false" location="top">
    <template #activator="{ props: activatorProps }">
      <div
        v-shared-tooltip="() => text"
        class="color-button min-w-5 max-w-5 dark:border-light-50 rounded-full border-2 p-5 transition-all"
        v-bind="activatorProps"
        :style="shadowColor"
      />
    </template>
    <v-card class="overflow-hidden">
      <v-color-picker
        :model-value="modelValue"
        dot-size="25"
        show-swatches
        swatches-max-height="200"
        class="!bg-transparent shadow-none"
        @update:model-value="emit('update:modelValue', $event)"
      />

      <div class="flex justify-end px-3 pt-3 pb-1">
        <v-btn
          size="x-small"
          variant="text"
          color="secondary"
          prepend-icon="replay"
          :disabled="colorIsDefault"
          @click="emit('update:modelValue', props.defaultColor)"
        >
          {{ t('shared.reset') }}
        </v-btn>
      </div>

      <template v-if="props.hasBlur">
        <div class="flex items-center mx-4 mt-2">
          <v-list-subheader class="!bg-transparent select-none">
            {{ t('setting.backdropBlur') }}
          </v-list-subheader>

          <v-spacer />

          <input
            :value="blur"
            class="blur-value"
            type="number"
            min="0"
            max="30"
            step="any"
            required
            :aria-label="t('setting.backdropBlur')"
            @change="updateBlur"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          />
        </div>

        <div class="flex items-center mx-2 gap-2">
          <v-slider
            class="flex-grow-1"
            :model-value="blur"
            :min="0"
            :max="30"
            step="0.001"
            density="compact"
            hide-details
            @update:model-value="emit('update:blur', $event)"
          />

          <v-btn
            size="x-small"
            variant="text"
            color="secondary"
            icon="replay"
            :disabled="blur === defaultBlur"
            :aria-label="t('shared.reset')"
            @click="emit('update:blur', props.defaultBlur)"
          />
        </div>
      </template>
    </v-card>
  </v-menu>
</template>

<script lang="ts" setup>
import { kTheme } from '@/composables/theme'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { isParsableColor, parseColor, RGBtoHex } from 'vuetify/lib/util/colorUtils.js'

const props = defineProps<
  {
    modelValue: string
    text: string
    defaultColor: string
  } & (
    | { hasBlur: true; blur: number; defaultBlur: number }
    | { hasBlur?: false; blur?: never; defaultBlur?: never }
  )
>()

const { t } = useI18n()
const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'update:blur', value: number): void
}>()

const { isDark } = injection(kTheme)

const colorIsDefault = computed(() => {
  const current = props.modelValue.trim()
  const expected = props.defaultColor.trim()
  if (current.toLowerCase() === expected.toLowerCase()) return true
  if (!isParsableColor(current) || !isParsableColor(expected)) return false
  const normalize = (color: string) => {
    const parsed = parseColor(color)
    return RGBtoHex({ ...parsed, a: parsed.a ?? 1 })
  }
  return normalize(current) === normalize(expected)
})

function updateBlur(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) throw new TypeError('Expected blur input')
  if (!input.reportValidity()) return
  emit('update:blur', input.valueAsNumber)
}

const shadowColor = computed(() => ({
  '--shadow-color': isDark.value ? '255 255 255' : '0 0 0',
  'background-color': props.modelValue,
}))
</script>

<style scoped>
.blur-value {
  width: 7rem;
  padding: 2px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: rgb(var(--v-theme-on-surface) / 12%);
  color: inherit;
  text-align: center;
}
.blur-value:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
}
.color-button {
  box-shadow:
    0 3px 5px -1px rgb(var(--shadow-color) / 20%),
    0 5px 8px 0 rgb(var(--shadow-color) / 14%),
    0 1px 14px 0 rgb(var(--shadow-color) / 12%);
}
.color-button:hover {
  box-shadow:
    0 3px 5px -1px rgb(var(--shadow-color) / 20%),
    0 5px 8px 0 rgb(var(--shadow-color) / 14%),
    0 1px 14px 0 rgb(var(--shadow-color) / 12%);
}
.color-button:active {
  box-shadow:
    0 8px 9px -5px rgb(var(--shadow-color) / 20%),
    0 15px 22px 2px rgb(var(--shadow-color) / 14%),
    0 6px 28px 5px rgb(var(--shadow-color) / 12%);
}
</style>
