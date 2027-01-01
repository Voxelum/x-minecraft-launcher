<template>
  <div class="v-heading w-full select-none">
    <h3 class="xtext-h5" :class="{ 'has-subtitle': subtitle }">
      <span v-if="icon" class="heading-icon">
        <UniversalIcon :icon="icon" :size="iconSize" color="primary" />
      </span>

      <span>{{ title }}</span>
    </h3>

    <v-list-subheader v-if="subtitle" class="subtitle-left">
      {{ subtitle }}
    </v-list-subheader>
  </div>
</template>

<script setup lang="ts">
import UniversalIcon from './UniversalIcon.vue'

withDefaults(
  defineProps<{
    title: string
    icon?: string
    iconSize?: string | number
    subtitle?: string
  }>(),
  {
    iconSize: 30,
  },
)
</script>

<style scoped>
.v-heading {
  display: inline-block;
  padding: 0 0.25rem 0 0.1rem;
  z-index: 3;
}

.xtext-h5 {
  font-size: 1.25rem !important;
  display: flex;
  align-items: center;
  gap: 8px;
  letter-spacing: normal !important;
  text-transform: none !important;
  margin-bottom: 1.75rem;
}

.xtext-h5.has-subtitle {
  margin-bottom: 0.5rem;
}

.xtext-h5 > span:last-child {
  display: inline-flex;
  align-items: center;
  line-height: 1.5rem;
}

.heading-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.subtitle-left {
  justify-content: flex-start;
  text-align: left;
  height: auto;
  min-height: 0;
  padding: 0 0 0 0.15rem;
  margin-bottom: 1rem;
  overflow: visible;
}

.subtitle-left :deep(.v-list-subheader__text) {
  text-align: left;
  width: 100%;
  white-space: pre-line;
  overflow: visible;
  text-overflow: clip;
}
</style>
