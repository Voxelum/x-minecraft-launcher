<template>
  <div
    class="bp-subpage-card !p-5 !m-0 flex flex-col justify-between hover:border-primary/50 transition-all duration-200"
    tabindex="0"
    data-gamepad-focusable
  >
    <div class="flex items-start gap-3 mb-4">
      <img
        :src="iconSrc || BuiltinImages.unknownServer"
        class="server-card__icon-img"
        :alt="displayName"
      />

      <div class="min-w-0 flex-1">
        <div class="font-bold text-base text-white truncate">
          {{ server.name || server.ip }}
        </div>
        <div class="text-xs text-white/60 font-mono truncate">
          {{ server.ip }}
        </div>
      </div>
    </div>

    <div class="flex items-center justify-between pt-3 border-t border-[var(--color-border)]">
      <div class="flex items-center gap-3 text-xs text-white/60 min-w-0">
        <span class="flex items-center gap-1 whitespace-nowrap">
          <v-icon size="14" :color="online ? 'success' : 'error'">
            {{ online ? 'signal_cellular_alt' : 'signal_cellular_off' }}
          </v-icon>
          {{ pingText }}
        </span>
        <span v-if="status.players?.online >= 0" class="flex items-center gap-1 whitespace-nowrap">
          <v-icon size="14" color="primary">group</v-icon>
          {{ status.players.online }} / {{ status.players.max }}
        </span>
      </div>

      <v-btn
        color="primary"
        class="rounded-xl font-bold px-6"
        prepend-icon="play_arrow"
        data-gamepad-focusable
        @click="emit('join')"
      >
        <span v-if="gamepadConnected" class="bp-glyph bp-glyph--a !mr-1">{{ buttonALabel }}</span>
        {{ t('launch.launch') }}
      </v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { kInstance } from '@/composables/instance'
import { useMinecraftProtocol } from '@/composables/protocol'
import { useServerStatus } from '@/composables/serverStatus'
import { BuiltinImages } from '@/constant'
import { getServerFavicon, toDataUrl } from '@/util/favicon'
import { injection } from '@/util/inject'
import { parseServerAddress } from '@xmcl/runtime-api'
import { computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  server: { name?: string; ip: string; icon?: string }
  gamepadConnected?: boolean
  buttonALabel?: string
}>()
const emit = defineEmits<{ (e: 'join'): void }>()

const { t } = useI18n()
const { instance } = injection(kInstance)

const parsed = computed(() => parseServerAddress(props.server.ip) ?? { host: '', port: undefined })
const serverRef = computed(() => ({ host: parsed.value.host, port: parsed.value.port }))
const protocol = useMinecraftProtocol(computed(() => instance.value?.runtime.minecraft))
const { status, refresh, refreshIfStale } = useServerStatus(serverRef, protocol)

const displayName = computed(() => parsed.value.host || '')

// Prefer the live favicon from the latest ping; fall back to the static
// servers.dat icon when the server has not been reached yet.
const iconSrc = computed(() => getServerFavicon(status.value.favicon, toDataUrl(props.server.icon)))

const online = computed(() => status.value.ping > 0 || status.value.players?.online >= 0)
const pingText = computed(() =>
  online.value && status.value.ping > 0 ? `${status.value.ping} ms` : t('server.unknown'),
)

let timer: number | undefined
onMounted(() => {
  if (!parsed.value.host) return
  refreshIfStale()
  timer = window.setInterval(() => refresh(), 5 * 60 * 1000)
})
onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<style scoped>
.server-card__icon-img {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  image-rendering: pixelated;
}
</style>
