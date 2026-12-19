<template>
  <div class="min-w-0 flex-1 flex flex-col overflow-hidden px-2 pt-2">
    <div class="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-[var(--color-border)] mb-4">
      <div class="bp-nav bp-multiplayer-nav" role="tablist">
        <span v-if="gamepadActive" class="bp-glyph bp-nav-bumper">{{ leftTriggerLabel }}</span>
        <button
          v-for="tab in subtabs"
          :key="tab.id"
          type="button"
          class="bp-nav-item !px-4 !py-2"
          :class="{ active: activeSubtab === tab.id }"
          role="tab"
          :aria-selected="activeSubtab === tab.id"
          data-gamepad-focusable
          @click="selectSubtab(tab.id)"
        >
          <v-icon size="18">{{ tab.icon }}</v-icon>
          <span>{{ tab.label }}</span>
          <v-chip
            v-if="tab.id === 'together' && groupState === 'connected'"
            size="x-small"
            color="success"
            label
            class="ml-1 font-bold"
          >
            {{ t('peerGroupState.connected') }}
          </v-chip>
          <v-chip
            v-else-if="tab.id === 'dedicated-servers' && dedicatedServices.length > 0"
            size="x-small"
            color="primary"
            label
            class="ml-1 font-bold"
          >
            {{ dedicatedServices.length }}
          </v-chip>
        </button>
        <span v-if="gamepadActive" class="bp-glyph bp-nav-bumper">{{ rightTriggerLabel }}</span>
      </div>

      <div class="flex items-center gap-3 flex-wrap">
        <v-btn
          v-if="activeSubtab === 'servers'"
          color="primary"
          prepend-icon="add"
          class="rounded-xl font-bold"
          :disabled="!currentInstancePath"
          data-gamepad-focusable
          @click="addServerDialog = true"
        >
          {{ t('server.addServer') }}
        </v-btn>

        <template v-else-if="activeSubtab === 'together' && peerSupported">
          <v-btn
            :color="runningClientInstances.length === 0 ? undefined : 'primary'"
            variant="flat"
            prepend-icon="share"
            class="rounded-xl font-bold"
            :disabled="runningClientInstances.length === 0"
            data-gamepad-focusable
            @click="showShareInstance()"
          >
            {{ t('multiplayer.editSharingScope') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            prepend-icon="add_call"
            class="rounded-xl font-bold"
            data-gamepad-focusable
            @click="showInitiate()"
          >
            {{ t('multiplayer.initiateConnection') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            prepend-icon="login"
            class="rounded-xl font-bold"
            data-gamepad-focusable
            @click="showReceive()"
          >
            {{ t('multiplayer.joinManual') }}
          </v-btn>
        </template>
      </div>
    </div>

    <!-- Servers Section -->
    <div v-if="activeSubtab === 'servers'" class="flex-1 overflow-y-auto custom-scrollbar pb-6">
      <!-- Empty Servers State: Console Hub Hero -->
      <div
        v-if="serverList.length === 0"
        class="relative flex flex-col items-center justify-center py-20 px-6 text-center select-none"
      >
        <!-- Ambient radial glow -->
        <div
          class="absolute w-72 h-72 rounded-full bg-primary/15 blur-3xl pointer-events-none -z-10"
        />

        <!-- Server Hub Icon Emblem -->
        <div
          class="relative w-28 h-28 rounded-3xl bg-gradient-to-br from-white/10 to-white/[0.02] border border-[var(--color-border)] flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.6)] mb-6"
        >
          <div class="absolute inset-0 rounded-3xl bg-primary/10 blur-md pointer-events-none" />
          <v-icon size="56" color="primary">dns</v-icon>
        </div>

        <!-- Typography -->
        <h3 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight my-0">
          {{ t('bigPicture.noServersTitle') }}
        </h3>
        <p class="text-sm text-white/60 max-w-md mx-auto leading-relaxed mt-1 mb-8">
          {{ t('server.emptyHint') }}
        </p>

        <!-- Action Buttons -->
        <div class="flex items-center justify-center gap-4 flex-wrap mt-6">
          <button
            type="button"
            class="bp-play-btn !px-8 !py-3.5 !h-14 font-extrabold text-base flex items-center gap-3 rounded-2xl shadow-[0_8px_32px_rgba(var(--v-theme-primary),0.4)]"
            :disabled="!currentInstancePath"
            tabindex="0"
            data-gamepad-focusable
            @click="addServerDialog = true"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--a !text-xs">{{
              buttonALabel
            }}</span>
            <v-icon size="22">add_circle</v-icon>
            <span>{{ t('server.addServer') }}</span>
          </button>

          <button
            v-if="peerSupported"
            type="button"
            class="bp-sec-btn !px-6 !py-3.5 !h-14 font-bold text-base flex items-center gap-2.5 rounded-2xl"
            tabindex="0"
            data-gamepad-focusable
            @click="activeSubtab = 'together'"
          >
            <v-icon size="20" color="primary">hub</v-icon>
            <span>{{ t('bigPicture.togetherP2P') }}</span>
          </button>
        </div>
      </div>

      <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 p-4 pt-2 pb-8">
        <BigPictureServerCard
          v-for="(server, idx) in serverList"
          :key="`${server.ip}#${idx}`"
          :server="server"
          :gamepad-connected="gamepadActive"
          :button-a-label="buttonALabel"
          @join="joinServer(server)"
        />
      </div>
    </div>

    <div
      v-else-if="activeSubtab === 'together' && peerSupported"
      class="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-6 p-4 pt-2 pb-6"
    >
      <!-- Room Control Card -->
      <div
        class="bp-subpage-card !m-0 !p-6 flex flex-col md:flex-row items-center justify-between gap-6"
      >
        <div class="flex items-center gap-4 min-w-0">
          <div
            class="w-14 h-14 rounded-2xl bg-primary/20 flex items-center justify-center flex-shrink-0"
          >
            <v-icon size="32" color="primary">hub</v-icon>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-3 flex-wrap">
              <h2 class="text-xl font-bold text-white">
                {{ group ? t('bigPicture.connectedRoom') : t('multiplayer.joinOrCreateGroup') }}
              </h2>
              <v-chip
                size="small"
                label
                :color="
                  groupState === 'connected'
                    ? 'success'
                    : groupState === 'connecting'
                      ? 'primary'
                      : 'default'
                "
                class="font-bold"
              >
                <v-progress-circular
                  v-if="groupState === 'connecting'"
                  class="mr-2"
                  indeterminate
                  :size="12"
                  :width="2"
                />
                {{
                  groupStatus === 'waiting-master'
                    ? t('multiplayer.waitingForMaster')
                    : tGroupState[groupState]
                }}
              </v-chip>
              <v-chip v-if="groupState === 'connected'" size="small" label color="primary">
                <v-icon start size="14">{{ groupRole === 'master' ? 'home' : 'person' }}</v-icon>
                {{ groupRole === 'master' ? t('multiplayer.master') : t('multiplayer.member') }}
                <template v-if="groupMaxPeers">
                  · {{ groupMembers.length }} / {{ groupMaxPeers }}</template
                >
              </v-chip>
            </div>
            <p class="text-xs text-white/60 mt-1">
              {{
                group
                  ? t('multiplayer.copyGroupToFriendHint')
                  : t('multiplayer.joinOrCreateGroupHint')
              }}
            </p>
          </div>
        </div>

        <!-- Room Input & Join/Leave Actions -->
        <div class="flex items-center gap-3 w-full md:w-auto flex-wrap">
          <v-text-field
            v-model="groupId"
            :placeholder="t('multiplayer.groupId')"
            :readonly="!!group"
            variant="outlined"
            density="compact"
            rounded="xl"
            hide-details
            class="bg-white/5 min-w-[200px]"
            data-gamepad-focusable
          />

          <v-btn
            v-if="group"
            icon
            variant="tonal"
            class="rounded-xl"
            :title="t('bigPicture.copyRoomCode')"
            :aria-label="t('bigPicture.copyRoomCode')"
            data-gamepad-focusable
            @click="copyGroup"
          >
            <v-icon :color="copied ? 'success' : undefined">{{
              copied ? 'check' : 'content_copy'
            }}</v-icon>
          </v-btn>

          <v-btn
            :color="group ? 'error' : 'primary'"
            :variant="group ? 'tonal' : 'flat'"
            :prepend-icon="group ? 'logout' : 'group_add'"
            :loading="joiningGroup"
            :disabled="joiningGroup"
            class="rounded-xl font-bold px-6 h-10"
            data-gamepad-focusable
            @click="onJoinToggle"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--a !mr-1">{{
              buttonALabel
            }}</span>
            {{ group ? t('multiplayer.leaveGroup') : t('multiplayer.joinOrCreateGroup') }}
          </v-btn>
        </div>
      </div>

      <!-- Error Alert -->
      <v-alert
        v-if="groupError"
        type="error"
        variant="tonal"
        density="compact"
        rounded="xl"
        closable
      >
        {{ t('multiplayer.connectionError') }}: {{ groupError }}
      </v-alert>

      <!-- Connected Room Peers / Members List -->
      <div v-if="group && peerItems.length > 0" class="flex flex-col gap-3">
        <div class="text-xs font-bold uppercase tracking-wider text-white/50 px-1">
          {{ t('bigPicture.roomMembers') }} ({{ peerItems.length }})
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div
            v-for="peer in peerItems"
            :key="peer.key"
            class="bp-subpage-card !m-0 !p-5 flex items-center justify-between gap-4"
          >
            <div class="flex items-center gap-3 min-w-0">
              <PlayerAvatar
                v-if="peer.connection?.userInfo?.avatar"
                :dimension="44"
                :src="peer.connection.userInfo.avatar"
                class="overflow-hidden rounded-full ring-2 ring-white/20 flex-shrink-0"
              />
              <div
                v-else
                class="w-11 h-11 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0"
              >
                <v-icon size="22" color="primary">
                  {{ peer.member?.peerId === groupMasterPeerId ? 'home' : 'person' }}
                </v-icon>
              </div>

              <div class="flex flex-col min-w-0">
                <div class="font-bold text-white truncate text-sm">
                  {{
                    peer.member?.displayName ||
                    peer.member?.accountId ||
                    peer.connection?.userInfo?.name ||
                    peer.key
                  }}
                </div>
                <div class="flex items-center gap-2 mt-0.5 flex-wrap">
                  <v-chip
                    v-if="peer.member"
                    size="x-small"
                    label
                    :color="peer.member.peerId === groupMasterPeerId ? 'primary' : undefined"
                  >
                    {{
                      peer.member.peerId === groupMasterPeerId
                        ? t('multiplayer.master')
                        : t('multiplayer.member')
                    }}
                  </v-chip>
                  <span
                    v-if="peer.connection?.connectionState === 'connected'"
                    class="text-xs text-white/50"
                  >
                    {{ peer.connection.ping }} ms
                  </span>
                  <v-chip v-if="peer.lanServer" size="x-small" label color="success">
                    {{ t('multiplayer.gameAvailable') }}
                  </v-chip>
                </div>
              </div>
            </div>

            <div v-if="peer.lanServer" class="flex-shrink-0">
              <v-btn
                color="primary"
                size="small"
                class="rounded-xl font-bold"
                prepend-icon="login"
                :loading="joiningPeerId === peer.key"
                :disabled="!!joiningPeerId"
                data-gamepad-focusable
                @click="joinPeerGame(peer)"
              >
                {{ t('launch.launch') }}
              </v-btn>
            </div>
          </div>
        </div>
      </div>

      <!-- Empty Room State -->
      <div
        v-else-if="group"
        class="flex flex-col items-center justify-center py-16 text-center text-white/50"
      >
        <v-icon size="56" class="mb-3 text-white/30">group</v-icon>
        <h3 class="text-lg font-bold mb-1">{{ t('multiplayer.placeholder') }}</h3>
        <p class="text-xs text-white/40 max-w-sm">
          {{ t('multiplayer.copyGroupToFriendHint') }}
        </p>
      </div>

      <div v-else class="flex flex-col items-center justify-center py-16 text-center text-white/50">
        <v-icon size="64" class="mb-4 text-primary/40">hub</v-icon>
        <h3 class="text-xl font-bold mb-2 text-white">{{ t('bigPicture.togetherP2P') }}</h3>
        <p class="text-sm text-white/60 max-w-md mb-6">
          {{ t('multiplayer.joinOrCreateGroupHint') }}
        </p>
      </div>
    </div>

    <div
      v-else-if="showDedicatedServersTab && activeSubtab === 'dedicated-servers'"
      class="flex-1 overflow-y-auto custom-scrollbar p-4 pt-2 pb-6"
    >
      <div class="bp-subpage-card !m-0 !p-5">
        <MultiplayerDedicatedServers
          big-picture-panel
          :ai-escalations-per-period="togetherOverview?.allowances?.aiEscalations?.perServicePerPeriod"
          :available-balance-minor="togetherOverview?.balance.available.amountMinor"
          @balance-changed="refreshTogether"
          @services-updated="dedicatedServices = $event"
          @open-billing="selectSubtab('billing')"
        />
      </div>
    </div>

    <div
      v-else-if="activeSubtab === 'shared-profiles'"
      class="flex-1 overflow-y-auto custom-scrollbar p-4 pt-2 pb-6"
    >
      <div class="bp-subpage-card !m-0 !p-5">
        <MultiplayerSharedProfiles />
      </div>
    </div>

    <div
      v-else-if="activeSubtab === 'billing'"
      class="flex-1 overflow-y-auto custom-scrollbar p-4 pt-2 pb-6"
    >
      <div class="bp-subpage-card !m-0 !p-5">
        <MultiplayerBilling
          class="!p-0"
          :overview="togetherOverview"
          :order="togetherOrder"
          :loading="togetherLoading"
          :error="togetherError"
          :dedicated-services="showDedicatedServersTab ? dedicatedServices : []"
          :show-dedicated-servers="showDedicatedServersTab"
          show-navigation
          @refresh="refreshTogetherAll"
          @claim-trial="claimTogetherTrial"
          @top-up="createTogetherTopUp"
          @checkout-together="checkoutTogetherHome"
          @subscribe="subscribeTogether"
          @cancel="cancelTogether"
          @reactivate="reactivateTogether"
          @navigate="onBillingNavigate($event)"
        />
      </div>
    </div>

    <!-- Manual SDP WebRTC Connection Dialogs (avoid duplicating when hidden desktop route is /multiplayer) -->
    <template v-if="peerSupported && !isDesktopMultiplayerMounted">
      <MultiplayerDialogInitiate embedded />
      <MultiplayerDialogReceive embedded />
    </template>

    <!-- Add Server Dialog -->
    <v-dialog v-model="addServerDialog" max-width="500">
      <div class="bp-subpage-card !m-0 !p-6">
        <h3 class="text-xl font-bold flex items-center">
          <v-avatar size="32" color="primary" class="mr-3" variant="tonal">
            <v-icon size="20">add</v-icon>
          </v-avatar>
          {{ t('server.addServer') }}
        </h3>

        <v-divider class="my-3" />

        <div class="flex flex-col gap-4">
          <v-text-field
            v-model="newServerName"
            :label="t('shared.name')"
            variant="outlined"
            density="compact"
            rounded="lg"
            hide-details
            data-gamepad-focusable
          />
          <v-text-field
            v-model="newServerHost"
            :label="t('server.address')"
            :placeholder="t('server.addressHint')"
            variant="outlined"
            density="compact"
            rounded="lg"
            hide-details
            data-gamepad-focusable
            @keydown.enter="onAddServer"
          />
        </div>

        <v-divider class="my-3" />

        <div class="flex justify-end gap-3">
          <v-btn variant="text" :disabled="addingServer" data-gamepad-focusable @click="addServerDialog = false">
            {{ t('shared.cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            class="rounded-lg font-bold"
            :loading="addingServer"
            :disabled="!newServerHost.trim() || !currentInstancePath || addingServer"
            data-gamepad-focusable
            @click="onAddServer"
          >
            {{ t('shared.add') }}
          </v-btn>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, inject, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import PlayerAvatar from '@/components/PlayerAvatar.vue'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kInstanceServerInfo } from '@/composables/instanceServerInfo'
import { useRendererCommandHost } from '@/composables/commandHost'
import { kPeerState } from '@/composables/peers'
import { useBigPicture } from '@/composables/bigPicture'
import { useDedicatedServersFeatureEnabled } from '@/composables/dedicatedServerBindings'
import { useGamepad } from '@/composables/gamepad'
import { useAgentSettings } from '@/composables/agent/settings'
import { openValidatedWaffoCheckout, useWaffoOrderPolling } from '@/composables/waffoOrderPolling'
import { useNotifier } from '@/composables/notifier'
import { useDialog } from '@/composables/dialog'
import { useService } from '@/composables/service'
import { injection } from '@/util/inject'
import { mapLocaleToWaffoLanguage } from '@/util/dedicatedRental'
import { generateBaseName, generateDistinctName } from '@/util/instanceName'
import {
  findInstanceManifestMatch,
  getVisibleRoomPeerMembers,
  mergeRoomPeerConnections,
} from '@/util/multiplayerTogether'
import {
  DedicatedRentalServiceKey,
  InstanceInstallServiceKey,
  InstanceManifestServiceKey,
  InstanceServiceKey,
  XmclAccountServiceKey,
  parseServerAddress,
  type DedicatedRentalServiceRecord,
  type XmclTogetherOverview,
} from '@xmcl/runtime-api'
import BigPictureServerCard from './BigPictureServerCard.vue'
import MultiplayerDialogInitiate from './MultiplayerDialogInitiate.vue'
import MultiplayerDialogReceive from './MultiplayerDialogReceive.vue'

const MultiplayerDedicatedServers = defineAsyncComponent(
  () => import('./MultiplayerDedicatedServers.vue'),
)
const MultiplayerSharedProfiles = defineAsyncComponent(
  () => import('./MultiplayerSharedProfiles.vue'),
)
const MultiplayerBilling = defineAsyncComponent(() => import('./MultiplayerBilling.vue'))

const { t, locale } = useI18n()
const route = useRoute()
const { notify } = useNotifier()
const { playSound } = useBigPicture()
const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonALabel = gamepad.buttonA
const leftTriggerLabel = computed(() => gamepad.labels.value.triggers.split('/')[0] || 'LT')
const rightTriggerLabel = computed(() => gamepad.labels.value.triggers.split('/')[1] || 'RT')

const { path: currentInstancePath } = injection(kInstance)
const { instances } = injection(kInstances)
const { servers: datServers, addServer } = injection(kInstanceServerInfo)
const { launch } = injection(kInstanceLaunch)
const { launch: coordinatedLaunch } = injection(kInstanceLaunchCoordinator)
const commandHost = useRendererCommandHost()
const { getInstanceManifest } = useService(InstanceManifestServiceKey)
const { createInstance, editInstance } = useService(InstanceServiceKey)
const { installInstanceFiles } = useService(InstanceInstallServiceKey)
const togetherService = useService(XmclAccountServiceKey)
const dedicatedRentalService = useService(DedicatedRentalServiceKey)
const agentSettings = useAgentSettings()

const peerState = inject(kPeerState, undefined)
const refreshIceServers = () => peerState?.refreshIceServers() ?? Promise.resolve()
const peerSupported = computed(() => !!peerState)
const isDesktopMultiplayerMounted = computed(() => route.path.startsWith('/multiplayer'))

type BigPictureMultiplayerTab =
  | 'servers'
  | 'together'
  | 'dedicated-servers'
  | 'shared-profiles'
  | 'billing'

const showDedicatedServersTab = useDedicatedServersFeatureEnabled()
const subtabs = computed<Array<{ id: BigPictureMultiplayerTab; label: string; icon: string }>>(
  () => {
    const items: Array<{ id: BigPictureMultiplayerTab; label: string; icon: string }> = [
      { id: 'servers', label: t('server.serversListTitle'), icon: 'dns' },
    ]
    if (peerSupported.value) {
      items.push({ id: 'together', label: t('multiplayer.connections'), icon: 'hub' })
    }
    if (showDedicatedServersTab.value) {
      items.push({ id: 'dedicated-servers', label: t('dedicatedServer.tabTitle'), icon: 'cloud' })
    }
    items.push(
      { id: 'shared-profiles', label: t('shareProfile.togetherTabTitle'), icon: 'folder_shared' },
      { id: 'billing', label: t('multiplayer.billing'), icon: 'payments' },
    )
    return items
  },
)

const activeSubtab = ref<BigPictureMultiplayerTab>('servers')

function selectSubtab(tab: BigPictureMultiplayerTab) {
  if (activeSubtab.value !== tab && subtabs.value.some((item) => item.id === tab)) {
    activeSubtab.value = tab
    playSound('tab')
  }
}

function onInnerTab(direction: 'prev' | 'next'): void {
  const list = subtabs.value
  const idx = list.findIndex((item) => item.id === activeSubtab.value)
  if (idx === -1) return
  const delta = direction === 'next' ? 1 : -1
  selectSubtab(list[(idx + delta + list.length) % list.length].id)
}

defineExpose({ onInnerTab })

watch(subtabs, (tabs) => {
  if (!tabs.some((item) => item.id === activeSubtab.value)) activeSubtab.value = 'servers'
})

const togetherOverview = shallowRef<XmclTogetherOverview>()
const dedicatedServices = shallowRef<DedicatedRentalServiceRecord[]>([])
const togetherLoading = ref(false)
const togetherError = shallowRef<unknown>()

const {
  order: togetherOrder,
  trackOrder: trackTogetherOrder,
  checkNow: checkTogetherOrderNow,
} = useWaffoOrderPolling({
  onSettled: async (settled, pending) => {
    if (settled.status === 'completed') {
      await refreshTogether()
      if (pending.kind === 'together_home') {
        await refreshIceServers().catch(() => {})
        void agentSettings.refreshStatus().catch(() => {})
      }
      if (pending.kind === 'dedicated_starter_pack') {
        await refreshDedicatedServices()
      }
    }
  },
})

async function runTogether(action: () => Promise<void>) {
  if (togetherLoading.value) return
  togetherLoading.value = true
  togetherError.value = undefined
  try {
    await action()
  } catch (error) {
    togetherError.value = error
  } finally {
    togetherLoading.value = false
  }
}

function refreshTogether() {
  return runTogether(async () => {
    await checkTogetherOrderNow()
    togetherOverview.value = await togetherService.getTogetherOverview()
  })
}

async function refreshDedicatedServices() {
  if (!showDedicatedServersTab.value) return
  try {
    dedicatedServices.value = await dedicatedRentalService.listDedicatedRentalServices()
  } catch {}
}

function refreshTogetherAll() {
  void refreshTogether()
  void refreshDedicatedServices()
}

function claimTogetherTrial() {
  return runTogether(async () => {
    await togetherService.claimTogetherTrial()
    togetherOverview.value = await togetherService.getTogetherOverview()
    await refreshIceServers().catch(() => {})
    void agentSettings.refreshStatus().catch(() => {})
  })
}

function createTogetherTopUp(amountMinor: number) {
  return runTogether(async () => {
    const created = await togetherService.createTogetherOrder(amountMinor)
    openValidatedWaffoCheckout(created.approvalUrl)
    trackTogetherOrder(created, 'top_up')
  })
}

function checkoutTogetherHome(payload: { mode: 'subscription' | 'pass'; months?: 1 | 3 | 12 }) {
  return runTogether(async () => {
    const created = await togetherService.createTogetherHomeCheckout({
      mode: payload.mode,
      months: payload.months,
      language: mapLocaleToWaffoLanguage(locale.value),
    })
    openValidatedWaffoCheckout(created.approvalUrl)
    trackTogetherOrder(created, 'together_home')
  })
}

function subscribeTogether() {
  return runTogether(async () => {
    await togetherService.subscribeTogether()
    togetherOverview.value = await togetherService.getTogetherOverview()
    await refreshIceServers().catch(() => {})
    void agentSettings.refreshStatus().catch(() => {})
  })
}

function cancelTogether() {
  return runTogether(async () => {
    await togetherService.cancelTogether()
    togetherOverview.value = await togetherService.getTogetherOverview()
    void agentSettings.refreshStatus().catch(() => {})
  })
}

function reactivateTogether() {
  return runTogether(async () => {
    await togetherService.reactivateTogether()
    togetherOverview.value = await togetherService.getTogetherOverview()
    await refreshIceServers().catch(() => {})
    void agentSettings.refreshStatus().catch(() => {})
  })
}

function onBillingNavigate(target: string) {
  if (target === 'connections' && peerSupported.value) {
    selectSubtab('together')
  } else if (target === 'dedicated-servers') {
    selectSubtab('dedicated-servers')
  } else if (target === 'shared-profiles') {
    selectSubtab('shared-profiles')
  }
}

watch(activeSubtab, (tab) => {
  if (tab === 'dedicated-servers' || tab === 'billing') {
    if (!togetherOverview.value) {
      void refreshTogether()
    }
    if (tab === 'billing' && dedicatedServices.value.length === 0) {
      void refreshDedicatedServices()
    }
  }
})

// Server List
const serverList = computed(() => {
  const result = [] as { name: string; ip: string; icon?: string }[]
  for (const s of datServers.value) {
    result.push({
      name: s.name,
      ip: s.ip || '',
      icon: s.icon,
    })
  }
  return result
})

async function joinServer(server: { ip: string }) {
  try {
    const parsed = parseServerAddress(server.ip)
    if (!parsed) return
    await launch('client', {
      server: {
        host: parsed.host,
        port: parsed.port,
      },
    })
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.serverLaunchFailed'),
      body: e?.message || String(e),
    })
  }
}

