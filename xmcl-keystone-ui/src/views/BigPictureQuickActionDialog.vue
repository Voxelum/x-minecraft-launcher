<template>
  <v-dialog
    :model-value="modelValue"
    max-width="740"
    content-class="elevation-0"
    transition="dialog-transition"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[85vh] flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex items-center justify-between pb-2">
        <div class="flex items-center gap-3">
          <div
            class="w-12 h-12 rounded-2xl bg-amber-500/20 ring-1 ring-amber-500/30 flex items-center justify-center shadow-[0_0_20px_rgba(245,158,11,0.2)]"
          >
            <v-icon size="26" color="warning">bolt</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-black text-white tracking-wide">
              {{ t('bigPicture.quickMenu') }}
            </h2>
            <div class="text-xs text-white/60">
              {{ t('bigPicture.quickMenuDesc') }}
            </div>
          </div>
        </div>

        <button
          type="button"
          class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70"
          :aria-label="t('shared.close')"
          data-gamepad-focusable
          @click="$emit('update:modelValue', false)"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
          <v-icon v-else size="20">close</v-icon>
        </button>
      </div>

      <div class="grid grid-cols-3 gap-2 pt-2 pb-1">
        <div class="px-3 py-2 rounded-xl bg-white/[0.04] border border-[var(--color-border)] flex items-center gap-2.5">
          <v-icon size="18" color="primary">sports_esports</v-icon>
          <div class="min-w-0">
            <div class="text-sm font-black text-white leading-tight">{{ instances.length }}</div>
            <div class="text-[10px] text-white/50 truncate">{{ t('bigPicture.library') }}</div>
          </div>
        </div>
        <div class="px-3 py-2 rounded-xl bg-white/[0.04] border border-[var(--color-border)] flex items-center gap-2.5">
          <v-icon size="18" color="amber">star</v-icon>
          <div class="min-w-0">
            <div class="text-sm font-black text-white leading-tight">{{ favoriteCount }}</div>
            <div class="text-[10px] text-white/50 truncate">{{ t('bigPicture.favorites') }}</div>
          </div>
        </div>
        <div class="px-3 py-2 rounded-xl bg-white/[0.04] border border-[var(--color-border)] flex items-center gap-2.5">
          <v-icon size="18" color="cyan">schedule</v-icon>
          <div class="min-w-0">
            <div class="text-sm font-black text-white leading-tight">{{ totalPlaytimeLabel }}</div>
            <div class="text-[10px] text-white/50 truncate">{{ t('bigPicture.totalPlaytime') }}</div>
          </div>
        </div>
      </div>

      <!-- Search Bar -->
      <div class="pt-2 pb-2">
        <v-text-field
          v-model="search"
          prepend-inner-icon="search"
          :append-inner-icon="gamepadActive ? 'keyboard' : undefined"
          :placeholder="t('bigPicture.quickMenuSearchPlaceholder')"
          variant="outlined"
          density="compact"
          rounded="xl"
          clearable
          hide-details
          class="bg-white/5"
          data-gamepad-focusable
          @click:append-inner="openVirtualKeyboard()"
          @click:clear="search = ''"
        />
      </div>

      <!-- Content Scroll -->
      <div class="flex-1 overflow-y-auto pt-2 custom-scrollbar flex flex-col gap-5">
        <!-- Quick Instances Shelf (if not searching or matching) -->
        <div v-if="filteredInstances.length > 0" class="flex flex-col gap-2">
          <div class="flex items-center justify-between px-1">
            <div class="text-xs font-bold text-white/50 uppercase tracking-wider">
              {{ t('bigPicture.recentInstances') }} ({{ displayedInstances.length }}<template v-if="filteredInstances.length > displayedInstances.length"> / {{ filteredInstances.length }}</template>)
            </div>
            <div class="text-xs text-primary font-semibold">
              {{ currentInstance?.name }}
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <button
              v-for="inst in displayedInstances"
              :key="inst.path"
              type="button"
              class="p-3 rounded-2xl border transition-all duration-200 cursor-pointer flex items-center gap-3 select-none text-left"
              :class="
                inst.path === currentInstancePath
                  ? 'bg-primary/20 border-primary/60 shadow-[0_0_15px_rgba(var(--v-theme-primary),0.25)]'
                  : 'bg-white/[0.03] hover:bg-white/[0.08] border-[var(--color-border)] text-white/80'
              "
              data-gamepad-focusable
              @click="onSelectInstance(inst.path)"
            >
              <img
                :src="inst.icon || BuiltinImages.minecraft"
                class="w-9 h-9 rounded-xl object-contain bg-black/30 p-1 shrink-0"
                alt=""
              />
              <div class="min-w-0 flex-1">
                <div class="text-xs font-bold text-white truncate">
                  {{ inst.name }}
                </div>
                <div v-if="inst.runtime?.minecraft || inst.edition === 'bedrock'" class="text-[11px] text-white/50 truncate">
                  {{ inst.edition === 'bedrock' ? t('instances.editionBedrock') : inst.runtime?.minecraft }}
                </div>
              </div>
              <v-icon
                v-if="inst.path === currentInstancePath"
                size="16"
                color="primary"
                class="shrink-0"
              >
                check_circle
              </v-icon>
            </button>
          </div>
        </div>

        <!-- Quick Actions Grid -->
        <div v-if="filteredActions.length > 0" class="flex flex-col gap-2">
          <div class="text-xs font-bold text-white/50 uppercase tracking-wider px-1">
            {{ t('bigPicture.quickActions') }}
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              v-for="action in filteredActions"
              :key="action.id"
              type="button"
              class="p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-[var(--color-border)] transition-all duration-200 cursor-pointer flex items-center justify-between gap-3 select-none text-left"
              :class="action.highlight ? 'ring-1 ring-primary/40 bg-primary/10' : ''"
              data-gamepad-focusable
              @click="runAction(action)"
            >
              <div class="flex items-center gap-3 min-w-0">
                <div
                  class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  :class="action.badgeClass || 'bg-white/10 text-white'"
                >
                  <v-icon size="22" :color="action.iconColor || 'white'">{{ action.icon }}</v-icon>
                </div>
                <div class="min-w-0 flex-1">
                  <div class="text-sm font-bold text-white truncate">
                    {{ action.title }}
                  </div>
                  <div class="text-xs text-white/50 truncate">
                    {{ action.subtitle }}
                  </div>
                </div>
              </div>

              <v-icon size="18" class="text-white/30 shrink-0">chevron_right</v-icon>
            </button>
          </div>
        </div>

        <!-- Empty search result -->
        <div
          v-if="filteredInstances.length === 0 && filteredActions.length === 0"
          class="flex flex-col items-center justify-center py-10 text-center text-white/50"
        >
          <v-icon size="40" class="mb-2">search_off</v-icon>
          <div class="text-sm font-semibold">{{ t('bigPicture.marketEmpty') }}</div>
        </div>
      </div>

      <!-- Footer Legend -->
      <div
        v-if="gamepadActive"
        class="mt-2 pt-2 border-t border-[var(--color-border)] flex items-center text-xs text-white/60"
      >
        <div class="flex items-center gap-4">
          <div class="flex items-center gap-1.5">
            <span class="bp-glyph bp-glyph--a !mr-0">{{ buttonALabel }}</span>
            <span>{{ t('gamepad.guide.confirm') }}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <span class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
            <span>{{ t('shared.close') }}</span>
          </div>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { injection } from '@/util/inject'
