<template>
  <div
    v-if="instance?.server?.host"
    class="server-card mt-2 p-2.5 rounded-lg border border-[var(--color-border)] overflow-hidden"
  >
    <div class="flex items-center gap-2.5">
      <!-- Server favicon -->
      <img v-if="status.favicon" :src="status.favicon" class="w-9 h-9 rounded-lg flex-shrink-0" />
      <v-icon v-else icon="dns" size="22" color="primary" class="flex-shrink-0" />

      <!-- Server info -->
      <div class="flex-1 min-w-0">
        <div class="text-sm font-medium truncate">
          {{ displayName }}
        </div>
        <div class="flex items-center gap-1.5 mt-0.5">
          <span class="text-xs text-medium-emphasis truncate">
            {{ instance.server.host }}:{{ instance.server.port || 25565 }}
          </span>
          <v-icon
            size="14"
            class="text-medium-emphasis cursor-pointer hover:text-primary transition-colors flex-shrink-0"
            :aria-label="t('shared.copy')"
            @click="copyAddress"
          >
            content_copy
          </v-icon>
          <v-icon
            v-if="!hideRefresh"
            size="14"
            class="text-medium-emphasis cursor-pointer hover:text-primary transition-colors flex-shrink-0"
            :aria-label="t('shared.refresh')"
            :class="{ 'animate-spin': pinging }"
            @click="refresh"
          >
            refresh
          </v-icon>
        </div>
      </div>

      <!-- Players & Ping -->
      <div class="flex flex-col items-end gap-0.5 flex-shrink-0">
        <div class="flex items-center gap-1 text-xs">
          <v-icon size="12" color="primary" class="flex-shrink-0">group</v-icon>
          <span class="font-medium"
            >{{ status.players.online
            }}<span class="text-medium-emphasis"> / {{ status.players.max }}</span></span
          >
        </div>
        <div class="text-xs text-medium-emphasis">{{ status.ping }} ms</div>
      </div>
    </div>

    <!-- MOTD -->
    <div
      v-if="status.description"
      class="mt-2 pt-2 border-t border-[var(--color-border)]"
    >
      <text-component
        :source="
          typeof status.description === 'string' ? { text: status.description } : status.description
        "
        class="text-xs leading-relaxed line-clamp-2"
        :class="{ 'text-error': offline }"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Instance } from '@xmcl/instance'
import TextComponent from '@/components/TextComponent'
import { useServerStatus } from '../composables/serverStatus'
import { useMinecraftProtocol } from '../composables/protocol'
import { useNotifier } from '../composables/notifier'
import { computed, onMounted, onUnmounted } from 'vue'

const props = defineProps<{
  instance: Instance | undefined
  /** Optional pretty name from the servers.dat entry. Falls back to host. */
  serverName?: string
  /** Skip the small refresh icon (useful in compact layouts). */
  hideRefresh?: boolean
}>()

const { t } = useI18n()
const { notify } = useNotifier()

const server = computed(() => props.instance?.server ?? { host: '' })
const displayName = computed(
  () => props.serverName ?? props.instance?.server?.name ?? props.instance?.server?.host ?? '',
)
const protocol = useMinecraftProtocol(computed(() => props.instance?.runtime.minecraft))

const { status, offline, pinging, refresh, refreshIfStale } = useServerStatus(server, protocol)

let refreshInterval: number | undefined

onMounted(() => {
  if (props.instance?.server?.host) {
    refreshIfStale()
    refreshInterval = window.setInterval(
      () => {
        if (props.instance?.server?.host) {
          refresh()
        }
      },
      5 * 60 * 1000,
    )
  }
})

onUnmounted(() => {
  if (refreshInterval) {
    clearInterval(refreshInterval)
  }
})

const copyAddress = () => {
  if (!props.instance?.server?.host) return
  const address = `${props.instance.server.host}:${props.instance.server.port || 25565}`
  navigator.clipboard
    .writeText(address)
    .then(() => {
      notify({
        level: 'success',
        title: t('shared.copied'),
        body: address,
      })
    })
    .catch((err) => {
      console.error('Failed to copy:', err)
      notify({
        level: 'error',
        title: t('shared.copyFailed'),
        body: t('shared.copyFailedHint'),
      })
    })
}
</script>

<style scoped>
.server-card {
  background: var(--color-card-bg, var(--surface-bg));
  backdrop-filter: blur(var(--blur-card, var(--surface-blur)));
  color: rgb(var(--v-theme-on-surface));
}
</style>