// Add Server
const addServerDialog = ref(false)
const newServerName = ref('')
const newServerHost = ref('')
const addingServer = ref(false)

async function onAddServer() {
  if (addingServer.value || !currentInstancePath.value) return
  const raw = newServerHost.value.trim()
  if (!raw) return
  const parsed = parseServerAddress(raw)
  if (!parsed || !parsed.host || (parsed.port !== undefined && (parsed.port < 1 || parsed.port > 65535))) {
    notify({ level: 'error', title: t('bigPicture.invalidServerAddress') })
    return
  }
  addingServer.value = true
  try {
    await addServer({
      instancePath: currentInstancePath.value,
      name: newServerName.value.trim() || parsed.host,
      host: parsed.host,
      port: parsed.port,
    })
    addServerDialog.value = false
    newServerName.value = ''
    newServerHost.value = ''
    notify({ level: 'success', title: t('bigPicture.serverAdded') })
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.serverAddFailed'),
      body: e?.message || String(e),
    })
  } finally {
    addingServer.value = false
  }
}

// Together Peer State (safe when optional kPeerState is absent)
const group = computed(() => peerState?.group.value ?? '')
const groupRole = computed(() => peerState?.groupRole.value ?? 'member')
const groupSelfPeerId = computed(() => peerState?.groupSelfPeerId.value ?? '')
const groupMasterPeerId = computed(() => peerState?.groupMasterPeerId.value ?? '')
const groupMembers = computed(() => peerState?.groupMembers.value ?? [])
const groupStatus = computed(() => peerState?.groupStatus.value ?? 'idle')
const groupMaxPeers = computed(() => peerState?.groupMaxPeers.value ?? 0)
const groupState = computed(() => peerState?.groupState.value ?? 'closed')
const connections = computed(() => peerState?.connections.value ?? [])
const otherExposedPorts = computed(() => peerState?.otherExposedPorts.value ?? [])
const runningClientInstances = computed(() => peerState?.runningClientInstances.value ?? [])
const groupError = computed(() => peerState?.error.value ?? '')

