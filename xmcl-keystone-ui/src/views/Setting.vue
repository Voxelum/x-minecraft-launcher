<template>
  <div data-testid="settings-page" class="d-flex fill-height setting-page">
    <!-- Navigation Sidebar (Only in Wide/Scroll Mode) -->
    <nav
      v-if="!isNarrowView"
      id="settings-nav"
      class="setting-sidebar pt-1"
      :aria-label="t('setting.name', 2)"
    >
      <v-card
        class="surface-card-subsection"
        :elevation="tokens.cardSubsectionElevation.value"
        :color="cardColor"
        :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
      >
        <v-list
          ref="sidebarContainer"
          nav
          density="compact"
          color="transparent"
          class="!bg-transparent p-3"
        >
          <v-list-subheader
            class="text-uppercase font-weight-bold grey--text text--darken-1 text-caption mb-1"
          >
            {{ t('setting.name', 2) }}
          </v-list-subheader>

          <v-list-item
            v-for="(item, idx) in sections"
            :key="item.id"
            :id="`sidebar-${item.id}`"
            :active="activeSectionIndex === idx"
            class="setting-sidebar-item mb-1 pr-3"
            color="primary"
            :title="t(item.title)"
            @click="scrollTo(item.id)"
          >
            <template #prepend>
              <span class="setting-sidebar-item-indicator" aria-hidden="true" />
              <v-icon size="small" class="ml-1">{{ item.icon }}</v-icon>
            </template>
          </v-list-item>
        </v-list>
      </v-card>
    </nav>

    <!-- Content Area -->
    <div
      class="flex-grow-1 overflow-y-auto fill-height scroll-container visible-scroll"
      :class="{ 'has-sticky-tabs': isNarrowView }"
      ref="scrollContainer"
      @scroll="onScroll"
      @scrollend="onScrollEnd"
    >
      <!-- Sticky Tabs Header (Only in Narrow/Tabs Mode) -->
      <div v-if="isNarrowView" class="sticky-tabs-wrapper">
        <v-tabs
          v-model="activeSectionIndex"
          class="sticky-tabs"
          align-tabs="center"
          color="primary"
          show-arrows
          :style="{
            backgroundColor: cardColor,
            backdropFilter: `blur(${blurCard}px)`,
          }"
          :aria-label="t('setting.name', 2)"
          @update:model-value="onTabChange"
        >
          <v-tab v-for="item in sections" :key="item.id">
            <v-icon start size="small">{{ item.icon }}</v-icon>
            {{ t(item.title) }}
          </v-tab>
        </v-tabs>
      </div>

      <div class="content-wrapper mx-auto pa-4 pa-md-6" :class="{ 'tabs-mode': isNarrowView }">
        <!-- All sections rendered vertically in both modes -->
        <section
          id="general"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('setting.general')"
        >
          <SettingHeader :title="t('setting.general')" :subtitle="t('setting.generalHint')" icon="tune" />
          <SettingGeneral class="mb-4" />
          <SettingAdvanced />
        </section>
        <section
          id="appearance"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('setting.appearance')"
        >
          <SettingHeader
            icon="palette"
            :title="t('setting.appearance')"
            :subtitle="t('setting.appearanceDescription')"
          />
          <SettingGlobalUI />
        </section>
        <section
          id="global"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('setting.globalSetting')"
        >
          <SettingHeader
            :title="t('setting.globalSetting')"
            :subtitle="t('setting.globalSettingHint')"
            icon="videogame_asset"
          />
          <SettingGlobal />
        </section>
        <section id="java" class="mb-8 scroll-target" role="region" :aria-label="t('setting.java')">
          <SettingHeader :title="t('setting.java')" :subtitle="t('setting.javaHint')" icon="coffee" />
          <SettingJava />
        </section>
        <section
          id="network"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('setting.network')"
        >
          <SettingHeader :title="t('setting.network')" :subtitle="t('setting.networkHint')" icon="wifi" />
          <SettingNetwork />
        </section>
        <section
          id="privacy-presence"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('setting.privacyPresence')"
        >
          <SettingHeader
            :title="t('setting.privacyPresence')"
            :subtitle="t('setting.privacyPresenceDescription')"
            icon="shield"
          />
          <SettingPrivacyPresence />
        </section>
        <section
          id="agent-control"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('setting.agentControl')"
        >
          <SettingHeader
            :title="t('setting.agentControl')"
            :subtitle="t('setting.agentControlDescription')"
            icon="hub"
          />
          <SettingAgentControl />
        </section>
        <section
          id="backup"
          class="mb-8 scroll-target"
          role="region"
          :aria-label="t('backup.title')"
        >
          <SettingHeader
            :title="t('backup.title')"
            :subtitle="t('backup.description')"
            icon="archive"
          />
          <SettingBackup />
        </section>
        <section
          id="about"
          class="mb-12 scroll-target"
          role="region"
          :aria-label="t('setting.about')"
        >
          <SettingHeader :title="t('setting.about')" :subtitle="t('setting.aboutHint')" icon="info" />
          <SettingUpdate class="mb-4" />
          <SettingAbout />
        </section>
      </div>

      <SettingJavaInstallerDialog />

      <SettingUpdateInfoDialog />
      <SettingMigrationDialog />
      <BackupCreateDialog />
      <BackupRestoreDialog />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, nextTick, onMounted, onUnmounted, provide, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import SettingUpdateInfoDialog from './SettingUpdateInfoDialog.vue'
