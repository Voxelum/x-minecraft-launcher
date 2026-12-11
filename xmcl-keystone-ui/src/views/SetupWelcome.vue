<template>
  <div
    data-testid="setup-welcome"
    class="setup-welcome relative flex h-full flex-col items-center justify-center px-8 py-6 text-center"
  >
    <div class="welcome-badge mb-5 flex h-20 w-20 items-center justify-center rounded-3xl border shadow-lg">
      <SetupMinecraftIcon name="xmcl" :size="48" />
    </div>

    <h1 class="welcome-title text-2xl font-bold tracking-tight sm:text-3xl">
      {{ t('setup.welcome.title') }}
    </h1>
    <p class="welcome-subtitle mt-2 max-w-lg text-sm opacity-75 sm:text-base">
      {{ t('setup.welcome.subtitle') }}
    </p>

    <div class="welcome-controls mt-8 flex flex-wrap items-center justify-center gap-4">
      <div class="control-pill flex items-center gap-2 rounded-2xl border px-3.5 py-2">
        <v-icon size="18" class="opacity-75">
          translate
        </v-icon>
        <v-select
          data-testid="setup-locale-select"
          :model-value="localeValue"
          variant="plain"
          density="compact"
          item-title="text"
          item-value="value"
          class="welcome-locale-select"
          hide-details
          :items="locales"
          @update:model-value="emit('update:localeValue', $event)"
        />
      </div>

      <div class="control-pill flex items-center gap-1 rounded-2xl border p-1">
        <button
          v-for="item in themeOptions"
          :key="item.value"
          type="button"
          :data-testid="`setup-theme-${item.value}`"
          class="theme-chip flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all"
          :class="{ 'theme-chip--active': themeValue === item.value }"
          @click="emit('update:themeValue', item.value)"
        >
          <v-icon size="16">
            {{ item.icon }}
          </v-icon>
          <span>{{ item.label }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import SetupMinecraftIcon from '@/components/SetupMinecraftIcon.vue'
import localMapping from '../../../assets/locales.json'

defineProps<{
  localeValue: string
  themeValue: string
}>()

const emit = defineEmits<{
  (event: 'update:localeValue', value: string): void
  (event: 'update:themeValue', value: string): void
}>()

const { t } = useI18n()

const locales = Object.entries(localMapping).map(([key, value]) => ({
  text: value,
  value: key,
}))

const themeOptions = computed(() => [
  { value: 'dark', icon: 'dark_mode', label: t('setting.theme.dark') },
  { value: 'light', icon: 'light_mode', label: t('setting.theme.light') },
  { value: 'system', icon: 'contrast', label: t('setting.theme.system') },
])
</script>

<style scoped>
.welcome-badge {
  border-color: rgba(var(--v-theme-primary), 0.35);
  background: radial-gradient(circle at 30% 30%, rgba(var(--v-theme-primary), 0.28), rgba(var(--v-theme-primary), 0.06));
  animation: badgeFloat 4s ease-in-out infinite;
}

.welcome-title {
  animation: fadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.welcome-subtitle {
  animation: fadeSlideUp 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.08s both;
}

.welcome-controls {
  animation: fadeSlideUp 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.16s both;
}

.control-pill {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
  background: rgba(var(--v-theme-on-surface), 0.04);
  backdrop-filter: blur(12px);
}

.welcome-locale-select {
  min-width: 140px;
}

.welcome-locale-select :deep(.v-field__input) {
  padding-top: 0;
  padding-bottom: 0;
  min-height: 28px;
  font-size: 0.85rem;
}

.theme-chip {
  cursor: pointer;
  opacity: 0.72;
}

.theme-chip:hover {
  opacity: 1;
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.theme-chip--active {
  opacity: 1;
  background: rgba(var(--v-theme-primary), 0.2);
  color: rgb(var(--v-theme-primary));
}

@keyframes badgeFloat {
  0%, 100% {
    transform: translateY(0px);
  }
  50% {
    transform: translateY(-6px);
  }
}

@keyframes fadeSlideUp {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