const { show: showInitiate } = useDialog('peer-initiate')
const { show: showReceive } = useDialog('peer-receive')
const { show: showShareInstance } = useDialog('share-instance')

const groupId = ref(group.value || '')
const joiningGroup = ref(false)
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null

watch(
  group,
  (v) => {
    if (v) groupId.value = v
  },
  { immediate: true },
)

onUnmounted(() => {
  if (copyTimer) clearTimeout(copyTimer)
})

const tGroupState = computed(() => ({
  connected: t('peerGroupState.connected'),
  connecting: t('peerGroupState.connecting'),
  closed: t('peerGroupState.closed'),
  closing: t('peerGroupState.closing'),
}))

async function onJoinToggle() {
  if (!peerState || joiningGroup.value) return
  joiningGroup.value = true
  try {
    if (group.value) {
      await peerState.leaveGroup()
    } else {
      const roomId = groupId.value.trim()
      if (roomId) {
        await peerState.joinGroup(roomId)
      } else {
        await peerState.createGroup()
      }
    }
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.joinRoomFailed'),
      body: e?.message || String(e),
    })
  } finally {
    joiningGroup.value = false
  }
}

async function copyGroup() {
  if (!groupId.value) return
  try {
    if (typeof windowController !== 'undefined' && windowController.writeClipboard) {
      await windowController.writeClipboard(groupId.value)
    } else {
      await navigator.clipboard.writeText(groupId.value)
    }
    copied.value = true
    notify({ level: 'success', title: t('bigPicture.roomCodeCopied') })
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.copyFailed'),
      body: e?.message || String(e),
    })
  }
}