import SettingUpdate from './SettingUpdate.vue'
import SettingGeneral from './SettingGeneral.vue'
import SettingMigrationDialog from './SettingMigrationDialog.vue'
import SettingGlobal from './SettingGlobal.vue'
import SettingAbout from './SettingAbout.vue'
import SettingNetwork from './SettingNetwork.vue'
import SettingPrivacyPresence from './SettingPrivacyPresence.vue'
import SettingBackup from './SettingBackup.vue'
import BackupCreateDialog from './BackupCreateDialog.vue'
import BackupRestoreDialog from './BackupRestoreDialog.vue'
import { usePresence } from '@/composables/presence'
import { useTutorial } from '@/composables/tutorial'
import {
  kGlobalLaunchOptionsDraft,
  kUpdateSettings,
  useGlobalSettings,
  useUpdateSettings,
} from '@/composables/setting'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { injection } from '@/util/inject'
import { kTheme } from '@/composables/theme'
import SettingGlobalUI from './SettingGlobalUI.vue'
import { useMediaQuery } from '@vueuse/core'
import SettingAdvanced from './SettingAdvanced.vue'
import SettingHeader from '@/components/SettingHeader.vue'
import SettingJava from './SettingJava.vue'
import SettingJavaInstallerDialog from './SettingJavaInstallerDialog.vue'
import SettingAgentControl from './SettingAgentControl.vue'

const { t } = useI18n()
const route = useRoute()
const { cardColor, blurCard, suppressed } = injection(kTheme)
const tokens = injection(kSurfaceTokens)

usePresence(computed(() => t('presence.setting')))

provide(kUpdateSettings, useUpdateSettings())

const { globalVmOptions, globalPrependCommand } = useGlobalSettings()
const sharedVmOptions = ref(globalVmOptions.value.join(' '))
const sharedPrependCommand = ref(globalPrependCommand.value)
watch(globalVmOptions, (value) => {
  sharedVmOptions.value = value.join(' ')
})
watch(globalPrependCommand, (value) => {
  sharedPrependCommand.value = value
})
provide(kGlobalLaunchOptionsDraft, {
  vmOptions: sharedVmOptions,
  prependCommand: sharedPrependCommand,
})

const NARROW_BREAKPOINT = 960 // Switch to tabs view when window is narrower than this
const isNarrowView = useMediaQuery(`(max-width: ${NARROW_BREAKPOINT - 1}px)`)

// Navigation Logic
const activeSectionIndex = ref(0)
const scrollContainer = ref<HTMLElement | null>(null)
const sidebarContainer = ref<any>(null)

const sections = [
  { id: 'general', title: 'setting.general', icon: 'tune' },
  { id: 'appearance', title: 'setting.appearance', icon: 'palette' },
  { id: 'global', title: 'setting.globalSetting', icon: 'videogame_asset' },
  { id: 'java', title: 'setting.java', icon: 'coffee' },
  { id: 'network', title: 'setting.network', icon: 'wifi' },
  { id: 'privacy-presence', title: 'setting.privacyPresence', icon: 'shield' },
  { id: 'agent-control', title: 'setting.agentControl', icon: 'hub' },
  { id: 'backup', title: 'backup.title', icon: 'archive' },
  { id: 'about', title: 'setting.about', icon: 'info' },
]

async function revealRouteTarget() {
  if (route.query.target !== 'agent') return
  await nextTick()
  const target = document.getElementById('agent-settings')
  target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  target?.querySelector<HTMLElement>('input')?.focus()
}

watch(() => route.query.target, revealRouteTarget)

function getSidebarElement(): HTMLElement | null {
  return (sidebarContainer.value?.$el as HTMLElement) ?? null
}

function scrollTo(id: string) {
  const container = scrollContainer.value
  const element = document.getElementById(id)

  if (!container || !element) return

  const stickyOffset = isNarrowView.value ? 60 : 20

  const offset =
    element.getBoundingClientRect().top -
    container.getBoundingClientRect().top +
    container.scrollTop

  container.scrollTo({
    top: offset - stickyOffset,
    behavior: 'smooth',
  })
}

