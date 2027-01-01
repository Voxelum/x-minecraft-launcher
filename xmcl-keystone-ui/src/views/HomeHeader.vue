<template>
  <div
    class="header sticky max-w-full select-none transition-all duration-300 px-2"
    :class="{
      compact,
      'is-scrolled': scrolled,
    }"
    @transitionstart="onTransitionStart"
    @transitionend="onTransitionEnd"
    @transitioncancel="onTransitionEnd"
    @wheel.stop
  >
    <div
      class="flex flex-col header-content"
      style="margin: auto"
      :style="{
        opacity: dragover ? 0 : '',
      }"
    >
      <div
        class="header-primary-row align-center flex max-h-20 flex-1 flex-grow-0 items-baseline pl-6 pr-2 gap-1"
      >
        <span
          :style="{
            fontSize: headerFontSize
          }"
          class="home-title overflow-hidden overflow-ellipsis whitespace-nowrap transition-all duration-300"
        >{{ displayName }}</span>
        <router-view name="route" />
        <div class="flex-grow" />
        <router-view name="actions" v-slot="{ Component }">
          <transition
            name="slide-x-transition"
            mode="out-in"
          >
            <component :is="Component" class="flex-shrink-0" />
          </transition>
        </router-view>
      </div>
      <router-view name="extensions" v-slot="{ Component }">
        <transition
          name="slide-y-reverse-transition"
          mode="out-in"
        >
          <component
            :is="Component"
            class="header-extension px-4"
            :class="{
              'mt-5': !compact,
              'mt-1': compact,
            }"
          />
        </transition>
      </router-view>
    </div>
    <div
      v-if="dragover"
      class="w-full h-full flex top-0 p-5"
      style="position: absolute;"
      @dragenter="overcount++"
      @dragleave="overcount--"
      @drop="overcount = 0; onDropModpack($event)"
    >
      <Hint
        :text="t('modpack.dropHint')"
        icon="save_alt"
        class="rounded transition-all"
        :class="{
          dragover,
          yellow: overcount > 0,
          'darken-2': overcount > 0,
        }"
        :style="{
          transform: overcount > 0 ? 'scale(1.0125)' : ''
        }"
      />
    </div>
  </div>
</template>

<script lang=ts setup>
import Hint from '@/components/Hint.vue'
import { useDialog } from '@/composables/dialog'
import { kDropHandler } from '@/composables/dropHandler'
import { kInstance } from '@/composables/instance'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { useModpackVersionSuffix } from '@/composables/modpackVersionSuffix'
import { kCompact } from '@/composables/scrollTop'
import { injection } from '@/util/inject'

defineProps<{ scrolled: boolean }>()

const { instance, name, path, runtime: version } = injection(kInstance)
const { t } = useI18n()
// The recorded modpack version suffix, shared with the sidebar items.
const { versions: modpackVersions } = useModpackVersionSuffix(path, instance)
const modpackVersionSuffix = computed(() => {
  const recorded = modpackVersions.get(path.value)
  return recorded ? ' - ' + recorded : ''
})
const displayName = computed(() => (name.value ? name.value + modpackVersionSuffix.value : 'Minecraft ' + version.value.minecraft))


const transitioning = inject('transitioning', ref(false))
const transitionCount = ref(0)

const onTransitionStart = (e: TransitionEvent) => {
  if (e.target !== e.currentTarget) return
  transitionCount.value++
  transitioning.value = true
}
const onTransitionEnd = (e: TransitionEvent) => {
  if (e.target !== e.currentTarget) return
  transitionCount.value = Math.max(0, transitionCount.value - 1)
  transitioning.value = transitionCount.value > 0
}
const onTransitionCancel = onTransitionEnd

const compact = injection(kCompact)
const headerFontSize = computed(() => {
  if (compact.value) {
    return '1.35rem'
  }
  if (name.value && name.value.length > 30) {
    return '2rem'
  }
  return '2.425rem'
})

const { dragover } = injection(kDropHandler)
const { show } = useDialog(AddInstanceDialogKey)
const onDropModpack = (e: DragEvent) => {
  e.preventDefault()
  const file = e.dataTransfer?.files.item(0)
  if (file) {
    const filePath = windowController.getPathForFile(file)
    if (!filePath) return
    show({
      format: 'modpack',
      path: filePath,
    })
  }
}

const overcount = ref(0)
</script>
<style scoped>

.header {
  padding-top: 2.5rem;
}

/*
 * Faded backdrop so content scrolling underneath the sticky header is masked
 * instead of bleeding through the (otherwise transparent) header. The gradient
 * lives in the header's own stacking context, above scrolling page content
 * and behind the header text. The blur fades out instead of cutting off.
 */
.header.is-scrolled::before {
  content: '';
  position: absolute;
  inset: 0;
  bottom: -70px;
  transition: bottom 0.3s ease;
  z-index: -1;
  pointer-events: none;
  background-image: linear-gradient(var(--app-bar-color, transparent), transparent);
  -webkit-backdrop-filter: blur(var(--blur-appbar, 0px));
  backdrop-filter: blur(var(--blur-appbar, 0px));
  -webkit-mask-image: linear-gradient(black 40%, transparent);
  mask-image: linear-gradient(black 40%, transparent);
}

.header.is-scrolled.compact::before {
  bottom: -20px;
}

.header.compact {
  padding-top: 0.2rem;
  padding-bottom: 0.5rem;
}

.header-primary-row,
.home-title {
  min-width: 0;
}

.header.compact .header-primary-row {
  min-height: 36px;
  align-items: center;
  padding-left: 1rem;
}

@media (max-width: 900px) {
  .header {
    padding-right: 0.25rem !important;
    padding-left: 0.25rem !important;
  }

  .header-primary-row {
    padding-left: 0.75rem !important;
  }

  .header.compact .home-title {
    max-width: 40vw;
  }

  .header-extension {
    padding-right: 0.75rem !important;
    padding-left: 0.75rem !important;
  }
}

@media (prefers-reduced-motion: reduce) {
  .header,
  .home-title {
    transition: none !important;
  }
}

</style>
