<template>
  <div
    data-testid="setup-intent"
    class="setup-step-content relative flex h-full flex-col px-6 py-5"
  >
    <div class="flex items-center justify-between gap-2">
      <div>
        <div class="select-none text-xl font-bold tracking-tight">
          {{ t('setup.intent.storyTitle') }}
        </div>
        <div class="select-none pt-1 text-sm opacity-75">
          {{ t('setup.intent.multiSelectDesc') }}
        </div>
      </div>
      <span
        v-if="modelValue.length > 0"
        class="rounded-full px-3 py-1 text-xs font-medium selected-count-chip"
      >
        {{ t('setup.intent.selectedCount', { count: modelValue.length }) }}
      </span>
    </div>

    <div class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      <button
        v-for="(item, idx) in options"
        :key="item.id"
        type="button"
        :data-testid="`setup-intent-${item.id}`"
        class="intent-card flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all"
        :class="{ 'intent-card--active': isSelected(item.id) }"
        :style="{ '--item-accent': item.accent, animationDelay: `${idx * 35}ms` }"
        @click="toggle(item.id)"
      >
        <div class="flex w-full items-center justify-between">
          <div class="intent-icon-box flex h-11 w-11 items-center justify-center rounded-xl transition-transform duration-200">
            <SetupMinecraftIcon
              :name="item.mcIcon"
              :fallback-icon="item.icon"
              :size="26"
            />
          </div>
          <v-icon
            size="20"
            :style="{ color: isSelected(item.id) ? item.accent : undefined }"
            :class="isSelected(item.id) ? 'opacity-100 scale-100' : 'opacity-25 scale-90'"
            class="transition-all duration-200"
          >
            {{ isSelected(item.id) ? 'check_circle' : 'radio_button_unchecked' }}
          </v-icon>
        </div>

        <div class="mt-1 text-sm font-semibold">
          {{ t(`setup.intent.items.${item.id}.title`) }}
        </div>
        <div class="text-xs opacity-70 line-clamp-2">
          {{ t(`setup.intent.items.${item.id}.desc`) }}
        </div>
      </button>
    </div>

    <div class="mt-auto pt-4 text-xs opacity-60">
      {{ t('setup.intent.profileOnlyHint') }}
    </div>
  </div>
</template>

<script lang="ts" setup>
import SetupMinecraftIcon from '@/components/SetupMinecraftIcon.vue'
import { PLAYSTYLE_OPTIONS, type UserIntent } from '@/composables/setupPresets'

const props = defineProps<{
  modelValue: UserIntent[]
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: UserIntent[]): void
}>()

const { t } = useI18n()
const options = PLAYSTYLE_OPTIONS

function isSelected(id: UserIntent) {
  return props.modelValue.includes(id)
}

function toggle(id: UserIntent) {
  if (isSelected(id)) {
    emit('update:modelValue', props.modelValue.filter(v => v !== id))
  } else {
    emit('update:modelValue', [...props.modelValue, id])
  }
}
</script>

<style scoped>
.selected-count-chip {
  background: rgba(var(--v-theme-primary), 0.16);
  color: rgb(var(--v-theme-primary));
}

.intent-card {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: rgba(var(--v-theme-on-surface), 0.03);
  cursor: pointer;
  animation: cardReveal 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.intent-card:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--item-accent) 45%, transparent);
}

.intent-card:hover .intent-icon-box {
  transform: scale(1.06);
}

.intent-card--active {
  border-color: var(--item-accent);
  background: color-mix(in srgb, var(--item-accent) 13%, transparent);
}

.intent-icon-box {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

@keyframes cardReveal {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
</style>