function scrollSidebarToActiveItem() {
  const sidebar = getSidebarElement()
  const item = sections[activeSectionIndex.value]

  if (!sidebar || !item) return

  const activeElement = document.getElementById(`sidebar-${item.id}`)
  if (!activeElement) return

  const sidebarRect = sidebar.getBoundingClientRect()
  const itemRect = activeElement.getBoundingClientRect()

  if (itemRect.top >= sidebarRect.top && itemRect.bottom <= sidebarRect.bottom) return

  const offset = itemRect.top - sidebarRect.top + sidebar.scrollTop

  sidebar.scrollTo({
    top: offset - sidebar.clientHeight / 2 + activeElement.clientHeight / 2,
    behavior: 'smooth',
  })
}

function updateActiveSection() {
  const container = scrollContainer.value
  if (!container) return

  const threshold = container.getBoundingClientRect().top + (isNarrowView.value ? 80 : 100)

  let sectionIndex = 0

  for (let i = sections.length - 1; i >= 0; i--) {
    const element = document.getElementById(sections[i].id)

    if (element && element.getBoundingClientRect().top <= threshold) {
      sectionIndex = i
      break
    }
  }

  activeSectionIndex.value = sectionIndex
  scrollSidebarToActiveItem()
}

function onScroll() {
  updateActiveSection()
}

function onScrollEnd() {
  updateActiveSection()
}

function onTabChange(index: number) {
  const section = sections[index]
  if (section) scrollTo(section.id)
}

useTutorial(
  computed(() => [
    {
      element: '#settings-nav, .sticky-tabs',
      popover: {
        title: t('setting.name', 2),
        description: t('tutorial.settings.navDescription'),
      },
    },
    {
      element: '#general > .v-heading > h3',
      popover: {
        title: t('setting.general'),
        description: t('tutorial.settings.generalDescription'),
      },
    },
    {
      element: '#appearance > .v-heading > h3',
      popover: {
        title: t('setting.appearance'),
        description: t('tutorial.settings.appearanceDescription'),
      },
    },
    {
      element: '#global > .v-heading > h3',
      popover: {
        title: t('setting.globalSetting'),
        description: t('tutorial.settings.globalDescription'),
      },
    },
    {
      element: '#java > .v-heading > h3',
      popover: {
        title: t('setting.java'),
        description: t('tutorial.settings.javaDescription'),
      },
    },
    {
      element: '#network > .v-heading > h3',
      popover: {
        title: t('setting.network'),
        description: t('tutorial.settings.networkDescription'),
      },
    },
    {
      element: '#privacy-presence > .v-heading > h3',
      popover: {
        title: t('setting.privacyPresence'),
        description: t('tutorial.settings.privacyPresenceDescription'),
      },
    },
    {
      element: '#agent-control > .v-heading > h3',
      popover: {
        title: t('setting.agentControl'),
        description: t('tutorial.settings.agentControlDescription'),
      },
    },
    {
      element: '#backup > .v-heading > h3',
      popover: {
        title: t('backup.title'),
        description: t('tutorial.settings.backupDescription'),
      },
    },
  ]),
)

onMounted(async () => {
  suppressed.value = true

  await nextTick()
  requestAnimationFrame(updateActiveSection)

  revealRouteTarget()
})

onUnmounted(() => {
  suppressed.value = false
})
</script>

<style scoped>
.setting-page {
  background: transparent;
  user-select: none;
}

.setting-sidebar {
  width: fit-content;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  height: fit-content;
  max-height: 100vh;
}

:deep(.v-list-subheader) {
  justify-content: center;
}

.setting-sidebar-item-indicator {
  position: absolute;
  top: 50%;
  left: 0;
  z-index: 2;
  width: 3px;
  height: 22px;
  border-radius: 0 3px 3px 0;
  background: rgb(var(--v-theme-primary));
  opacity: 0;
  pointer-events: none;
  transform: translateY(-50%) scaleY(0.4);
  transform-origin: center;
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}

.setting-sidebar-item.v-list-item--active .setting-sidebar-item-indicator {
  opacity: 1;
  transform: translateY(-50%) scaleY(1);
}

.scroll-container {
  scroll-behavior: smooth;
  position: relative;
}

.scroll-container::-webkit-scrollbar-track {
  margin-top: 4px;
  margin-bottom: 12px;
}

.scroll-container.has-sticky-tabs {
  padding-top: 0;
}

.sticky-tabs-wrapper {
  position: sticky;
  top: 0;
  z-index: 10;
  padding: 8px;
}

.sticky-tabs {
  background: rgba(var(--v-theme-surface), 0.82);
  backdrop-filter: blur(8px);
  border-radius: var(--surface-menu-item-radius);
}

.content-wrapper {
  max-width: 80rem;
}

.scroll-target {
  scroll-margin-top: 80px;
}
</style>
