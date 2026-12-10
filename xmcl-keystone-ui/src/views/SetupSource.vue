<template>
  <div
    data-testid="setup-source"
    class="setup-step-content relative flex h-full flex-col px-6 py-5"
  >
    <div class="select-none text-xl font-bold tracking-tight">
      {{ t('setup.source.storyTitle') }}
    </div>
    <div class="select-none pt-1 text-sm opacity-75">
      {{ t('setup.source.description') }}
    </div>

    <button
      type="button"
      data-testid="setup-source-new_player"
      class="hero-source-card mt-4 flex items-center justify-between gap-4 rounded-2xl border px-4 py-3.5 text-left transition-all"
      :class="{ 'hero-source-card--active': modelValue === 'new_player' }"
      @click="selectSource('new_player')"
    >
      <div class="flex items-center gap-3.5">
        <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hero-icon-wrap">
          <v-icon :color="modelValue === 'new_player' ? 'primary' : undefined" size="24">
            auto_awesome
          </v-icon>
        </div>
        <div>
          <div class="text-sm font-semibold">
            {{ t('setup.source.items.new_player.title') }}
          </div>
          <div class="text-xs opacity-75">
            {{ t('setup.source.items.new_player.desc') }}
          </div>
        </div>
      </div>
      <v-icon
        v-if="modelValue === 'new_player'"
        color="primary"
        size="22"
      >
        check_circle
      </v-icon>
    </button>

    <div class="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <button
        v-for="(item, idx) in existingLaunchers"
        :key="item.id"
        type="button"
        :data-testid="`setup-source-${item.id}`"
        class="setup-option-card flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition-all"
        :class="{ 'setup-option-card--active': modelValue === item.id }"
        :style="{ '--card-accent': item.accent, animationDelay: `${idx * 35}ms` }"
        @click="selectSource(item.id)"
      >
        <div class="flex w-full items-center justify-between">
          <div class="launcher-dot flex h-9 w-9 items-center justify-center rounded-xl">
            <SetupMinecraftIcon
              :name="item.mcIcon"
              :fallback-icon="item.icon"
              :size="22"
            />
          </div>
          <v-icon
            v-if="modelValue === item.id"
            size="18"
            :style="{ color: item.accent }"
          >
            check_circle
          </v-icon>
        </div>
        <div class="mt-1 text-sm font-semibold">
          {{ t(`setup.source.items.${item.id}.title`) }}
        </div>
        <div class="text-xs opacity-70 line-clamp-2">
          {{ t(`setup.source.items.${item.id}.desc`) }}
        </div>
      </button>
    </div>

    <transition name="banner-slide" mode="out-in">
      <div
        v-if="modelValue === 'new_player'"
        key="new-player-hint"
        class="mt-auto pt-3"
      >
        <div class="flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-sm setup-hint-banner">
          <v-icon color="primary" size="20">
            celebration
          </v-icon>
          <span class="opacity-85">{{ t('setup.source.freshStartHint') }}</span>
        </div>
      </div>
      <div
        v-else
        key="migrate-hint"
        class="mt-auto pt-3"
      >
        <div class="flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 setup-hint-banner">
          <div class="flex items-center gap-2.5 text-sm">
            <v-icon color="primary" size="20">
              drive_file_move
            </v-icon>
            <span>{{ t('setup.source.migrateHint') }}</span>
          </div>
          <v-btn
            data-testid="setup-source-migrate-btn"
            variant="tonal"
            color="primary"
            size="small"
            rounded="xl"
            @click="openMigrateWizard"
          >
            {{ t('setup.source.openMigrate') }}
          </v-btn>
        </div>
      </div>
    </transition>
  </div>
</template>

<script lang="ts" setup>
import SetupMinecraftIcon from '@/components/SetupMinecraftIcon.vue'
import type { UserSourceLauncher } from '@/composables/setupPresets'
import { useDialog } from '@/composables/dialog'

defineProps<{
  modelValue: UserSourceLauncher
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: UserSourceLauncher): void
  (event: 'migrate'): void
}>()

const { t } = useI18n()
const { show: showMigrate } = useDialog('migrate-wizard')

const existingLaunchers: Array<{ id: UserSourceLauncher; icon: string; mcIcon: string; accent: string }> = [
  { id: 'vanilla', icon: 'videogame_asset', mcIcon: 'vanilla', accent: '#22c55e' },
  { id: 'prism_mmc', icon: 'layers', mcIcon: 'prism', accent: '#38bdf8' },
  { id: 'curseforge', icon: 'local_fire_department', mcIcon: 'curseforge', accent: '#f97316' },
  { id: 'modrinth', icon: 'eco', mcIcon: 'modrinth', accent: '#1bd96a' },
  { id: 'pcl2', icon: 'rocket_launch', mcIcon: 'pcl2', accent: '#60a5fa' },
  { id: 'hmcl', icon: 'handyman', mcIcon: 'hmcl', accent: '#a78bfa' },
  { id: 'other', icon: 'more_horiz', mcIcon: 'other', accent: '#94a3b8' },
]

function selectSource(id: UserSourceLauncher) {
  emit('update:modelValue', id)
}

function openMigrateWizard() {
  emit('migrate')
  showMigrate()
}
</script>

<style scoped>
.hero-source-card {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
  background: linear-gradient(120deg, rgba(var(--v-theme-primary), 0.08), rgba(var(--v-theme-on-surface), 0.03));
  cursor: pointer;
}

.hero-source-card:hover {
  transform: translateY(-1px);
  border-color: rgba(var(--v-theme-primary), 0.45);
}

.hero-source-card--active {
  border-color: rgb(var(--v-theme-primary));
  background: linear-gradient(120deg, rgba(var(--v-theme-primary), 0.18), rgba(var(--v-theme-primary), 0.05));
}

.hero-icon-wrap {
  background: rgba(var(--v-theme-primary), 0.14);
}

.setup-option-card {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: rgba(var(--v-theme-on-surface), 0.03);
  cursor: pointer;
  animation: cardReveal 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.setup-option-card:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
  transform: translateY(-2px);
}

.setup-option-card--active {
  border-color: var(--card-accent, rgb(var(--v-theme-primary)));
  background: color-mix(in srgb, var(--card-accent, rgb(var(--v-theme-primary))) 12%, transparent);
}

.launcher-dot {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.setup-hint-banner {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: rgba(var(--v-theme-on-surface), 0.035);
}

.banner-slide-enter-active,
.banner-slide-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}

.banner-slide-enter-from,
.banner-slide-leave-to {
  opacity: 0;
  transform: translateY(6px);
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
