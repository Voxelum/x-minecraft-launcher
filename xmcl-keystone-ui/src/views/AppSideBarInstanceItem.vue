<template>
  <div
    class="relative sidebar-instance-wrapper"
    :class="{ 'sidebar-instance-wrapper--dragging': dragging }"
    :data-instance-path="path"
  >
    <AppSideBarGroupItemIndicator :state="overState" />

    <div
      v-context-menu="getItems"
      v-shared-tooltip="() => ({ text: name, items: runtimes, direction: tooltipDirection })"
      data-testid="instance-item"
      class="sidebar-instance non-moveable"
      :class="{
        'sidebar-instance--active': isActive,
        'sidebar-instance--launching': isLaunching(path),
        'sidebar-instance--running': isRunning(path) || isServerRunning(path),
      }"
      role="button"
      tabindex="0"
      :aria-label="name"
      :aria-pressed="isActive"
      :aria-busy="isLaunching(path)"
      draggable="true"
      @click="navigate"
      @dblclick="launchInstance"
      @keydown.enter.prevent="navigate"
      @keydown.space.prevent="navigate"
      @dragover.prevent
      @dragstart="onDragStart"
      @dragend="onDragEnd"
      @dragover="onDragOver"
      @dragenter="onDragEnter"
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
    >
      <span class="sidebar-instance__indicator" />
      <span class="sidebar-instance__content">
        <v-img
          v-if="!dragging"
          class="sidebar-instance__image"
          :width="48"
          :height="48"
          :src="favicon"
          draggable="false"
        />

        <span v-if="isLaunching(path)" class="sidebar-instance__status">
          <v-progress-circular indeterminate :size="22" :width="3" color="white" />
        </span>
        <span
          v-else-if="isRunning(path) || isServerRunning(path)"
          class="sidebar-instance__status sidebar-instance__status--running"
        >
          <v-icon :size="14" color="white">play_arrow</v-icon>
        </span>
      </span>
    </div>
    <!-- Pin indicator -->
    <div
      v-if="pinned"
      class="absolute -top-1 end-1 w-4 h-4 bg-yellow-500 rounded-full flex items-center justify-center shadow-md z-20 pointer-events-none"
    >
      <v-icon color="white" :size="10"> push_pin </v-icon>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { kInstance } from '@/composables/instance'
