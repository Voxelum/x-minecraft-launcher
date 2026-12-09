<template>
  <v-dialog v-model="isShown" :width="500">
    <v-card class="rounded-xl overflow-hidden" data-testid="instance-server-edit-dialog">
      <!-- Header -->
      <div class="px-5 pt-1">
        <div class="flex items-center gap-3">
          <v-icon size="24" color="primary">dns</v-icon>

          <h3 class="text-lg font-semibold">
            {{ isEdit ? t('server.editServer') : t('server.addServer') }}
          </h3>
        </div>
      </div>

      <v-divider class="mx-4 mt-n2" />

      <!-- Content -->
      <div class="mx-6 mt-4 pb-2 flex flex-col">
        <!-- Server info preview -->
        <div v-if="serverHost" class="server-edit__server_info mb-6 p-3">
          <div class="flex items-center gap-3">
            <img :src="iconSrc || BuiltinImages.unknownServer" class="w-10 h-10 rounded" />

            <div class="flex-1 min-w-0">
              <div class="text-sm font-medium truncate">
                {{ serverName || serverHost }}
              </div>

              <div class="text-xs text-medium-emphasis">
                {{ serverHost }}:{{ serverPort || 25565 }}
              </div>
            </div>

            <div class="flex flex-col items-end gap-1 text-right">
              <div
                class="server-edit__signal pr-n4"
                v-shared-tooltip="() => pingTooltip"
                :aria-label="pingTooltip"
              >
                <span
                  v-for="bar in 5"
                  :key="bar"
                  class="server-edit__bar"
                  :class="{ 'server-edit__bar--on': bar <= signalLevel }"
                  :style="{ height: `${bar * 2 + 2}px` }"
                />
              </div>

              <div v-if="!offline" class="text-sm text-medium-emphasis">
                {{ status.players.online }} / {{ status.players.max }}
              </div>
            </div>
          </div>

          <div v-if="status.description" class="mt-2">
            <v-divider class="mb-2" />

            <text-component
              :source="
                typeof status.description === 'string'
                  ? { text: status.description }
                  : status.description
              "
              class="text-xs"
              :class="{ 'text-error': offline }"
            />
          </div>
        </div>

        <!-- Server name input -->
        <v-text-field
          v-model="serverName"
          :label="t('server.serverName') + ' (' + t('server.nameHint') + ')'"
          persistent-hint
          variant="outlined"
          density="compact"
          data-testid="instance-server-edit-name"
        />

        <!-- Server host and port inputs -->
        <div class="flex gap-4">
          <v-text-field
            v-model="serverHost"
            :label="t('server.address') + ' (' + t('server.addressHint') + ')'"
            persistent-hint
            variant="outlined"
            density="compact"
            data-testid="instance-server-edit-host"
            class="flex-1"
            @keydown.enter="refresh"
          />

          <v-text-field
            v-model.number="serverPort"
            :label="t('server.port')"
            type="number"
            :min="1"
            :max="65535"
            variant="outlined"
            density="compact"
            data-testid="instance-server-edit-port"
            class="max-w-[100px]"
            @keydown.enter="refresh"
          />
        </div>

        <v-checkbox
          v-model="pinAfterSave"
          :label="t('server.pinAfterSave')"
          color="primary"
          density="compact"
          hide-details
          data-testid="instance-server-edit-pin"
          class="mt-n2"
        />
      </div>

      <v-divider class="mx-4" />

      <!-- Actions -->
      <div class="px-4 py-4">
        <div class="flex items-center justify-between">
          <v-btn variant="text" size="small" :loading="pinging" @click="refresh">
            <v-icon start size="18">refresh</v-icon>
            {{ t('shared.refresh') }}
          </v-btn>

          <div class="flex items-center gap-2">
            <v-btn
              v-if="isEdit"
              variant="text"
              size="small"
              color="error"
              data-testid="instance-server-edit-remove"
              @click="onRemove"
            >
              <v-icon start size="18">delete</v-icon>
              {{ t('shared.remove') }}
            </v-btn>

            <v-btn variant="text" size="small" @click="onCancel">
              {{ t('shared.cancel') }}
            </v-btn>

            <v-btn
              color="primary"
              variant="flat"
              size="small"
              class="font-medium"
              :disabled="!serverHost"
              data-testid="instance-server-edit-save"
              @click="onSave"
            >
              {{ t('shared.save') }}
            </v-btn>
          </div>
        </div>
      </div>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import TextComponent from '@/components/TextComponent'
import { useDialog } from '../composables/dialog'
import { kInstance } from '../composables/instance'
import { useMinecraftProtocol } from '../composables/protocol'
import { useServerStatus } from '../composables/serverStatus'
import { useService } from '../composables/service'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { getServerFavicon } from '../util/favicon'
import { injection } from '../util/inject'
import { InstanceServerInfoServiceKey, InstanceServiceKey } from '@xmcl/runtime-api'
import { ref, computed, watch } from 'vue'
import { BuiltinImages } from '@/constant'

