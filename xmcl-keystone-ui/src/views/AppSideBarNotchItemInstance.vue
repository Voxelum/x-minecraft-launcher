<script lang="ts" setup>
import { kInstance } from '@/composables/instance'
import { useInstanceContextMenuItems } from '@/composables/instanceContextMenu'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kInstances } from '@/composables/instances'
import { kLaunchButton } from '@/composables/launchButton'
import { useRunningServers } from '@/composables/runningServers'
import { useInjectSidebarSettings } from '@/composables/sidebarSettings'
import { useModpackVersionSuffix } from '@/composables/modpackVersionSuffix'
import { getInstanceIcon } from '@/util/favicon'
import { injection } from '@/util/inject'
import { useInstanceServerStatus } from '../composables/serverStatus'
import { BuiltinImages } from '../constant'
import AppSideBarNotchItem from './AppSideBarNotchItem.vue'

const props = defineProps<{
  path: string
  inside?: boolean
  direction?: 'top' | 'bottom' | 'left' | 'right'
}>()

const { instances, selectedInstance, getInstanceDuplicateFolder } = injection(kInstances)
const { isLaunching, isRunning, launch } = injection(kInstanceLaunchCoordinator)
const { isServerRunning } = useRunningServers()
const { onClick: onLaunchClick } = injection(kLaunchButton)
const { isInstancePinned } = useInjectSidebarSettings()

const instance = computed(() => instances.value.find((i) => i.path === props.path))
const { versions: modpackVersions } = useModpackVersionSuffix(computed(() => props.path), instance)
const isPinned = computed(() => isInstancePinned(props.path))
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
  if (inst.runtime.minecraft) iconAndVersion.push({ icon: BuiltinImages.minecraft, text: inst.runtime.minecraft })
  if (inst.runtime.forge) iconAndVersion.push({ icon: BuiltinImages.forge, text: inst.runtime.forge })
  if (inst.runtime.labyMod) iconAndVersion.push({ icon: BuiltinImages.labyMod, text: inst.runtime.labyMod })
  if (inst.runtime.neoForged) iconAndVersion.push({ icon: BuiltinImages.neoForged, text: inst.runtime.neoForged })
  if (inst.runtime.fabricLoader) iconAndVersion.push({ icon: BuiltinImages.fabric, text: inst.runtime.fabricLoader })
  if (inst.runtime.quiltLoader) iconAndVersion.push({ icon: BuiltinImages.quilt, text: inst.runtime.quiltLoader })
  if (inst.runtime.optifine) iconAndVersion.push({ icon: BuiltinImages.optifine, text: inst.runtime.optifine })
  return iconAndVersion
})

const { select } = injection(kInstance)

const { status } = useInstanceServerStatus(instance)
const favicon = computed(() => {
  const inst = instance.value
  if (!inst) return ''
  return getInstanceIcon(inst, inst.server ? status.value : undefined)
})

const getContextMenu = useInstanceContextMenuItems(instance)

const route = useRoute()
const router = useRouter()
const isActive = computed(() => props.path === selectedInstance.value && (route.path === '/' || route.path === '/server-instance'))

const navigate = () => {
  // Switching instances keeps the current page/tab when it belongs to the
  // instance; HomeLayout is the single redirect authority for client <->
  // server mismatches. Global pages (e.g. /setting) have no instance page to
  // keep, so return to the instance home before switching.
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

function onDragStart(event: DragEvent) {
  event.dataTransfer?.setData('instance', props.path)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
  }
}

</script>
<template>
  <div class="notch-instance-wrapper" :data-instance-path="path" draggable="true" @dragstart="onDragStart">
    <AppSideBarNotchItem
      :image="favicon"
      :tooltip="() => ({ text: name, items: runtimes, direction: props.direction })"
      :active="isActive"
      :context-menu="getContextMenu"
      @click="navigate"
      @dblclick="launchInstance"
    />
    <div v-if="isLaunching(path)" class="instance-status instance-status--launching">
      <v-progress-circular indeterminate :size="18" :width="2" color="white" />
    </div>
    <div v-else-if="isRunning(path) || isServerRunning(path)" class="instance-status instance-status--running">
      <v-icon :size="11" color="white">play_arrow</v-icon>
    </div>
    <div
      v-if="isPinned"
      class="pin-badge"
    >
      <v-icon size="x-small" color="white" class="text-[8px]">push_pin</v-icon>
    </div>
  </div>
</template>

<style scoped>
.notch-instance-wrapper {
  position: relative;
}

.instance-status {
  position: absolute;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.instance-status--launching {
  inset: 6px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.55);
}

.instance-status--running {
  right: 0;
  bottom: 0;
  width: 16px;
  height: 16px;
  border: 2px solid rgb(var(--v-theme-surface));
  border-radius: 50%;
  background: rgb(var(--v-theme-success));
}

.pin-badge {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 14px;
  height: 14px;
  background-color: #EAB308;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  pointer-events: none;
}
</style>
