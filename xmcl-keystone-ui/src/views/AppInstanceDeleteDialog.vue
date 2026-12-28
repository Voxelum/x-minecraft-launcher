<template>
  <v-dialog v-model="isShown" :persistent="false" width="500">
    <v-card>
      <v-card-item>
        <template #prepend>
          <div
            class="w-10 h-10 rounded-xl bg-error/15 text-error flex items-center justify-center mr-2 shadow-sm"
          >
            <v-icon size="22">delete_forever</v-icon>
          </div>
        </template>
        <v-card-title class="text-base font-bold">
          {{ t('instance.delete') }}
        </v-card-title>
      </v-card-item>

      <v-divider class="mx-4 mt-n2" />

      <v-card-text>
        <div class="text-sm opacity-80 mb-3">
          {{ isBedrock ? t('instance.deleteHintBedrock') : t('instance.deleteHint') }}
        </div>

        <div
          v-if="name || path"
          class="p-3 rounded-xl bg-[rgba(var(--v-theme-on-surface),0.05)] border border-[var(--color-border)] mb-2"
        >
          <div v-if="name" class="font-semibold text-sm text-high-emphasis truncate">
            {{ name }}
          </div>
          <div
            v-if="path"
            class="text-xs text-medium-emphasis break-all select-all font-mono mt-0.5"
          >
            {{ path }}
          </div>
        </div>

        <v-checkbox
          v-if="!isBedrock"
          v-model="deleteFiles"
          :label="t('instance.deleteFile')"
          density="comfortable"
          hide-details
          color="error"
        />

        <InstanceDeleteSavesChoice
          v-if="savesChoice.needed && deleteFiles"
          v-model="savesChoice.action"
          :count="savesChoice.count"
          :permanent="!moveToTrash"
          class="mt-2"
        />

        <v-alert
          v-if="blocked"
          :type="blocked === 'starting' ? 'info' : 'warning'"
          variant="tonal"
          rounded="lg"
          density="comfortable"
          class="mt-2"
        >
          {{ blocked === 'starting' ? t('instance.deleteStartingHint') : t('instance.deleteRunningHint') }}
        </v-alert>
      </v-card-text>

      <v-divider class="mx-4 mt-n2" />

      <v-card-actions class="px-5 py-3">
        <!-- While the instance is running or launching, deletion is blocked:
             offer only an acknowledgement instead of dead No/Delete buttons.
             `blocked` is reactive, so the pair returns if the instance exits
             while the dialog is open. -->
        <template v-if="blocked">
          <v-spacer />
          <v-btn
            color="primary"
            variant="flat"
            rounded="pill"
            class="font-semibold px-4"
            @click="isShown = false"
          >
            {{ t('shared.ok') }}
          </v-btn>
        </template>
        <template v-else>
          <v-btn variant="text" rounded="pill" @click="isShown = false">
            {{ t('delete.no') }}
          </v-btn>
          <v-spacer />
          <v-btn
            color="error"
            variant="flat"
            rounded="pill"
            class="font-semibold px-4"
            :loading="deleting"
            @click="doDelete"
          >
            <v-icon start size="18"> delete </v-icon>
            {{ t('delete.yes') }}
          </v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { kInstances } from '@/composables/instances'
import { kInstance } from '@/composables/instance'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { isServerLaunching, useRunningServers } from '@/composables/runningServers'
import { useSettings } from '@/composables/setting'
import { InstanceSavesServiceKey } from '@xmcl/runtime-api'
import { injection } from '@/util/inject'
import { useDialog } from '../composables/dialog'
import { useNotifier } from '@/composables/notifier'
import { useService } from '@/composables/service'
import InstanceDeleteSavesChoice from '@/components/InstanceDeleteSavesChoice.vue'

const { t } = useI18n()
const name = ref('')
const path = ref('')
const deleteFiles = ref(true)
const isBedrock = ref(false)
const deleting = ref(false)
// What should happen to the instance's local saves when the deletion runs:
// rescue them into the shared saves pool, or let them travel with the
// instance (through the trash when enabled, permanently deleted otherwise).
// Filled in when the dialog opens; the default follows the trash setting —
// with trash enabled the recoverable "travel with the instance" option is
// the safer default, without it the shared-pool rescue is.
const savesChoice = ref<{ needed: boolean; count: number; action: 'moveToShared' | 'delete' }>({
  needed: false,
  count: 0,
  action: 'moveToShared',
})

