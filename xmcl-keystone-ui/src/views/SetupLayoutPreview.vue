<template>
  <div
    data-testid="setup-layout-preview"
    class="setup-step-content relative flex h-full flex-col px-6 py-5"
    :style="{ '--preview-accent': activeLayout.accent }"
  >
    <div class="select-none text-xl font-bold tracking-tight">
      {{ t('setup.layout.storyTitle') }}
    </div>
    <div class="select-none pt-1 text-sm opacity-75">
      {{ t('setup.layout.description') }}
    </div>

    <div class="mt-4 grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
      <!-- Left: 3 Layout Options -->
      <div class="flex flex-col gap-2.5 lg:col-span-5">
        <button
          v-for="layout in layouts"
          :key="layout.id"
          type="button"
          :data-testid="`setup-layout-${layout.id}`"
          class="layout-card flex flex-col gap-1.5 rounded-2xl border p-3.5 text-left transition-all"
          :class="{ 'layout-card--active': modelValue === layout.id }"
          :style="{ '--item-accent': layout.accent }"
          @mouseenter="hoveredId = layout.id"
          @mouseleave="hoveredId = null"
          @click="emit('update:modelValue', layout.id)"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <v-icon size="20" :style="{ color: activeId === layout.id ? layout.accent : undefined }">
                {{ layout.icon }}
              </v-icon>
              <span class="text-sm font-semibold">
                {{ t(`setup.layout.items.${layout.id}.title`) }}
              </span>
            </div>
            <div class="flex items-center gap-1.5">
              <span
                v-if="recommendedId === layout.id"
                class="recommended-pill rounded-full px-2 py-0.5 text-[10px] font-semibold"
              >
                {{ t('setup.layout.recommended') }}
              </span>
              <v-icon
                v-if="modelValue === layout.id"
                size="18"
                :style="{ color: layout.accent }"
              >
                check_circle
              </v-icon>
            </div>
          </div>
          <div class="text-xs opacity-70">
            {{ t(`setup.layout.items.${layout.id}.desc`) }}
          </div>
        </button>

        <div class="mt-auto pt-1 text-xs opacity-60">
          {{ t('setup.intent.reconfigureHint') }}
        </div>
      </div>

      <!-- Right: Live Miniature XMCL Preview -->
      <div class="preview-stage flex flex-col justify-between rounded-2xl border p-4 lg:col-span-7">
        <div class="mb-2.5 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="preview-pulse-dot h-2 w-2 rounded-full" />
            <span class="text-xs font-semibold uppercase tracking-wider opacity-75">
              {{ t('setup.intent.livePreview') }}
            </span>
          </div>
          <span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium preview-mode-badge">
            {{ t(`setup.layout.items.${activeLayout.id}.badge`) }}
          </span>
        </div>

        <div class="mini-window relative flex flex-1 overflow-hidden rounded-xl border">
          <!-- Mini Sidebar -->
          <div class="mini-sidebar flex w-11 shrink-0 flex-col items-center justify-between border-r py-2.5">
            <div class="flex flex-col items-center gap-1.5">
              <div class="mini-nav-icon flex h-6 w-6 items-center justify-center rounded-lg">
                <v-icon size="13">person</v-icon>
              </div>
              <div class="mini-nav-icon flex h-6 w-6 items-center justify-center rounded-lg">
                <v-icon size="13">storefront</v-icon>
              </div>
              <div v-if="aiVisible" class="mini-nav-icon flex h-6 w-6 items-center justify-center rounded-lg">
                <AgentAvatar variant="mono" state="static" :size="13" />
              </div>
              <div class="my-0.5 h-px w-5 bg-white/10" />

              <!-- Middle section morphs: Pinned Tools (lightweight) vs Instances (multi/modrinth) -->
              <transition name="preview-morph" mode="out-in">
                <div
                  v-if="activeLayout.id === 'lightweight'"
                  key="sb-tools"
                  class="flex flex-col items-center gap-1.5"
                >
                  <div class="mini-pinned-tool flex h-6 w-6 items-center justify-center rounded-lg">
                    <v-icon size="13" :style="{ color: activeLayout.accent }">extension</v-icon>
                  </div>
                  <div class="mini-pinned-tool flex h-6 w-6 items-center justify-center rounded-lg">
                    <v-icon size="13" :style="{ color: activeLayout.accent }">palette</v-icon>
                  </div>
                  <div class="mini-pinned-tool flex h-6 w-6 items-center justify-center rounded-lg">
                    <v-icon size="13" :style="{ color: activeLayout.accent }">gradient</v-icon>
                  </div>
                  <div class="mini-pinned-tool flex h-6 w-6 items-center justify-center rounded-lg">
                    <v-icon size="13" :style="{ color: activeLayout.accent }">map</v-icon>
                  </div>
                </div>
                <div
                  v-else
                  key="sb-instances"
                  class="flex flex-col items-center gap-1.5"
                >
                  <div class="mini-instance-dot h-6 w-6 rounded-lg" />
                  <div class="mini-instance-dot-secondary h-6 w-6 rounded-lg opacity-55" />
                  <div class="mini-nav-icon flex h-6 w-6 items-center justify-center rounded-lg opacity-70">
                    <v-icon size="13">add</v-icon>
                  </div>
                </div>
              </transition>
            </div>

            <div class="flex flex-col items-center gap-1.5">
              <div class="mini-nav-icon flex h-6 w-6 items-center justify-center rounded-lg">
                <v-icon size="13">hub</v-icon>
              </div>
              <div class="mini-nav-icon flex h-6 w-6 items-center justify-center rounded-lg">
                <v-icon size="13">settings</v-icon>
              </div>
            </div>
          </div>

          <!-- Mini Main Area -->
          <div class="mini-main relative flex flex-1 flex-col p-3.5">
            <transition name="preview-morph" mode="out-in">
              <!-- Modrinth Pro Layout: Banner Header + Tab Bar + Content List -->
              <div
                v-if="activeLayout.id === 'modrinth_pro'"
                key="main-modrinth"
                class="flex flex-1 flex-col gap-2.5"
              >
                <div class="mini-banner flex items-center justify-between rounded-lg border px-3 py-2.5">
                  <div class="flex items-center gap-2">
                    <div class="mini-instance-dot h-7 w-7 rounded-lg" />
                    <div>
                      <div class="text-xs font-bold">All The Mods 10</div>
                      <div class="text-[10px] opacity-60">NeoForge · 1.21.1 · 312 Mods</div>
                    </div>
                  </div>
                  <div class="mini-launch-btn flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold text-white">
                    <v-icon size="12" color="white">play_arrow</v-icon>
                    <span>Play</span>
                  </div>
                </div>
                <div class="flex items-center gap-2 border-b border-white/10 pb-1.5 text-[10px]">
                  <span class="font-semibold" :style="{ color: activeLayout.accent }">Content</span>
                  <span class="opacity-50">Worlds</span>
                  <span class="opacity-50">Logs</span>
                  <span class="opacity-50">Settings</span>
                </div>
                <div class="flex flex-1 flex-col gap-1.5">
                  <div class="mini-list-row h-6 rounded-md" />
                  <div class="mini-list-row h-6 rounded-md opacity-80" />
                  <div class="mini-list-row h-6 rounded-md opacity-60" />
                </div>
              </div>

              <!-- Focus Home Layout (Lightweight & Multi-Instance) -->
              <div
                v-else
                :key="`main-${activeLayout.id}`"
                class="flex flex-1 flex-col justify-between"
              >
                <div class="flex items-center justify-between">
                  <div>
                    <div class="text-sm font-bold tracking-tight">
                      Minecraft 1.21
                    </div>
                    <div class="text-[10px] opacity-60">
                      {{ activeLayout.id === 'lightweight' ? 'Quick sidebar shortcuts for Mods & Packs' : 'Multi-instance Focus Home' }}
                    </div>
                  </div>
                </div>

                <div class="mt-auto flex items-end justify-between gap-3 pt-4">
                  <div class="mini-focus-bar flex-1 rounded-lg border p-2.5">
                    <div class="mb-1.5 text-[10px] font-medium opacity-60">
                      Content
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                      <span class="mini-chip inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px]">
                        <v-icon size="11" :style="{ color: activeLayout.accent }">extension</v-icon>
                        Mods
                      </span>
                      <span class="mini-chip inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px]">
                        <v-icon size="11" :style="{ color: activeLayout.accent }">palette</v-icon>
                        Resource Packs
                      </span>
                    </div>
                  </div>
                  <div class="mini-launch-btn flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold text-white">
                    <v-icon size="14" color="white">play_arrow</v-icon>
                    <span>Launch</span>
                  </div>
                </div>
              </div>
            </transition>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useAiVisible } from '@/composables/aiVisibility'