import type { Instance } from '@xmcl/instance'
import { kInstance } from '@/composables/instance'
import { useGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'
import { useAgentChatStatus } from '@/composables/agentChat'
import { BuiltinImages } from '@/constant'

export type BigPictureQuickActionId =
  | 'launch'
  | 'ai-assistant'
  | 'add-instance'
  | 'tasks'
  | 'mods'
  | 'instance-settings'
  | 'folder'
  | 'background'
  | 'account'
  | 'discover'
  | 'news'
  | 'random-instance'
  | 'switch-controller'
  | 'virtual-keyboard'
  | 'toggle-fullscreen'
  | 'toggle-performance'
  | 'toggle-sound'
  | 'help'
  | 'feedback'
  | 'exit-big-picture'

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    instances: Instance[]
  }>(),
  {
    modelValue: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
  (e: 'action', id: BigPictureQuickActionId): void
}>()

const { t } = useI18n()
const instances = computed(() => props.instances)
const { path: currentInstancePath, instance: currentInstance, select } = injection(kInstance)
const { openVirtualKeyboard, performanceMode, soundEffects, favoriteInstances } = useBigPicture()
const { running: agentRunning } = useAgentChatStatus()

const favoriteCount = computed(() => {
  const set = new Set(favoriteInstances.value)
  return instances.value.filter((i) => set.has(i.path)).length
})