const { parameter, isShown } = useDialog('delete-instance')
const { instances, selectedInstance, remove } = injection(kInstances)
const instanceCtx = inject(kInstance, undefined)
const coordinator = inject(kInstanceLaunchCoordinator, undefined)
const { isServerRunning } = useRunningServers()
// Deleting under a live JVM corrupts worlds (or half-deletes on Linux), so
// the action stays blocked while the instance is running or mid-launch.
const blocked = computed<'starting' | 'running' | undefined>(() => {
  const target = path.value
  if (!target) return undefined
  if (coordinator?.isLaunching(target) || isServerLaunching(target)) return 'starting'
  if (coordinator?.isRunning(target) || isServerRunning(target)) return 'running'
  return undefined
})
const { moveToTrash } = useSettings()
const { getInstanceSaves } = useService(InstanceSavesServiceKey)

let inspection = 0
async function refreshSavesChoice(targetPath: string, id: number) {
  const defaultAction: 'moveToShared' | 'delete' = moveToTrash.value ? 'delete' : 'moveToShared'
  savesChoice.value = { needed: false, count: 0, action: defaultAction }
  try {
    const saves = await getInstanceSaves(targetPath)
    if (id !== inspection) return
    const local = saves.filter((s) => !s.linkTo)
    if (local.length > 0) {
      savesChoice.value = { needed: true, count: local.length, action: defaultAction }
    }
  } catch (e) {
    console.warn('Failed to inspect instance saves for the delete dialog:', e)
  }
}

function resolveTarget() {
  const p = parameter.value
  let targetPath = ''
  let targetName = ''
  let targetBedrock = false

  if (typeof p === 'string' && p) {
    targetPath = p
  } else if (p && typeof p === 'object') {
    targetPath = (p as any).path || (p as any).instancePath || (p as any).instance || ''
    targetName = (p as any).name || (p as any).instanceName || ''
    targetBedrock = (p as any).edition === 'bedrock'
  }

  // Fallback to currently selected instance if path is not specified
  if (!targetPath) {
    targetPath = instanceCtx?.path.value || selectedInstance.value || ''
  }

  // Resolve instance metadata from instances list
  const inst =
    instances.value.find((i) => i.path === targetPath) ||
    (instanceCtx?.instance.value?.path === targetPath ? instanceCtx.instance.value : undefined)
  if (inst) {
    if (!targetName) {
      targetName =
        inst.name || (inst.runtime?.minecraft ? `Minecraft ${inst.runtime.minecraft}` : '')
    }
    if (inst.edition === 'bedrock') {
      targetBedrock = true
    }
  }

  path.value = targetPath
  name.value = targetName || (targetPath ? targetPath.split(/[/\\]/).pop() || '' : '')
  isBedrock.value = targetBedrock
  if (targetBedrock) {
    deleteFiles.value = true
  }
  inspection++
  if (!targetBedrock && targetPath) {
    void refreshSavesChoice(targetPath, inspection)
  } else {
    savesChoice.value.needed = false
  }
}

watch(
  [isShown, parameter],
  ([shown]) => {
    if (shown) {
      resolveTarget()
    }
  },
  { immediate: true },
)

const router = useRouter()
const { notify } = useNotifier()

const doDelete = async () => {
  if (deleting.value) return
  // Confirm the displayed target without restarting inspection and losing the chosen action.
  const instancePath = path.value
  if (!instancePath) {
    notify({
      title: t('instance.deleteFailed'),
      level: 'error',
    })
    isShown.value = false
    return
  }

  deleting.value = true
  const isSelectedInstance = selectedInstance.value === instancePath
  try {
    const savesAction = savesChoice.value.needed && deleteFiles.value ? savesChoice.value.action : undefined
    const isLastInstance = await remove(instancePath, deleteFiles.value, savesAction)
    if (isLastInstance) {
      await router.push('/me')
    } else if (isSelectedInstance) {
      // The store auto-selects the successor; route to its page explicitly.
      // A blind push('/') used to strand a server successor on the client
      // page because HomeLayout's redirect watch does not re-run on route
      // changes; when the successor cannot be resolved yet, leaving the
      // route alone lets that watch reconcile it on the selection change.
      const successor = instances.value.find((i) => i.path === selectedInstance.value)
      const route = router.currentRoute.value
      if (successor?.instanceType === 'serverInstance') {
        if (route.path !== '/server-instance') await router.replace('/server-instance')
      } else if (successor && route.fullPath !== '/') {
        await router.push('/')
      }
    }
    isShown.value = false
  } catch (e) {
    console.error('Failed to delete instance:', e)
    if (e instanceof Error && 'code' in e && e.code === 'EBUSY') {
      notify({
        title: t('instance.deleteFailed'),
        body: t('instance.deleteFailedPermission'),
        level: 'error',
      })
    } else {
      notify({
        title: t('instance.deleteFailed'),
        body: e instanceof Error ? e.message : String(e),
        level: 'error',
      })
    }
  } finally {
    deleting.value = false
  }
}
</script>
