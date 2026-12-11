<template>
  <div
    class="ai-create-card"
    :class="[compact ? 'ai-create-card--compact' : 'ai-create-card--full']"
  >
    <div class="ai-create-card__header">
      <div class="ai-create-card__icon">
        <v-icon :size="compact ? 18 : 22" color="primary">{{ icon }}</v-icon>
      </div>
      <div class="ai-create-card__copy">
        <div class="ai-create-card__title">{{ title }}</div>
        <div v-if="description" class="ai-create-card__desc">{{ description }}</div>
      </div>
    </div>

    <div v-if="suggestions && suggestions.length > 0" class="ai-create-card__chips">
      <v-chip
        v-for="(chip, idx) in suggestions"
        :key="idx"
        size="x-small"
        variant="tonal"
        color="primary"
        class="ai-create-card__chip"
        @click="trigger(chip.prompt)"
      >
        {{ chip.label }}
      </v-chip>
    </div>

    <v-btn
      color="primary"
      :variant="compact ? 'tonal' : 'elevated'"
      :size="compact ? 'small' : 'default'"
      :block="block"
      class="ai-create-card__cta"
      @click="trigger(prompt)"
    >
      <v-icon start size="16">auto_awesome</v-icon>
      {{ buttonText }}
    </v-btn>
  </div>
</template>

<script lang="ts" setup>
import { useAgentChatOpen } from '@/composables/agentChat'

export interface AiCreateSuggestion {
  label: string
  prompt: string
}

const props = withDefaults(defineProps<{
  icon?: string
  title: string
  description?: string
  buttonText: string
  prompt: string
  suggestions?: AiCreateSuggestion[]
  compact?: boolean
  block?: boolean
}>(), {
  icon: 'auto_awesome',
  compact: false,
  block: true,
})

const emit = defineEmits<{
  (e: 'before-open'): void
}>()

const { open: openAgentChat } = useAgentChatOpen()

function trigger(promptText: string) {
  emit('before-open')
  openAgentChat({ prompt: promptText, kind: 'common' })
}
</script>

<style scoped>
.ai-create-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-theme-primary), 0.24);
  background: linear-gradient(
    145deg,
    rgba(var(--v-theme-primary), 0.1),
    rgba(var(--v-theme-surface), 0.65)
  );
  text-align: left;
}

.ai-create-card--full {
  padding: 16px;
  max-width: 340px;
  width: 100%;
}

.ai-create-card--compact {
  padding: 12px;
  width: 100%;
}

.ai-create-card__header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.ai-create-card__icon {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(var(--v-theme-primary), 0.14);
}

.ai-create-card--compact .ai-create-card__icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
}

.ai-create-card__copy {
  min-width: 0;
  flex: 1;
}

.ai-create-card__title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  color: rgb(var(--v-theme-on-surface));
}

.ai-create-card__desc {
  margin-top: 3px;
  font-size: 11.5px;
  line-height: 1.45;
  opacity: 0.72;
  color: rgb(var(--v-theme-on-surface));
}

.ai-create-card__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ai-create-card__chip {
  cursor: pointer;
}

.ai-create-card__cta {
  text-transform: none;
  letter-spacing: normal;
  font-weight: 600;
}
</style>