import { useInstanceContextMenuItems } from '@/composables/instanceContextMenu'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kLaunchButton } from '@/composables/launchButton'
import { useRunningServers } from '@/composables/runningServers'
import {
  useClassicSidebarTooltipDirection,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { getInstanceIcon } from '@/util/favicon'
import { injection } from '@/util/inject'
import { useInstanceServerStatus } from '../composables/serverStatus'
import { vContextMenu } from '../directives/contextMenu'
import { BuiltinImages } from '../constant'
import { kInstances } from '@/composables/instances'
import { useModpackVersionSuffix } from '@/composables/modpackVersionSuffix'
import AppSideBarGroupItemIndicator from './AppSideBarGroupItemIndicator.vue'
import { isDraggingInstance, useGroupDragDropState } from '@/composables/instanceGroup'
import { vSharedTooltip } from '@/directives/sharedTooltip'

const props = defineProps<{
  path: string
  inside?: boolean
  pinned?: boolean
}>()
const emit = defineEmits(['arrange', 'drop-save', 'group', 'toggle-pin'])

const { position } = useInjectSidebarSettings()
const tooltipDirection = useClassicSidebarTooltipDirection(position)
const { instances, selectedInstance, getInstanceDuplicateFolder } = injection(kInstances)
const { isLaunching, isRunning, launch } = injection(kInstanceLaunchCoordinator)
const { isServerRunning } = useRunningServers()
const { onClick: onLaunchClick } = injection(kLaunchButton)
const instance = computed(() => instances.value.find((i) => i.path === props.path))
const { versions: modpackVersions } = useModpackVersionSuffix(computed(() => props.path), instance)
const name = computed(() => {
  if (!instance.value) return ''
  const base = instance.value.name || (instance.value.runtime.minecraft ? `Minecraft ${instance.value.runtime.minecraft}` : '')
  const version = modpackVersions.get(props.path)
  const withVersion = version ? base + ' - ' + version : base
  const folder = getInstanceDuplicateFolder(instance.value)
  return folder ? withVersion + ' (' + folder + ')' : withVersion
})
const runtimes = computed(() => {
  const inst = instance.value
  if (!inst) return []
  const iconAndVersion = [] as { icon: string; text: string }[]
  if (inst.runtime.minecraft)
    iconAndVersion.push({ icon: BuiltinImages.minecraft, text: inst.runtime.minecraft })
  if (inst.runtime.forge)
    iconAndVersion.push({ icon: BuiltinImages.forge, text: inst.runtime.forge })
  if (inst.runtime.labyMod)
    iconAndVersion.push({ icon: BuiltinImages.labyMod, text: inst.runtime.labyMod })
  if (inst.runtime.neoForged)
    iconAndVersion.push({ icon: BuiltinImages.neoForged, text: inst.runtime.neoForged })
  if (inst.runtime.fabricLoader)
    iconAndVersion.push({ icon: BuiltinImages.fabric, text: inst.runtime.fabricLoader })
  if (inst.runtime.quiltLoader)
    iconAndVersion.push({ icon: BuiltinImages.quilt, text: inst.runtime.quiltLoader })
  if (inst.runtime.optifine)
    iconAndVersion.push({ icon: BuiltinImages.optifine, text: inst.runtime.optifine })
  return iconAndVersion
})

const { select } = injection(kInstance)

const { status } = useInstanceServerStatus(instance)
const favicon = computed(() => {
  const inst = instance.value
  if (!inst) return ''
  return getInstanceIcon(inst, inst.server ? status.value : undefined)
})

const getItems = useInstanceContextMenuItems(instance)

const route = useRoute()
const router = useRouter()
const isActive = computed(() => {
  if (props.path !== selectedInstance.value) return false
  // Active when the current route is hosted by the instance HomeLayout
  // (e.g. '/', '/mods', '/save', '/resourcepacks', '/shaderpacks', '/base-setting')
  return route.matched[0]?.path === '/'
})

const navigate = () => {
  // Switching instances keeps the current page/tab when it belongs to the
  // instance (e.g. comparing mods across instances); HomeLayout is the single
  // redirect authority for client <-> server mismatches. Global pages (e.g.
  // /setting) have no instance page to keep, so return to the instance home
  // before switching.
  const target = instances.value.find((i) => i.path === props.path)
  // Warm the lazy dedicated-server panel chunk so switching to a server
  // instance does not stall on the module load.
  if (target?.instanceType === 'serverInstance') {
    void import('./ServerInstance.vue')
  }
  if (route.matched[0]?.path !== '/') {
    // Global page: switch the instance first so the committed route always
    // matches the instance type, then jump straight to the matching home --
    // an intermediate '/' commit would mount the client overview for a
    // server instance until the redirect corrects it.
    select(props.path)
    void router.replace(target?.instanceType === 'serverInstance' ? '/server-instance' : '/')
    return
  }
  // Re-clicking the already-selected instance returns to its main tab --
  // the dedicated-server console for servers, the overview for clients --
  // mirroring a header tab click instead of keeping the open sub-page.
  if (props.path === selectedInstance.value) {
    const main = target?.instanceType === 'serverInstance' ? '/server-instance' : '/'
    if (route.path !== main) void router.push(main)
    return
  }
  select(props.path)
}

const launchInstance = () => {
  if (instance.value?.instanceType === 'serverInstance') {
    navigate()
    return
  }
  void launch(props.path, async signal => {
    select(props.path)
    await nextTick()
    if (!signal.aborted) await onLaunchClick()
  }).catch(console.error)
}

const onDragStart = (e: DragEvent) => {
  const img = new Image(54, 54)
  img.style.maxHeight = '54px'
  img.style.maxWidth = '54px'
  img.src = favicon.value
  e.dataTransfer?.setDragImage(img, 0, 0)
  e.dataTransfer!.effectAllowed = 'move'
  e.dataTransfer!.dropEffect = 'move'
  img.onload = () => {
    img.height = 54
    img.width = 54
    img.style.maxHeight = '54px'
    img.style.maxWidth = '54px'
  }
  e.dataTransfer!.setData('instance', props.path)
  dragging.value = true
  isDraggingInstance.value = true
}

const { dragging, overState, onDragEnd, onDragEnter, onDragLeave, onDragOver, onDrop } =
  useGroupDragDropState(
    emit,
    computed(() => props.inside),
  )
</script>

<style scoped>
.sidebar-instance-wrapper {
  position: relative;
  width: 100%;
  height: calc(var(--sidebar-item-size, 48px) + var(--sidebar-item-gap, 4px) * 2);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sidebar-instance {
  position: relative;
  display: block;
  width: var(--sidebar-item-size, 48px);
  height: var(--sidebar-item-size, 48px);
  cursor: pointer;
}

.sidebar-instance__content {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--sidebar-item-size, 48px);
  height: var(--sidebar-item-size, 48px);
  border-radius: var(--sidebar-item-radius, 16px);
  overflow: hidden;
  background-color: transparent;
  transition:
    border-radius 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    box-shadow 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  pointer-events: none;
}

/* But still allow click + context menu when not dragging */
.sidebar-instance:hover .sidebar-instance__content,
.sidebar-instance--active .sidebar-instance__content {
  border-radius: var(--sidebar-item-active-radius, 16px);
}

.sidebar-instance--active .sidebar-instance__content {
  box-shadow: 0 0 0 2px var(--color-primary);
}

.sidebar-instance__image {
  width: 100%;
  height: 100%;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
}

.sidebar-instance__status {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
  pointer-events: none;
}

.sidebar-instance__status--running {
  inset: auto 2px 2px auto;
  width: 20px;
  height: 20px;
  border: 2px solid rgb(var(--v-theme-surface));
  border-radius: 50%;
  background: rgb(var(--v-theme-success));
}

.sidebar-instance__indicator {
  position: absolute;
  left: -14px;
  top: 50%;

  width: 0;
  height: 0;

  border-radius: 0 4px 4px 0;
  background-color: rgb(var(--v-theme-on-surface));

  transform: translateY(-50%);
  transition:
    width 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    height 0.2s cubic-bezier(0.4, 0, 0.2, 1);

  opacity: 0.85;
  pointer-events: none;
}

.sidebar-instance:hover .sidebar-instance__indicator {
  width: 5px;
  height: 20px;
}

.sidebar-instance--active .sidebar-instance__indicator {
  width: 5px;
  height: 36px;
}

.sidebar-instance-wrapper--dragging .sidebar-instance__indicator {
  width: 0 !important;
  height: 0 !important;
}

.sidebar-instance-wrapper--dragging .sidebar-instance__content {
  background-color: color-mix(
    in srgb,
    var(--sidebar-group-color, var(--color-sidebar-bg)) 20%,
    var(--color-sidebar-bg) 70%
  );
}
</style>