const totalPlaytimeLabel = computed(() => {
  const totalMs = instances.value.reduce((acc, i) => acc + (i.playtime || 0), 0)
  const totalHours = Math.floor(totalMs / (3600 * 1000))
  const totalMins = Math.floor((totalMs % (3600 * 1000)) / (60 * 1000))
  if (totalHours > 0) return t('bigPicture.playtimeHoursMinutes', { hours: totalHours, minutes: totalMins })
  return t('bigPicture.playtimeMinutes', { minutes: totalMins })
})

const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const connectedGamepads = gamepad.connectedGamepads
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

const search = ref<string | null>('')

watch(
  () => props.modelValue,
  (open) => {
    if (open) search.value = ''
  },
)

function onSelectInstance(path: string) {
  select(path)
  emit('update:modelValue', false)
}

function runAction(action: QuickActionItem) {
  emit('update:modelValue', false)
  emit('action', action.id)
}

const filteredInstances = computed(() => {
  const q = (search.value ?? '').trim().toLowerCase()
  if (!q) return instances.value
  return instances.value.filter(
    (i) =>
      i.name.toLowerCase().includes(q) ||
      (i.runtime?.minecraft && i.runtime.minecraft.toLowerCase().includes(q)),
  )
})

const displayedInstances = computed(() => filteredInstances.value.slice(0, 6))

interface QuickActionItem {
  id: BigPictureQuickActionId
  title: string
  subtitle: string
  icon: string
  iconColor?: string
  badgeClass?: string
  highlight?: boolean
}