const peerItems = computed(() => {
  const roomMemberIds = new Set(groupMembers.value.map(({ peerId }) => peerId))
  const visibleMembers = getVisibleRoomPeerMembers(
    groupMembers.value,
    groupSelfPeerId.value,
    groupMasterPeerId.value,
  )
  const visibleMemberIds = new Set(visibleMembers.map(({ peerId }) => peerId))
  const visibleConnections = connections.value.filter(
    (connection) =>
      !connection.remoteId ||
      !roomMemberIds.has(connection.remoteId) ||
      visibleMemberIds.has(connection.remoteId),
  )
  return mergeRoomPeerConnections(visibleMembers, visibleConnections).map((peer) => {
    const { member, connection } = peer
    return {
      ...peer,
      member,
      connection,
      lanServer: connection
        ? otherExposedPorts.value.find(({ session }) => session === connection.id)
        : undefined,
    }
  })
})

const joiningPeerId = ref('')
async function joinPeerGame(peer: (typeof peerItems.value)[number]) {
  if (!peer.lanServer || joiningPeerId.value) return
  joiningPeerId.value = peer.key
  try {
    const connection = peer.connection
    const accountId = peer.member?.accountId
    let targetPath: string | undefined

    // If the peer shared an instance manifest, match or provision a compatible instance
    // just like MultiplayerDesktop instead of blindly launching the unrelated active instance.
    if (connection?.sharing) {
      const manifest = connection.sharing
      const upstream = {
        type: 'peer' as const,
        id: accountId || '',
        ...(accountId ? { accountId } : {}),
        ...(manifest.fingerprint ? { fingerprint: manifest.fingerprint } : {}),
      }
      const matched = await findInstanceManifestMatch(
        instances.value,
        manifest,
        accountId,
        (candidate) => getInstanceManifest({ path: candidate.path }),
      )
      if (matched) {
        targetPath = matched.path
        if (
          matched.upstream?.type === 'peer' &&
          (!matched.upstream.accountId || matched.upstream.accountId === accountId) &&
          (matched.upstream.accountId !== upstream.accountId ||
            matched.upstream.fingerprint !== upstream.fingerprint)
        ) {
          await editInstance({ instancePath: matched.path, upstream })
        }
      } else {
        const name = generateDistinctName(
          manifest.name || generateBaseName(manifest.runtime),
          instances.value.map((instance) => instance.name),
        )
        targetPath = await createInstance({
          name,
          description: manifest.description,
          runtime: { ...manifest.runtime },
          vmOptions: manifest.vmOptions ? [...manifest.vmOptions] : undefined,
          vmOptionsMergeMode: manifest.vmOptionsMergeMode,
          mcOptions: manifest.mcOptions ? [...manifest.mcOptions] : undefined,
          minMemory: manifest.minMemory,
          maxMemory: manifest.maxMemory,
          upstream,
        })
        await installInstanceFiles({
          path: targetPath,
          files: JSON.parse(JSON.stringify(manifest.files)),
          upstream,
        })
      }
    }

    if (targetPath) {
      const resolvedPath = targetPath
      await coordinatedLaunch(resolvedPath, () =>
        commandHost.dispatch('instance.launch', {
          instance: resolvedPath,
          server: { host: '127.0.0.1', port: peer.lanServer!.port },
        }),
      )
    } else {
      await launch('client', {
        server: {
          host: '127.0.0.1',
          port: peer.lanServer.port,
        },
      })
    }
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.joinLanFailed'),
      body: e?.message || String(e),
    })
  } finally {
    joiningPeerId.value = ''
  }
}
</script>

<style scoped>
.bp-multiplayer-nav {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  background: transparent;
  border-color: transparent;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
</style>