import AgentAvatar from '@/components/AgentAvatar.vue'
import {
  LAYOUT_PRESETS,
  LAYOUT_PRESET_LIST,
  type RecommendedLayoutId,
} from '@/composables/setupPresets'

const aiVisible = useAiVisible()
const props = defineProps<{
  modelValue: RecommendedLayoutId
  recommendedId: RecommendedLayoutId
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: RecommendedLayoutId): void
}>()

const { t } = useI18n()
const layouts = LAYOUT_PRESET_LIST
const hoveredId = ref<RecommendedLayoutId | null>(null)

const activeId = computed(() => hoveredId.value ?? props.modelValue)
const activeLayout = computed(() => LAYOUT_PRESETS[activeId.value] ?? LAYOUT_PRESETS.multi_instance)
</script>

<style scoped>
.layout-card {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: rgba(var(--v-theme-on-surface), 0.03);
  cursor: pointer;
}

.layout-card:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
  transform: translateY(-1px);
  border-color: color-mix(in srgb, var(--item-accent) 45%, transparent);
}

.layout-card--active {
  border-color: var(--item-accent);
  background: color-mix(in srgb, var(--item-accent) 13%, transparent);
}

.recommended-pill {
  background: rgba(var(--v-theme-primary), 0.18);
  color: rgb(var(--v-theme-primary));
}