const allActions = computed<QuickActionItem[]>(() => {
  const hasInstance = !!currentInstance.value?.path
  const isBedrock = currentInstance.value?.edition === 'bedrock'
  const items: QuickActionItem[] = []

  if (hasInstance) {
    items.push({
      id: 'launch',
      title: t('bigPicture.play'),
      subtitle: currentInstance.value?.name
        ? t('bigPicture.qaLaunchInstance', { name: currentInstance.value.name })
        : t('bigPicture.qaLaunchDesc'),
      icon: 'play_arrow',
      iconColor: 'primary',
      badgeClass: 'bg-primary/20 text-primary ring-1 ring-primary/40',
      highlight: true,
    })
  }

  items.push(
    {
      id: 'ai-assistant',
      title: t('bigPicture.aiAssistant'),
      subtitle: agentRunning.value
        ? t('bigPicture.aiAssistantWorking')
        : t('bigPicture.aiAssistantDesc'),
      icon: 'auto_awesome',
      iconColor: 'primary',
      badgeClass: 'bg-primary/20 text-primary ring-1 ring-primary/30',
    },
    {
      id: 'add-instance',
      title: t('bigPicture.addInstance'),
      subtitle: t('bigPicture.qaAddInstanceDesc'),
      icon: 'add_circle',
      iconColor: 'primary',
      badgeClass: 'bg-primary/20 text-primary',
    },
    {
      id: 'tasks',
      title: t('task.manager'),
      subtitle: t('bigPicture.qaTasksDesc'),
      icon: 'downloading',
      iconColor: 'cyan',
      badgeClass: 'bg-cyan-500/20 text-cyan-400',
    },
  )

  if (hasInstance && !isBedrock) {
    items.push({
      id: 'mods',
      title: t('bigPicture.mods'),
      subtitle: t('bigPicture.qaModsDesc'),
      icon: 'extension',
      iconColor: 'amber',
      badgeClass: 'bg-amber-500/20 text-amber-400',
    })
  }

  if (hasInstance) {
    items.push(
      {
        id: 'instance-settings',
        title: t('bigPicture.instanceSettings'),
        subtitle: t('bigPicture.qaInstanceSettingsDesc'),
        icon: 'tune',
        iconColor: 'violet',
        badgeClass: 'bg-violet-500/20 text-violet-400',
      },
      {
        id: 'folder',
        title: t('bigPicture.openFolder'),
        subtitle: t('bigPicture.qaFolderDesc'),
        icon: 'folder_open',
        iconColor: 'amber',
        badgeClass: 'bg-amber-500/20 text-amber-400',
      },
      {
        id: 'background',
        title: t('bigPicture.changeBackground'),
        subtitle: t('bigPicture.qaBackgroundDesc'),
        icon: 'wallpaper',
        iconColor: 'pink',
        badgeClass: 'bg-pink-500/20 text-pink-400',
      },
    )
  }

  items.push(
    {
      id: 'account',
      title: t('bigPicture.accountSwitcherTitle'),
      subtitle: t('bigPicture.qaAccountDesc'),
      icon: 'account_circle',
      iconColor: 'emerald',
      badgeClass: 'bg-emerald-500/20 text-emerald-400',
    },
    {
      id: 'discover',
      title: t('bigPicture.discover'),
      subtitle: t('bigPicture.qaDiscoverDesc'),
      icon: 'explore',
      iconColor: 'blue',
      badgeClass: 'bg-blue-500/20 text-blue-400',
    },
    {
      id: 'news',
      title: t('news.name'),
      subtitle: t('bigPicture.newsSubtitle'),
      icon: 'article',
      iconColor: 'primary',
      badgeClass: 'bg-primary/20 text-primary',
    },
    ...(instances.value.length > 1
      ? [
          {
            id: 'random-instance' as BigPictureQuickActionId,
            title: t('bigPicture.randomInstance'),
            subtitle: t('bigPicture.randomInstanceHint'),
            icon: 'casino',
            iconColor: 'purple',
            badgeClass: 'bg-purple-500/20 text-purple-400',
          },
        ]
      : []),
    ...(connectedGamepads.value.length > 0
      ? [
          {
            id: 'switch-controller' as BigPictureQuickActionId,
            title: t('bigPicture.switchController'),
            subtitle: t('bigPicture.selectControllerHint', {
              count: connectedGamepads.value.length,
            }),
            icon: 'sports_esports',
            iconColor: 'primary',
            badgeClass: 'bg-primary/20 text-primary',
          },
          {
            id: 'virtual-keyboard' as BigPictureQuickActionId,
            title: t('bigPicture.virtualKeyboard'),
            subtitle: 'R3',
            icon: 'keyboard',
            iconColor: 'white',
            badgeClass: 'bg-white/10 text-white',
          },
        ]
      : []),
    {
      id: 'toggle-fullscreen',
      title: t('bigPicture.toggleFullscreen'),
      subtitle: t('bigPicture.toggleFullscreenHint'),
      icon: 'fullscreen',
      iconColor: 'teal',
      badgeClass: 'bg-teal-500/20 text-teal-400',
    },
    {
      id: 'toggle-performance',
      title: t('bigPicture.performanceMode'),
      subtitle: performanceMode.value
        ? t('bigPicture.performanceModeOn')
        : t('bigPicture.performanceModeOff'),
      icon: 'speed',
      iconColor: performanceMode.value ? 'primary' : 'white',
      badgeClass: performanceMode.value ? 'bg-primary/20 text-primary' : 'bg-white/10 text-white',
    },
    {
      id: 'toggle-sound',
      title: t('bigPicture.soundEffects'),
      subtitle: soundEffects.value
        ? t('bigPicture.soundEffectsOn')
        : t('bigPicture.soundEffectsOff'),
      icon: soundEffects.value ? 'volume_up' : 'volume_off',
      iconColor: soundEffects.value ? 'primary' : 'white',
      badgeClass: soundEffects.value ? 'bg-primary/20 text-primary' : 'bg-white/10 text-white',
    },
    {
      id: 'help',
      title: t('gamepad.guideTitle'),
      subtitle: t('bigPicture.qaHelpDesc'),
      icon: 'help_outline',
      iconColor: 'indigo',
      badgeClass: 'bg-indigo-500/20 text-indigo-400',
    },
    {
      id: 'feedback',
      title: t('feedback.name'),
      subtitle: t('bigPicture.qaFeedbackDesc'),
      icon: 'bug_report',
      iconColor: 'rose',
      badgeClass: 'bg-rose-500/20 text-rose-400',
    },
    {
      id: 'exit-big-picture',
      title: t('bigPicture.exit'),
      subtitle: t('bigPicture.qaExitDesc'),
      icon: 'power_settings_new',
      iconColor: 'red',
      badgeClass: 'bg-red-500/20 text-red-400',
    },
  )

  return items
})

const filteredActions = computed(() => {
  const q = (search.value ?? '').trim().toLowerCase()
  if (!q) return allActions.value
  return allActions.value.filter(
    (a) => a.title.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q),
  )
})
</script>