/**
 * The "Edit instance server" dialog. Drives `servers.dat` for the given
 * instance — adding a new row or editing an existing one. The optional
 * "pin after save" checkbox also writes to `instance.server` so the next
 * launch joins it directly.
 *
 * Dialog parameter shape: {
 *   instancePath: string
 *   server?: { ip: string; name: string; icon?: string; acceptTextures?: 0|1 }
 *   onSaved?: () => void
 * }
 */

interface DialogParams {
  instancePath: string
  server?: { ip: string; name: string; icon?: string; acceptTextures?: 0 | 1 }
  onSaved?: () => void
}

const { t } = useI18n()
const { editInstance } = useService(InstanceServiceKey)
const { addServer, updateServer, removeServer } = useService(InstanceServerInfoServiceKey)

const { isShown, hide, parameter } = useDialog<DialogParams>('instance-server-edit')

const params = computed(() => parameter.value)
const isEdit = computed(() => !!params.value?.server)

const serverHost = ref('')
const serverPort = ref<number | undefined>(undefined)
const serverName = ref('')
const pinAfterSave = ref(false)
const savedIcon = ref<string | undefined>()
// Snapshot of the original row used as the lookup key when editing.
const originalKey = ref<{ host: string; port?: number; name?: string } | null>(null)

const { instance } = injection(kInstance)

const serverRef = computed(() => ({ host: serverHost.value || '', port: serverPort.value }))
const protocol = useMinecraftProtocol(computed(() => instance.value?.runtime.minecraft))
const { status, offline, pinging, refresh } = useServerStatus(serverRef, protocol)

// Prefer the live favicon from the latest ping; fall back to the static
// servers.dat icon when the server has not been reached yet.
const iconSrc = computed(() => {
  const original = originalKey.value
  const sameServer =
    original &&
    serverHost.value === original.host &&
    (serverPort.value || 25565) === (original.port || 25565)
  return getServerFavicon(status.value.favicon, sameServer ? savedIcon.value : undefined)
})

// Map a ping value to a 0..5 connection-bar level, mirroring how the vanilla
// Minecraft multiplayer list renders signal strength.
const signalLevel = computed(() => {
  const ping = status.value.ping
  if (ping < 0) return 0
  if (ping < 150) return 5
  if (ping < 300) return 4
  if (ping < 600) return 3
  if (ping < 1000) return 2
  return 1
})
const pingTooltip = computed(() =>
  status.value.ping >= 0 ? `${status.value.ping} ms` : t('server.unknown'),
)

watch(
  isShown,
  (shown) => {
    if (!shown) return
    const p = params.value
    if (p?.server) {
      const parsed = parseIp(p.server.ip)
      serverHost.value = parsed.host
      serverPort.value = parsed.port
      serverName.value = p.server.name || ''
      originalKey.value = { host: parsed.host, port: parsed.port, name: p.server.name || undefined }
      savedIcon.value = p.server.icon
      pinAfterSave.value = false
    } else {
      serverHost.value = ''
      serverPort.value = undefined
      serverName.value = ''
      originalKey.value = null
      savedIcon.value = undefined
      pinAfterSave.value = false
    }
  },
  { immediate: true },
)

async function onSave() {
  const p = params.value
  if (!p?.instancePath || !serverHost.value) return

  if (isEdit.value && originalKey.value) {
    await updateServer({
      instancePath: p.instancePath,
      host: originalKey.value.host,
      port: originalKey.value.port,
      name: originalKey.value.name,
      update: {
        host: serverHost.value,
        port: serverPort.value,
        name: serverName.value || serverHost.value,
      },
    })
  } else {
    await addServer({
      instancePath: p.instancePath,
      host: serverHost.value,
      port: serverPort.value,
      name: serverName.value || serverHost.value,
    })
  }

  if (pinAfterSave.value) {
    await editInstance({
      instancePath: p.instancePath,
      server: {
        host: serverHost.value,
        port: serverPort.value,
        name: serverName.value || serverHost.value,
      },
    })
  }

  hide()
  p.onSaved?.()
}

async function onRemove() {
  const p = params.value
  if (!p?.instancePath || !originalKey.value) return
  await removeServer({
    instancePath: p.instancePath,
    host: originalKey.value.host,
    port: originalKey.value.port,
    name: originalKey.value.name,
  })
  hide()
  p.onSaved?.()
}

function onCancel() {
  hide()
}

function parseIp(ip: string): { host: string; port?: number } {
  if (!ip) return { host: '' }
  const v6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(ip)
  if (v6) return { host: v6[1], port: v6[2] ? Number(v6[2]) : undefined }
  const idx = ip.lastIndexOf(':')
  if (idx >= 0 && /^\d+$/.test(ip.slice(idx + 1))) {
    return { host: ip.slice(0, idx), port: Number(ip.slice(idx + 1)) }
  }
  return { host: ip }
}
</script>

<style scoped>
.server-edit__server_info {
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  border-radius: 8px;
}
.server-edit__signal {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
}
.server-edit__bar {
  width: 3px;
  border-radius: 1px;
  background-color: rgba(128, 128, 128, 0.35);
}
.server-edit__bar--on {
  background-color: rgb(var(--v-theme-primary));
}
</style>