.preview-stage {
  border-color: color-mix(in srgb, var(--preview-accent) 32%, rgba(255, 255, 255, 0.08));
  background: radial-gradient(
    circle at 85% 15%,
    color-mix(in srgb, var(--preview-accent) 18%, transparent),
    rgba(var(--v-theme-on-surface), 0.03) 65%
  );
  transition: border-color 0.35s ease, background 0.35s ease;
}

.preview-pulse-dot {
  background: var(--preview-accent);
  box-shadow: 0 0 8px var(--preview-accent);
  transition: background 0.3s ease, box-shadow 0.3s ease;
}

.preview-mode-badge {
  background: color-mix(in srgb, var(--preview-accent) 18%, transparent);
  color: var(--preview-accent);
  transition: background 0.3s ease, color 0.3s ease;
}

.mini-window {
  min-height: 240px;
  border-color: rgba(var(--v-theme-on-surface), 0.12);
  background: rgba(15, 18, 22, 0.72);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
}

.mini-sidebar {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.28);
}

.mini-nav-icon {
  background: rgba(255, 255, 255, 0.06);
}

.mini-pinned-tool {
  background: color-mix(in srgb, var(--preview-accent) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--preview-accent) 35%, transparent);
}

.mini-instance-dot {
  background: linear-gradient(135deg, var(--preview-accent), color-mix(in srgb, var(--preview-accent) 50%, #000));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--preview-accent) 35%, transparent);
}

.mini-instance-dot-secondary {
  background: rgba(255, 255, 255, 0.18);
}

.mini-banner {
  border-color: rgba(255, 255, 255, 0.08);
  background: linear-gradient(90deg, color-mix(in srgb, var(--preview-accent) 16%, transparent), rgba(255, 255, 255, 0.03));
}

.mini-list-row {
  background: rgba(255, 255, 255, 0.05);
}

.mini-launch-btn {
  background: var(--preview-accent);
  box-shadow: 0 4px 12px color-mix(in srgb, var(--preview-accent) 40%, transparent);
  transition: background 0.3s ease, box-shadow 0.3s ease;
}

.mini-focus-bar {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
}

.mini-chip {
  background: rgba(255, 255, 255, 0.07);
}

.preview-morph-enter-active,
.preview-morph-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}

.preview-morph-enter-from {
  opacity: 0;
  transform: translateY(6px) scale(0.98);
}

.preview-morph-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}
</style>
