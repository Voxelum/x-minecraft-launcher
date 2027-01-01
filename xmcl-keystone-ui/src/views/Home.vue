<template>
  <div
    ref="scrollElement"
    class="select-none"
    :class="{ 'flex flex-1 flex-col': isFocus }"
    v-context-menu="isFocus ? getFocusBackgroundMenu : undefined"
  >
    <HomeCriticalError />

    <transition name="slide-y-reverse-transition" mode="out-in">
      <div v-if="!isFocus" class="mx-3 relative">
        <Transition name="slide-y-reverse-transition">
          <div v-if="!isBedrock && !modrinthLayout" class="flex items-center justify-center gap-1 sticky top-21 z-3">
            <v-divider class="divider mx-0" />
            <v-btn
              class="z-4"
              icon
              variant="text"
              :aria-label="t('setting.layout.focus')"
              @click="isFocus = true"
            >
              <v-icon aria-hidden="true"> keyboard_arrow_down </v-icon>
            </v-btn>

            <v-divider class="divider mx-0" />
          </div>
        </Transition>

        <HomeBedrock v-if="isBedrock" />

        <template v-else>
          <HomeGrid />

          <HomeUpstreamCurseforge
            v-if="instance.upstream && instance.upstream.type === 'curseforge-modpack'"
            :id="instance.upstream.modId"
          />

          <HomeUpstreamModrinth
            v-else-if="instance.upstream && instance.upstream.type === 'modrinth-modpack'"
            :id="instance.upstream.projectId"
          />

          <HomeUpstreamFeedTheBeast
            v-else-if="instance.upstream && instance.upstream.type === 'ftb-modpack'"
            :id="instance.upstream.id"
          />
        </template>
      </div>

      <!-- Keep the footer below critical alerts even at the minimum window height. -->
      <HomeFocusFooter v-else class="mt-auto pb-[26px]" />
    </transition>
  </div>
</template>

<script lang="ts" setup>
import { useDialog } from '@/composables/dialog'
import { useGlobalDrop } from '@/composables/dropHandler'
import { kInstance } from '@/composables/instance'
import { useGamepadAction } from '@/composables/gamepad'
import { kUpstream } from '@/composables/instanceUpdate'
import { kCompact } from '@/composables/scrollTop'
import { useTutorial } from '@/composables/tutorial'
import { useInFocusMode, useActiveModrinthInstanceLayout } from '@/composables/uiLayout'
import { useHomeFocusCards } from '@/composables/homeCards'
import { vContextMenu } from '@/directives/contextMenu'
import { injection } from '@/util/inject'
import { isBedrockInstance } from '@xmcl/instance'
import type { DriveStep } from 'driver.js'
import HomeCriticalError from './HomeCriticalError.vue'
import HomeFocusFooter from './HomeFocusFooterV2.vue'
import HomeBedrock from './HomeBedrock.vue'
import HomeGrid from './HomeGrid.vue'
import HomeUpstreamCurseforge from './HomeUpstreamCurseforge.vue'
import HomeUpstreamFeedTheBeast from './HomeUpstreamFeedTheBeast.vue'
import HomeUpstreamModrinth from './HomeUpstreamModrinth.vue'

const focusMode = useInFocusMode()
const modrinthLayout = useActiveModrinthInstanceLayout()
// The Modrinth-style layout always shows the overview dashboard.
const isFocus = computed({
  get: () => !modrinthLayout.value && focusMode.value,
  set: (v) => { focusMode.value = v },
})
const { getBackgroundMenu: getFocusBackgroundMenu } = useHomeFocusCards()
const { instance } = injection(kInstance)
const isBedrock = computed(() => isBedrockInstance(instance.value))

watch(
  isBedrock,
  (bedrock) => {
    if (bedrock) {
      isFocus.value = false
    }
  },
  { immediate: true },
)
provide(
  kUpstream,
  computed(() => ({
    upstream: instance.value.upstream,
    minecraft: instance.value.runtime.minecraft,
  })),
)

const compact = injection(kCompact)
onMounted(() => {
  compact.value = false
})

const { show } = useDialog('HomeDropModpackDialog')

useGlobalDrop({
  onDrop: async (e) => {
    const files = e.files
    const file = files?.[0]
    if (file) {
      const ext = file.name.split('.').pop()
      const filePath = windowController.getPathForFile(file)
      if ((ext === 'zip' || ext === 'mrpack') && filePath) {
        show(filePath)
        return
      }
    }
  },
})

const scrollElement = ref(null as HTMLElement | null)
provide('scrollElement', scrollElement)

const { t } = useI18n()

import { useLaunchButton } from '@/composables/launchButton'

// Gamepad face-button actions scoped to the home page (auto-unregister on leave).
const router = useRouter()
const { text: launchText, onClick: onLaunchClick } = useLaunchButton()
useGamepadAction('X', {
  label: () => launchText.value,
  handler: () => onLaunchClick(),
})
useGamepadAction('Y', {
  label: () => t('gamepad.guide.instanceSettings'),
  handler: () => router.push('/base-setting'),
})

useTutorial(
  computed(() => {
    const steps: DriveStep[] = [
      {
        element: '#my-stuff-button',
        popover: { title: t('userAccount.add'), description: t('tutorial.userAccountDescription') },
      },
      {
        element: '#create-instance-button',
        popover: { title: t('instances.add'), description: t('tutorial.instanceAddDescription') },
      },
      {
        element: '#launch-button',
        popover: { title: t('launch.launch'), description: t('tutorial.launchDescription') },
      },
      {
        element: '#feedback-button',
        popover: { title: t('feedback.name'), description: t('tutorial.feedbackDescription') },
      },
    ]
    return steps
  }),
)
</script>
