<template>
  <div
    data-testid="multiplayer-page"
    class="multiplayer-desktop h-full min-h-0 w-full select-none"
    @dragover.prevent
    @drop="onDrop"
  >
    <div class="multiplayer-rail-container">
      <aside id="multiplayer-rail" class="desktop-rail workspace-side-panel">
        <div>
          <div>
            <div class="rail-brand">
              <v-avatar color="primary" variant="tonal" size="38">
                <v-icon>hub</v-icon>
              </v-avatar>

              <div>
                <div class="text-subtitle-1 font-weight-bold">Together</div>
                <div class="text-caption text-medium-emphasis">
                  {{ t('multiplayer.togetherTagline') }}
                </div>
              </div>
            </div>

            <v-divider class="mb-2" />
          </div>

          <v-list nav density="comfortable" bg-color="transparent" color="primary" class="rail-nav">
            <v-list-item
              :active="section === 'connections'"
              prepend-icon="group"
              :title="t('multiplayer.connections')"
              @click="navigateSection('connections')"
            />
            <v-list-item
              v-if="showDedicatedServersTab"
              data-testid="multiplayer-nav-dedicated-servers"
              :active="section === 'dedicated-servers'"
              prepend-icon="dns"
              :title="t('dedicatedServer.tabTitle')"
              @click="navigateSection('dedicated-servers')"
            />
            <v-list-item
              data-testid="multiplayer-nav-shared-profiles"
              :active="section === 'shared-profiles'"
              prepend-icon="folder_shared"
              :title="t('shareProfile.togetherTabTitle')"
              @click="navigateSection('shared-profiles')"
            />
            <v-list-item
              :active="section === 'billing'"
              prepend-icon="payments"
              :title="t('multiplayer.billing')"
              @click="navigateSection('billing')"
            />
          </v-list>
        </div>

        <!-- Contextual Left Rail Footer -->
        <Transition name="together-rail-fade" mode="out-in">
        <div v-if="section === 'connections'" key="rail-connections" class="rail-network">
          <div class="text-overline text-medium-emphasis">
            {{ t('multiplayer.currentNatTitle') }}
          </div>
          <div class="rail-network-row mt-1 flex items-center gap-2 font-weight-medium">
            <span>{{ natIcons[natType] }}</span>
            <span>{{ tNatType[natType] }}</span>
            <v-btn
              class="ml-auto"
              :aria-label="t('shared.refresh')"
              icon="refresh"
              size="x-small"
              variant="text"
              :loading="refreshingNatType"
              @click="refreshNatType"
            />
          </div>
          <button
            v-if="device"
            class="rail-router mt-2"
            :disabled="!device.modelURL"
            @click="openRouter"
          >
            <v-icon size="18">router</v-icon>
            <span class="min-w-0">
              <span class="block truncate text-caption font-weight-medium">{{
                device.friendlyName
              }}</span>
              <span class="block truncate text-caption text-medium-emphasis">{{
                device.modelName
              }}</span>
            </span>
          </button>
          <button class="rail-ip mt-3" @click="hideIp = !hideIp">
            <span class="text-caption text-medium-emphasis">{{
              t('multiplayer.currentIpTitle')
            }}</span>
            <span class="truncate text-body-2 font-weight-medium">
              {{ hideIp ? '***.***.***.***' : ips.join(', ') || '-' }}
            </span>
          </button>
          <div v-if="relayAllowance" class="rail-relay mt-3">
            <div class="flex items-center gap-2 text-caption text-success">
              <v-icon size="16">cloud_done</v-icon>
              <span>{{ t('multiplayer.relayServiceAvailable') }}</span>
            </div>
            <div class="mt-1 text-caption font-weight-medium">
              {{ formatBytes(relayAllowance.remaining) }} /
              {{ formatBytes(relayAllowance.included) }}
            </div>
          </div>
          <div
            v-else-if="togetherOverview?.trial.status === 'available'"
            class="rail-trial mt-3"
          >
            <div class="text-caption font-weight-medium">
              {{ t('multiplayer.trialTitle') }}
            </div>
            <div class="mt-0.5 text-caption text-medium-emphasis">
              {{ t('multiplayer.trialDescription') }}
            </div>
            <v-btn
              class="mt-2"
              block
              color="primary"
              density="compact"
              variant="tonal"
              :loading="togetherLoading"
              @click="claimTogetherTrial"
            >
              {{ t('multiplayer.tryTogether') }}
            </v-btn>
          </div>
          <div
            v-else-if="togetherOverview && !hasTogetherHome"
            class="rail-trial mt-3"
          >
            <div class="text-caption font-weight-medium">Together Home</div>
            <div v-if="aiVisible" class="mt-0.5 text-caption text-medium-emphasis">
              {{ t('multiplayer.planDescription') }}
            </div>
            <v-btn
              class="mt-2"
              block
              color="primary"
              density="compact"
              variant="tonal"
              @click="navigateSection('billing')"
            >
              {{ t('multiplayer.buyTogether') }}
            </v-btn>
          </div>
          <div v-if="hasTogetherHome" class="rail-support mt-3">
            <div class="text-caption text-medium-emphasis">
              {{ t('multiplayer.togetherSupportHint') }}
            </div>
            <v-btn
              class="mt-2"
              density="compact"
              href="https://discord.gg/W5XVwYY7GQ"
              prepend-icon="xmcl:discord"
              target="browser"
              variant="tonal"
            >
              {{ t('multiplayer.joinDiscord') }}
            </v-btn>
          </div>
        </div>

        <div v-else-if="section === 'dedicated-servers'" key="rail-dedicated-servers" class="rail-context">
          <div class="text-overline text-medium-emphasis">
            {{ t('dedicatedServer.railSummaryTitle') }}
          </div>
          <div class="rail-stat-list mt-2">
            <div class="rail-stat-row">
              <span class="text-caption text-medium-emphasis">{{
                t('dedicatedServer.railActiveCount')
              }}</span>
              <span class="text-body-2 font-weight-medium">
                {{
                  t('dedicatedServer.railRunningRatio', {
                    running: runningDedicatedServersCount,
                    total: activeDedicatedServers.length,
                  })
                }}
              </span>
            </div>
            <div v-if="activeDedicatedServers.length" class="rail-stat-row">
              <span class="text-caption text-medium-emphasis">{{
                t('dedicatedServer.railMonthlyBase')
              }}</span>
              <span class="text-body-2 font-weight-medium">
                {{ formattedDedicatedMonthlyBase }}
              </span>
            </div>
            <div v-if="runningDedicatedHourlyCost" class="rail-stat-row">
              <span class="text-caption text-medium-emphasis">{{
                t('dedicatedServer.railRunningHourly')
              }}</span>
              <span class="text-body-2 font-weight-medium text-warning">
                {{ runningDedicatedHourlyCost }}{{ t('dedicatedServer.perHourShort') }}
              </span>
            </div>
            <div class="rail-stat-row">
              <span class="text-caption text-medium-emphasis">{{
                t('multiplayer.availableBalance')
              }}</span>
              <span class="text-body-2 font-weight-medium">
                {{
                  togetherOverview
                    ? formatTogetherMoney(togetherOverview.balance.available)
                    : '—'
                }}
              </span>
            </div>
          </div>
          <v-btn
            class="mt-3"
            block
            density="compact"
            prepend-icon="payments"
            variant="tonal"
            @click="navigateSection('billing')"
          >
            {{ t('dedicatedServer.railTopUpOrBilling') }}
          </v-btn>
        </div>

        <div v-else-if="section === 'shared-profiles'" key="rail-shared-profiles" class="rail-context">
          <div class="text-caption text-medium-emphasis">
            {{ t('shareProfile.togetherTabDescription') }}
          </div>
          <v-btn
            class="mt-3"
            block
            density="compact"
            href="https://discord.gg/W5XVwYY7GQ"
            prepend-icon="xmcl:discord"
            target="browser"
            variant="tonal"
          >
            {{ t('multiplayer.joinDiscord') }}
          </v-btn>
        </div>

        <div v-else-if="section === 'billing'" key="rail-billing" class="rail-context">
          <div class="text-overline text-medium-emphasis">
            {{ t('multiplayer.availableBalance') }}
          </div>
          <div class="mt-1 text-h6 font-weight-bold">
            {{
              togetherOverview
                ? formatTogetherMoney(togetherOverview.balance.available)
                : '—'
            }}
          </div>
          <v-btn
            class="mt-3"
            block
            density="compact"
            href="https://pancake.waffo.ai/consumer/portal/login"
            prepend-icon="open_in_new"
            target="browser"
            variant="tonal"
          >
            {{ t('multiplayer.openConsumerPortal') }}
          </v-btn>
        </div>
        </Transition>
      </aside>
    </div>

    <div class="desktop-main">
      <Transition :name="sectionTransitionName" mode="out-in">
        <div
          v-if="section === 'connections'"
          key="section-connections"
          class="desktop-section desktop-section--connections"
        >
          <section id="multiplayer-join" class="join-panel">
        <div class="join-heading">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-h6 font-weight-bold my-0">
                {{ group ? t('multiplayer.connections') : t('multiplayer.joinOrCreateGroup') }}
              </h1>
              <v-chip
                size="small"
                label
                :color="groupState === 'connected' ? 'success' : undefined"
              >
                <v-progress-circular
                  v-if="groupState === 'connecting'"
                  class="mr-2"
                  indeterminate
                  :size="14"
                  :width="2"
                />
                {{
                  groupStatus === 'waiting-master'
                    ? t('multiplayer.waitingForMaster')
                    : tGroupState[groupState]
                }}
              </v-chip>
            </div>
            <div class="text-body-2 text-medium-emphasis">
              {{
                group
                  ? t('multiplayer.copyGroupToFriendHint')
                  : t('multiplayer.joinOrCreateGroupHint')
              }}
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <v-btn
              variant="tonal"
              prepend-icon="share"
              :disabled="runningClientInstances.length === 0"
              @click="showShareInstance()"
            >
              {{ t('multiplayer.editSharingScope') }}
            </v-btn>
            <v-menu location="bottom end">
              <template #activator="{ props }">
                <v-btn v-bind="props" variant="tonal" prepend-icon="build">
                  {{ t('multiplayer.manualConnect') }}
                </v-btn>
              </template>
              <v-list>
                <v-list-item
                  prepend-icon="add_call"
                  :title="t('multiplayer.initiateConnection')"
                  @click="showInitiate()"
                />
                <v-list-item
                  prepend-icon="login"
                  :title="t('multiplayer.joinManual')"
                  @click="showReceive()"
                />
              </v-list>
            </v-menu>
            <v-btn
              variant="tonal"
              prepend-icon="tune"
              data-testid="multiplayer-p2p-settings-btn"
              @click="p2pSettingsOpen = true"
            >
              {{ t('setting.name', 2) }}
            </v-btn>
          </div>
        </div>

        <div class="join-controls">
          <v-text-field
            v-model="groupId"
            data-testid="multiplayer-group-id"
            density="comfortable"
            variant="outlined"
            hide-details
            prepend-inner-icon="group"
            :label="t('multiplayer.groupId')"
            :readonly="!!group"
            @click="group ? copyGroup() : undefined"
          />
          <v-btn
            data-testid="multiplayer-join"
            color="primary"
            :variant="group ? 'tonal' : 'flat'"
            :prepend-icon="group ? 'logout' : 'group_add'"
            :loading="joiningGroup"
            @click="onJoin"
          >
            {{ group ? t('multiplayer.leaveGroup') : t('multiplayer.joinOrCreateGroup') }}
          </v-btn>
          <v-btn
            icon
            variant="text"
            :disabled="!group || groupState !== 'connected'"
            @click="copyGroup"
          >
            <v-icon :color="copied ? 'success' : undefined">{{
              copied ? 'check' : 'content_copy'
            }}</v-icon>
          </v-btn>
        </div>

        <v-alert v-if="groupError" class="mt-3" density="compact" type="error" closable>
          {{ t('multiplayer.connectionError') }}: {{ groupError }}
        </v-alert>

        <!-- Quick AI Diagnostics Strip for Together Home P2P -->
        <div
          v-if="aiVisible"
          class="mt-3 flex flex-wrap items-center gap-1.5"
          data-testid="p2p-quick-diagnostics"
        >
          <span class="flex items-center gap-1 text-xs font-medium opacity-70 mr-1">
            <v-icon size="14" color="secondary">auto_awesome</v-icon>
            {{ t('multiplayer.p2pQuickDiagLabel') }}
          </span>
          <v-btn
            size="x-small"
            :variant="groupError ? 'flat' : 'tonal'"
            :color="groupError ? 'error' : 'secondary'"
            prepend-icon="link_off"
            :loading="diagnosingP2pKind === 'cant_connect'"
            :disabled="!!diagnosingP2pKind"
            data-testid="p2p-quick-diag-cant-connect"
            @click="runP2pQuickDiagnostic('cant_connect')"
          >
            {{ t('multiplayer.p2pDiagCantConnect') }}
          </v-btn>
          <v-btn
            size="x-small"
            variant="tonal"
            color="secondary"
            prepend-icon="person_off"
            :loading="diagnosingP2pKind === 'friend_cant_join'"
            :disabled="!!diagnosingP2pKind"
            data-testid="p2p-quick-diag-friend-cant-join"
            @click="runP2pQuickDiagnostic('friend_cant_join')"
          >
            {{ t('multiplayer.p2pDiagFriendCantJoin') }}
          </v-btn>
          <v-btn
            size="x-small"
            variant="tonal"
            color="secondary"
            prepend-icon="network_check"
            :loading="diagnosingP2pKind === 'high_ping_relay'"
            :disabled="!!diagnosingP2pKind"
            data-testid="p2p-quick-diag-high-ping"
            @click="runP2pQuickDiagnostic('high_ping_relay')"
          >
            {{ t('multiplayer.p2pDiagHighPingRelay') }}
          </v-btn>
        </div>
        <v-alert
          v-if="showTogetherRecommendation"
          class="mt-3"
          density="compact"
          type="warning"
          :icon="false"
        >
          <div class="flex w-full items-center gap-2">
            <v-icon class="flex-shrink-0" size="small">warning</v-icon>
            <span class="min-w-0 flex-1">
              {{
                hasProblematicNat
                  ? t('multiplayer.natTogetherWarning')
                  : t('multiplayer.connectionTogetherWarning')
              }}
            </span>
            <v-btn
              class="flex-shrink-0"
              size="small"
              variant="tonal"
              :loading="togetherLoading"
              @click="onTogetherAction"
            >
              {{
                togetherRecommendationAction === 'try'
                  ? t('multiplayer.tryTogether')
                  : t('multiplayer.buyTogether')
              }}
            </v-btn>
          </div>
        </v-alert>
      </section>

      <section
        id="multiplayer-content"
        class="content-panel content-panel--connections"
      >
        <div class="panel-heading">
            <div>
              <h2 class="text-h6 font-weight-bold my-0">{{ t('multiplayer.connections') }}</h2>
              <div class="text-body-2 text-medium-emphasis">{{ t('multiplayer.placeholder') }}</div>
            </div>
            <div class="flex items-center gap-2">
              <v-chip label size="small">{{ peerItems.length }}</v-chip>
            </div>
          </div>

          <div v-if="peerItems.length" class="connection-list">
            <v-alert
              v-if="joinError"
              class="mb-3"
              density="compact"
              type="error"
              closable
              @click:close="joinError = ''"
            >
              {{ joinError }}
            </v-alert>
            <div v-for="peer in peerItems" :key="peer.key" class="connection-row">
              <PlayerAvatar
                v-if="peer.connection?.userInfo.avatar"
                :dimension="40"
                :src="peer.connection.userInfo.avatar"
              />
              <v-avatar v-else size="40" color="primary" variant="tonal">
                <v-icon size="20">{{
                  peer.member?.peerId === groupMasterPeerId ? 'home' : 'person'
                }}</v-icon>
              </v-avatar>
              <div class="min-w-0 flex-1">
                <div class="truncate font-weight-medium">
                  {{
                    peer.member?.displayName ||
                    peer.member?.accountId ||
                    peer.connection?.userInfo.name ||
                    peer.key
                  }}
                </div>
                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <v-chip
                    v-if="peer.member"
                    size="x-small"
                    label
                    :color="peer.member.peerId === groupMasterPeerId ? 'primary' : undefined"
                  >
                    <v-icon start>{{
                      peer.member.peerId === groupMasterPeerId ? 'home' : 'person'
                    }}</v-icon>
                    {{
                      peer.member.peerId === groupMasterPeerId
                        ? t('multiplayer.master')
                        : t('multiplayer.member')
                    }}
                  </v-chip>
                  <v-chip
                    v-if="
                      peer.connectionState &&
                      peer.connectionState !== 'connecting' &&
                      peer.connectionState !== 'new'
                    "
                    size="x-small"
                    label
                    :color="connectionStateColor(peer.connectionState)"
                  >
                    <v-icon start>signal_cellular_alt</v-icon>
                    {{ tConnectionStates[peer.connectionState] }}
                  </v-chip>
                  <v-chip
                    v-if="peer.connection?.selectedCandidate"
                    size="x-small"
                    label
                    :color="isRelay(peer.connection) ? 'warning' : 'success'"
                  >
                    {{
                      isRelay(peer.connection)
                        ? t('multiplayer.relayConnection')
                        : t('multiplayer.directConnection')
                    }}
                  </v-chip>
                  <span
                    v-if="peer.connection?.connectionState === 'connected'"
                    class="text-caption text-medium-emphasis"
                  >
                    {{ peer.connection.ping }}ms
                  </span>
                  <v-chip v-if="peer.lanServer" size="x-small" label color="success">
                    <v-icon start>sports_esports</v-icon>
                    {{ t('multiplayer.gameAvailable') }}
                  </v-chip>
                </div>
              </div>
              <v-progress-circular
                v-if="
                  !peer.connectionState ||
                  peer.connectionState === 'connecting' ||
                  peer.connectionState === 'new'
                "
                indeterminate
                :size="20"
                :width="2"
              />
              <v-btn
                v-if="peer.lanServer"
                color="primary"
                prepend-icon="login"
                size="small"
                variant="tonal"
                :disabled="!peer.connection?.sharing || isJoinedGameRunning(peer.connection?.id)"
                :loading="joiningSession === peer.connection?.id"
                @click="
                  peer.connection &&
                  joinPeerGame(peer.connection, peer.lanServer, peer.member?.accountId)
                "
              >
                {{ t('multiplayer.joinGame') }}
              </v-btn>
              <v-btn
                v-if="peer.connection && peer.connection.connectionState !== 'connected'"
                icon="edit"
                size="small"
                variant="text"
                @click="edit(peer.connection.id, peer.connection.initiator)"
              />
              <v-btn
                v-if="peer.connection"
                icon="link_off"
                size="small"
                variant="text"
                color="error"
                @click="showDelete(peer.connection.id)"
              />
            </div>
          </div>

          <Hint
            v-else
            class="connection-empty"
            icon="sports_kabaddi"
            :size="64"
            :text="t('multiplayer.placeholder')"
          />
          </section>
        </div>

        <section
          v-else-if="section === 'dedicated-servers' && showDedicatedServersTab"
          id="multiplayer-content"
          key="section-dedicated-servers"
          class="content-panel content-panel--canvas"
        >
          <MultiplayerDedicatedServers
            :ai-escalations-per-period="togetherOverview?.allowances?.aiEscalations?.perServicePerPeriod"
            :available-balance-minor="togetherOverview?.balance.available.amountMinor"
            @balance-changed="refreshTogether"
            @services-updated="dedicatedServices = $event"
            @open-billing="navigateSection('billing')"
          />
        </section>

        <section
          v-else-if="section === 'shared-profiles'"
          id="multiplayer-content"
          key="section-shared-profiles"
          class="content-panel content-panel--canvas"
        >
          <MultiplayerSharedProfiles />
        </section>

        <section
          v-else
          id="multiplayer-content"
          key="section-billing"
          class="content-panel content-panel--canvas"
        >
          <MultiplayerBilling
            class="multiplayer-billing !p-0"
            :overview="togetherOverview"
            :order="togetherOrder"
            :loading="togetherLoading"
            :error="togetherError"
            :dedicated-services="showDedicatedServersTab ? dedicatedServices : []"
            :show-dedicated-servers="showDedicatedServersTab"
            show-navigation
            @refresh="refreshTogether"
            @claim-trial="claimTogetherTrial"
            @top-up="createTogetherTopUp"
            @checkout-together="checkoutTogetherHome"
            @subscribe="subscribeTogether"
            @cancel="cancelTogether"
            @reactivate="reactivateTogether"
            @navigate="navigateSection($event)"
          />
        </section>
      </Transition>
    </div>

    <MultiplayerDialogInitiate embedded />
    <MultiplayerDialogReceive embedded />
    <v-dialog v-model="p2pSettingsOpen" max-width="640" scrollable>
      <v-card data-testid="multiplayer-p2p-settings-dialog">
        <v-card-item>
          <div class="flex items-start justify-between gap-3">
            <div>
              <div class="text-h6 font-weight-bold">{{ t('setting.name', 2) }}</div>
              <div class="text-body-2 text-medium-emphasis">
                {{ t('multiplayer.p2pSettingsSubtitle') }}
              </div>
            </div>
            <v-btn
              icon="close"
              variant="text"
              size="small"
              :aria-label="t('shared.close')"
              @click="p2pSettingsOpen = false"
            />
          </div>
        </v-card-item>
        <v-divider />
        <v-card-text class="pa-4">
          <div class="settings-list">
            <SettingItemSelect
              v-model="multiplayerTransport"
              :title="t('setting.multiplayerTransport')"
              :description="t('setting.multiplayerTransportDescription')"
              :items="multiplayerTransportItems"
            />
            <v-divider />
            <SettingItem
              :title="t('multiplayer.routerInfo')"
              :description="device ? `${device.friendlyName} (${device.modelName})` : '-'"
            >
              <template #action>
                <div class="flex items-center gap-2">
                  <v-chip v-if="device?.manufacturer" label variant="outlined">
                    <v-icon start>precision_manufacturing</v-icon>
                    {{ device.manufacturer }}
                  </v-chip>
                  <v-btn
                    v-if="device?.modelURL"
                    :aria-label="t('multiplayer.routerInfo')"
                    icon="open_in_new"
                    size="small"
                    variant="text"
                    @click="openRouter"
                  />
                  <v-btn
                    :aria-label="t('shared.refresh')"
                    icon="refresh"
                    size="small"
                    variant="text"
                    :loading="refreshingNatType"
                    @click="refreshNatType"
                  />
                </div>
              </template>
            </SettingItem>
            <v-divider />
            <SettingItem
              v-if="turnserverItems.length"
              :title="t('multiplayer.relayServiceAvailable')"
            >
              <template #action>
                <v-select
                  v-model="preferredTurnserver"
                  class="w-64"
                  variant="outlined"
                  density="compact"
                  hide-details
                  clearable
                  item-title="text"
                  :items="turnserverItems"
                />
              </template>
            </SettingItem>
            <v-divider v-if="turnserverItems.length" />
            <SettingItem
              :title="t('multiplayer.exposedPorts')"
              :description="t('multiplayer.exposedPortDescription')"
            >
              <template #action>
                <div class="flex items-center gap-2">
                  <v-text-field
                    v-model.number="forwardedPort"
                    class="w-28"
                    variant="outlined"
                    density="compact"
                    hide-details
                    type="number"
                  />
                  <v-btn
                    icon="add"
                    variant="tonal"
                    size="small"
                    @click="exposePort(forwardedPort, 0)"
                  />
                </div>
              </template>
            </SettingItem>
            <div v-for="port in exposedPorts" :key="port" class="port-row">
              <span>{{ port }}</span>
              <v-btn
                icon="delete"
                size="small"
                variant="text"
                color="error"
                @click="unexposePort(port)"
              />
            </div>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>
    <SimpleDialog
      v-model="deleteModel"
      :title="t('multiplayer.disconnected')"
      :persistent="false"
      :width="400"
      confirm-icon="link_off"
      :confirm="t('multiplayer.confirm')"
      @confirm="doDelete"
    >
      {{ t('multiplayer.disconnectDescription', { user: deletingName, id: deleting }) }}
    </SimpleDialog>
    <SimpleDialog
      v-model="updateInstanceModel"
      :title="t('multiplayer.updateSharedInstanceTitle')"
      :persistent="true"
      :width="440"
      color="primary"
      confirm-icon="sync"
      :confirm="t('multiplayer.updateSharedInstanceConfirm')"
      @confirm="confirmUpdateInstance"
      @cancel="cancelUpdateInstance"
    >
      {{
        t('multiplayer.updateSharedInstanceDescription', {
          instance: updatingInstance?.instanceName,
        })
      }}
    </SimpleDialog>
  </div>
</template>

<script lang="ts" setup>
import { useAiVisible } from '@/composables/aiVisibility'
import Hint from '@/components/Hint.vue'
import { useTutorial } from '@/composables/tutorial'
import PlayerAvatar from '@/components/PlayerAvatar.vue'
import SettingItem from '@/components/SettingItem.vue'
import SettingItemSelect from '@/components/SettingItemSelect.vue'
import SimpleDialog from '@/components/SimpleDialog.vue'
import { useService } from '@/composables'
import { useAgentSettings } from '@/composables/agent/settings'
import { useRendererCommandHost } from '@/composables/commandHost'
import { useDedicatedServersFeatureEnabled } from '@/composables/dedicatedServerBindings'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kInstances } from '@/composables/instances'
import { kPeerState } from '@/composables/peers'
import { useSettings } from '@/composables/setting'
import { formatDedicatedMoney, mapLocaleToWaffoLanguage } from '@/util/dedicatedRental'
import { openValidatedWaffoCheckout, useWaffoOrderPolling } from '@/composables/waffoOrderPolling'
import { getErrorMessage } from '@/util/error'
import { kAgent } from '@/composables/agent'
import { useAgentChatOpen } from '@/composables/agentChat'
import { createAiEscalationId } from '@/util/dedicatedDiagnostics'
import {
  formatP2pDiagnosticPrompt,
  type P2pQuickDiagnosticKind,
} from '@/util/multiplayerDiagnostics'
import { injection } from '@/util/inject'
import { generateBaseName, generateDistinctName } from '@/util/instanceName'
import {
  findInstanceManifestMatch,
  getPeerInstanceUpdateCandidate,
  getTogetherRecommendationAction,
  getVisibleRoomPeerMembers,
  hasLongConnectionProblem,
  isProblematicNatType,
  mergeRoomPeerConnections,
  shouldRecommendTogether,
  updateConnectionProblemSince,
} from '@/util/multiplayerTogether'
import { useEventListener, useIntervalFn, useLocalStorage } from '@vueuse/core'
import {
  BaseServiceKey,
  DedicatedRentalServiceKey,
  InstanceInstallServiceKey,
  InstanceManifestServiceKey,
  InstanceServiceKey,
  PeerServiceKey,
  XmclAccountServiceKey,
  type DedicatedRentalServiceRecord,
  type Peer,
  type XmclTogetherMoney,
  type XmclTogetherOrder,
  type XmclTogetherOverview,
} from '@xmcl/runtime-api'
import { useDialog, useSimpleDialog } from '../composables/dialog'
import MultiplayerBilling from './MultiplayerBilling.vue'
import MultiplayerDedicatedServers from './MultiplayerDedicatedServers.vue'
import MultiplayerDialogInitiate from './MultiplayerDialogInitiate.vue'
import MultiplayerDialogReceive from './MultiplayerDialogReceive.vue'
import MultiplayerSharedProfiles from './MultiplayerSharedProfiles.vue'

type MultiplayerSection =
  | 'connections'
  | 'dedicated-servers'
  | 'shared-profiles'
  | 'billing'

const aiVisible = useAiVisible()
const SECTION_ORDER: readonly MultiplayerSection[] = [
  'connections',
  'dedicated-servers',
  'shared-profiles',
  'billing',
]

const p2pSettingsOpen = ref(false)
const showDedicatedServersTab = useDedicatedServersFeatureEnabled()
const route = useRoute()
const router = useRouter()

function normalizeSectionToken(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/^#+/, '').toLowerCase()
}

function resolveSectionFromToken(value: unknown): MultiplayerSection | undefined {
  const token = normalizeSectionToken(value)
  if (!token) return undefined
  if (token === 'connections' || token === 'p2p') {
    return 'connections'
  }
  if ((token === 'dedicated-servers' || token === 'servers') && showDedicatedServersTab.value) {
    return 'dedicated-servers'
  }
  if (token === 'shared-profiles' || token === 'shared') {
    return 'shared-profiles'
  }
  if (token === 'billing') {
    return 'billing'
  }
  if (token === 'settings') {
    return 'connections'
  }
  return undefined
}

function resolveSectionFromRoute(): MultiplayerSection {
  return (
    resolveSectionFromToken(route.hash) ??
    resolveSectionFromToken(route.query.section ?? route.query.tab ?? route.query.target) ??
    'connections'
  )
}

const section = ref<MultiplayerSection>(resolveSectionFromRoute())
const sectionDirection = ref<'forward' | 'backward'>('forward')
const sectionTransitionName = computed(() =>
  sectionDirection.value === 'forward' ? 'together-section-up' : 'together-section-down',
)

function updateSectionDirection(prev: MultiplayerSection, next: MultiplayerSection) {
  const prevIdx = SECTION_ORDER.indexOf(prev)
  const nextIdx = SECTION_ORDER.indexOf(next)
  sectionDirection.value = nextIdx >= prevIdx ? 'forward' : 'backward'
}

function navigateSection(next: MultiplayerSection) {
  if (next === 'dedicated-servers' && !showDedicatedServersTab.value) {
    return
  }
  if (section.value !== next) {
    updateSectionDirection(section.value, next)
    section.value = next
  }
  const targetHash = `#${next}`
  if (
    route.hash !== targetHash ||
    route.query.section !== undefined ||
    route.query.tab !== undefined ||
    route.query.target !== undefined
  ) {
    const nextQuery = { ...route.query }
    delete nextQuery.section
    delete nextQuery.tab
    delete nextQuery.target
    void router.push({
      path: route.path,
      query: nextQuery,
      hash: targetHash,
    })
  }
}

if (
  normalizeSectionToken(route.hash) === 'settings' ||
  normalizeSectionToken(route.query.section ?? route.query.tab ?? route.query.target) === 'settings'
) {
  p2pSettingsOpen.value = true
}

// Keep URL hash in sync when landing on /multiplayer without a hash (replace so back button stays clean)
onMounted(() => {
  const expectedHash = `#${section.value}`
  if (route.hash !== expectedHash) {
    const nextQuery = { ...route.query }
    delete nextQuery.section
    delete nextQuery.tab
    delete nextQuery.target
    void router.replace({
      path: route.path,
      query: nextQuery,
      hash: expectedHash,
    })
  }
})

watch(
  () => [route.hash, route.query.section, route.query.tab, route.query.target] as const,
  ([hash, querySection, queryTab, queryTarget]) => {
    const next = resolveSectionFromRoute()
    if (next !== section.value) {
      updateSectionDirection(section.value, next)
      section.value = next
    }
    if (
      normalizeSectionToken(hash) === 'settings' ||
      normalizeSectionToken(querySection ?? queryTab ?? queryTarget) === 'settings'
    ) {
      p2pSettingsOpen.value = true
    }
  },
)
const { t, locale } = useI18n()
const { handleUrl } = useService(BaseServiceKey)
const togetherService = useService(XmclAccountServiceKey)
const peerService = useService(PeerServiceKey)
const agent = injection(kAgent)
const p2pAgentSettings = useAgentSettings()
const { open: openAgentChat } = useAgentChatOpen()
const diagnosingP2pKind = ref<P2pQuickDiagnosticKind | undefined>()

async function runP2pQuickDiagnostic(kind: P2pQuickDiagnosticKind) {
  if (diagnosingP2pKind.value) return
  diagnosingP2pKind.value = kind
  try {
    const livePeerState = await peerService.getPeerState().catch(() => undefined)
    const prompt = formatP2pDiagnosticPrompt({
      kind,
      peerState: livePeerState,
      turnAllowance: togetherOverview.value?.allowances?.turnEgressBytes,
      hasActiveTogetherHome: hasTogetherHome.value,
    })
    const escalationId = createAiEscalationId()
    await p2pAgentSettings.ready
    if (!agent.available.value) {
      await p2pAgentSettings.refreshStatus().catch(() => undefined)
    }
    if (!agent.available.value) {
      openAgentChat({ prompt, kind: 'common' })
      return
    }
    openAgentChat({ kind: 'common' })
    if (!agent.running.value) {
      void agent.send(prompt, { escalationId }).catch(() => undefined)
    }
  } finally {
    diagnosingP2pKind.value = undefined
  }
}
const dedicatedRentalService = useService(DedicatedRentalServiceKey)
const dedicatedServices = shallowRef<DedicatedRentalServiceRecord[]>([])
async function refreshDedicatedServices() {
  if (!showDedicatedServersTab.value) return
  try {
    dedicatedServices.value = await dedicatedRentalService.listDedicatedRentalServices()
  } catch {
    // Non-fatal: dedicated servers tab itself surfaces auth/load errors.
  }
}
const activeDedicatedServers = computed(() =>
  dedicatedServices.value.filter((s) => s.status === 'active'),
)
const runningDedicatedServers = computed(() =>
  activeDedicatedServers.value.filter((s) => {
    const stage = s.activeAllocation?.stage
    return stage === 'ready' || stage === 'enrolled' || stage === 'creating' || stage === 'bootstrapping'
  }),
)
const runningDedicatedServersCount = computed(() => runningDedicatedServers.value.length)
const formattedDedicatedMonthlyBase = computed(() => {
  const list = activeDedicatedServers.value
  if (!list.length) return ''
  const currency = list[0].offer.currency || 'USD'
  const totalMinor = list.reduce((sum, s) => sum + (s.offer.monthlyBaseMinor || 0), 0)
  return formatDedicatedMoney(currency, totalMinor, locale.value)
})
const runningDedicatedHourlyCost = computed(() => {
  const list = runningDedicatedServers.value
  if (!list.length) return ''
  const currency = list[0].offer.currency || 'USD'
  const totalMinor = list.reduce((sum, s) => sum + (s.offer.hourlyMinor || 0), 0)
  return formatDedicatedMoney(currency, totalMinor, locale.value)
})
function formatTogetherMoney(money: XmclTogetherMoney) {
  return formatDedicatedMoney(money.currency, money.amountMinor, locale.value)
}
const { show: showInitiate } = useDialog('peer-initiate')
const { show: showReceive } = useDialog('peer-receive')
const { show: showShareInstance } = useDialog('share-instance')
const { multiplayerTransport } = useSettings()
const { instances } = injection(kInstances)
const { isRunning, launch } = injection(kInstanceLaunchCoordinator)
const commandHost = useRendererCommandHost()
const { createInstance, editInstance } = useService(InstanceServiceKey)
const { installInstanceFiles } = useService(InstanceInstallServiceKey)
const { getInstanceManifest } = useService(InstanceManifestServiceKey)
const multiplayerTransportItems = [
  { text: 'WebRTC', value: 'webrtc' },
  { text: 'node-datachannel', value: 'node-datachannel' },
]

const {
  exposedPorts,
  exposePort,
  unexposePort,
  otherExposedPorts,
  connections,
  turnservers,
  group,
  groupRole,
  groupSelfPeerId,
  groupMembers,
  groupStatus,
  groupState,
  groupMasterPeerId,
  createGroup,
  joinGroup,
  leaveGroup,
  drop,
  ips,
  device,
  natType,
  refreshingNatType,
  refreshNatType,
  refreshIceServers,
  runningClientInstances,
  error: groupError,
} = injection(kPeerState)

const groupId = ref(group.value || '')
const copied = ref(false)
const hideIp = ref(true)
const forwardedPort = ref(0)
const preferredTurnserver = useLocalStorage('peerPreferredTurn', '', { writeDefaults: false })
const joiningGroup = ref(false)
const joiningSession = ref('')
const joinedInstancePaths = reactive<Record<string, string>>({})
const isJoinedGameRunning = (connectionId?: string) =>
  !!connectionId &&
  !!joinedInstancePaths[connectionId] &&
  (isRunning(joinedInstancePaths[connectionId]) ||
    runningClientInstances.value.includes(joinedInstancePaths[connectionId]))
const joinError = ref('')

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
      connectionState: connection?.connectionState,
      lanServer: connection
        ? otherExposedPorts.value.find(({ session }) => session === connection.id)
        : undefined,
    }
  })
})

const connectionProblemSince = reactive(new Map<string, number>())
const connectionClock = ref(Date.now())
useIntervalFn(() => {
  connectionClock.value = Date.now()
}, 1_000)
watchEffect(() => {
  const now = Date.now()
  if (groupRole.value !== 'master' || groupState.value !== 'connected') {
    connectionProblemSince.clear()
    return
  }
  updateConnectionProblemSince(
    connectionProblemSince,
    groupMembers.value
      .filter((member) => member.peerId !== groupSelfPeerId.value)
      .map((member) => ({
        member,
        connectionState: connections.value.find(
          (connection) => connection.remoteId === member.peerId,
        )?.connectionState,
      })),
    now,
  )
})
const hasProblematicNat = computed(() => isProblematicNatType(natType.value))
const hasLongRoomConnectionProblem = computed(
  () =>
    groupRole.value === 'master' &&
    hasLongConnectionProblem(connectionProblemSince, connectionClock.value),
)

watch(
  group,
  (value) => {
    if (value) groupId.value = value
  },
  { immediate: true },
)

const natIcons = computed(() => ({
  Blocked: '⛔',
  'Open Internet': '🌐',
  'Full Cone': '🍦',
  'Restrict NAT': '⭕',
  'Restrict Port NAT': '🛑',
  'Symmetric UDP Firewall': '🧱',
  'Symmetric NAT': '↔️',
  Unknown: '❓',
}))
const tNatType = computed(() => ({
  'Open Internet': t('natType.openInternet'),
  'Full Cone': t('natType.fullCone'),
  'Restrict NAT': t('natType.restrictNat'),
  'Restrict Port NAT': t('natType.restrictPortNat'),
  'Symmetric UDP Firewall': t('natType.symmetricUDPFirewall'),
  'Symmetric NAT': t('natType.symmetricNat'),
  Blocked: t('natType.blocked'),
  Unknown: t('natType.unknown'),
}))
const tGroupState = computed(() => ({
  connected: t('peerGroupState.connected'),
  connecting: t('peerGroupState.connecting'),
  closed: t('peerGroupState.closed'),
  closing: t('peerGroupState.closing'),
}))
const tConnectionStates = computed(() => ({
  closed: t('peerConnectionState.closed'),
  connected: t('peerConnectionState.connected'),
  connecting: t('peerConnectionState.connecting'),
  disconnected: t('peerConnectionState.disconnected'),
  failed: t('peerConnectionState.failed'),
  new: t('peerConnectionState.new'),
}))
const stateToColor: Record<string, string> = {
  connected: 'success',
  connecting: 'primary',
  disconnected: 'error',
  failed: 'error',
  closed: 'secondary',
}
const connectionStateColor = (state: Peer['connectionState']) => stateToColor[state]
const isRelay = (connection: (typeof connections.value)[number]) =>
  connection.selectedCandidate?.local.type === 'relay' ||
  connection.selectedCandidate?.remote.type === 'relay'

async function joinPeerGame(connection: Peer, server: { port: number }, accountId?: string) {
  if (!connection.sharing || joiningSession.value) return
  joiningSession.value = connection.id
  joinError.value = ''
  try {
    const manifest = connection.sharing
    const upstream = {
      type: 'peer' as const,
      id: accountId || '',
      ...(accountId ? { accountId } : {}),
      ...(manifest.fingerprint ? { fingerprint: manifest.fingerprint } : {}),
    }
    const matchedInstance = await findInstanceManifestMatch(
      instances.value,
      manifest,
      accountId,
      (candidate) => getInstanceManifest({ path: candidate.path }),
    )
    let instancePath = matchedInstance?.path
    if (matchedInstance) {
      if (
        matchedInstance.upstream?.type === 'peer' &&
        (!matchedInstance.upstream.accountId || matchedInstance.upstream.accountId === accountId) &&
        (matchedInstance.upstream.accountId !== upstream.accountId ||
          matchedInstance.upstream.fingerprint !== upstream.fingerprint)
      ) {
        await editInstance({ instancePath: matchedInstance.path, upstream })
      }
    }
    if (!instancePath) {
      const updateCandidate = getPeerInstanceUpdateCandidate(instances.value, manifest, accountId)
      if (updateCandidate) {
        const confirmed = await requestInstanceUpdate(updateCandidate.name)
        if (!confirmed) return
        await installInstanceFiles({
          path: updateCandidate.path,
          files: JSON.parse(JSON.stringify(manifest.files)),
          upstream,
        })
        await editInstance({ instancePath: updateCandidate.path, upstream })
        instancePath = updateCandidate.path
      }
    }
    if (!instancePath) {
      const name = generateDistinctName(
        manifest.name || generateBaseName(manifest.runtime),
        instances.value.map((instance) => instance.name),
      )
      instancePath = await createInstance({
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
        path: instancePath,
        files: JSON.parse(JSON.stringify(manifest.files)),
        upstream,
      })
    }
    joinedInstancePaths[connection.id] = instancePath
    const pid = await launch(instancePath, () =>
      commandHost.dispatch('instance.launch', {
        instance: instancePath,
        server: { host: '127.0.0.1', port: server.port },
      }),
    )
    if (typeof pid !== 'number') delete joinedInstancePaths[connection.id]
  } catch (error) {
    delete joinedInstancePaths[connection.id]
    joinError.value = getErrorMessage(error)
  } finally {
    joiningSession.value = ''
  }
}

async function onJoin() {
  if (joiningGroup.value) return
  joiningGroup.value = true
  try {
    if (group.value) {
      await leaveGroup()
    } else {
      const roomId = groupId.value.trim()
      if (roomId) await joinGroup(roomId)
      else await createGroup()
    }
  } finally {
    joiningGroup.value = false
  }
}
function copyGroup() {
  if (!groupId.value) return
  windowController.writeClipboard(groupId.value)
  copied.value = true
  setTimeout(() => {
    copied.value = false
  }, 3_000)
}
function edit(id: string, initiator: boolean) {
  if (initiator) showInitiate(id)
  else showReceive(id)
}
function onDrop(event: DragEvent) {
  const url = event.dataTransfer?.getData('xmcl/url')
  if (url) handleUrl(url)
}
function openRouter() {
  if (device.value?.modelURL) open(device.value.modelURL, '_blank')
}

const {
  show: showDelete,
  target: deleting,
  confirm: doDelete,
  model: deleteModel,
} = useSimpleDialog<string>((id) => {
  if (id) drop(id)
})
const deletingName = computed(
  () => connections.value.find((connection) => connection.id === deleting.value)?.userInfo.name,
)

type InstanceUpdateConfirmation = {
  instanceName: string
}
let resolveInstanceUpdate: ((confirmed: boolean) => void) | undefined
const {
  show: showUpdateInstance,
  target: updatingInstance,
  confirm: confirmUpdateInstance,
  cancel: cancelUpdateInstance,
  model: updateInstanceModel,
} = useSimpleDialog<InstanceUpdateConfirmation>(
  () => {
    resolveInstanceUpdate?.(true)
    resolveInstanceUpdate = undefined
  },
  () => {
    resolveInstanceUpdate?.(false)
    resolveInstanceUpdate = undefined
  },
)
function requestInstanceUpdate(instanceName: string) {
  return new Promise<boolean>((resolve) => {
    resolveInstanceUpdate?.(false)
    resolveInstanceUpdate = resolve
    showUpdateInstance({ instanceName })
  })
}
onScopeDispose(() => {
  resolveInstanceUpdate?.(false)
  resolveInstanceUpdate = undefined
})

const togetherOverview = shallowRef<XmclTogetherOverview>()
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
        await refreshIceServers()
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
const agentSettings = useAgentSettings()

function claimTogetherTrial() {
  return runTogether(async () => {
    await togetherService.claimTogetherTrial()
    togetherOverview.value = await togetherService.getTogetherOverview()
    await refreshIceServers()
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
    await refreshIceServers()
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
    await refreshIceServers()
    void agentSettings.refreshStatus().catch(() => {})
  })
}
const togetherRecommendationAction = computed(() =>
  getTogetherRecommendationAction(togetherOverview.value?.trial.status),
)
const showTogetherRecommendation = computed(() =>
  shouldRecommendTogether({
    problematicNat: hasProblematicNat.value,
    isMaster: groupRole.value === 'master',
    longConnectionProblem: hasLongRoomConnectionProblem.value,
    trialStatus: togetherOverview.value?.trial.status,
    subscriptionStatus: togetherOverview.value?.subscription?.status,
  }),
)
function onTogetherAction() {
  if (togetherRecommendationAction.value === 'try') {
    void claimTogetherTrial()
  } else {
    navigateSection('billing')
  }
}
onMounted(() => {
  void refreshTogether()
  void refreshNatType()
  void refreshDedicatedServices()
})
watch(section, (next) => {
  if (next === 'billing' || next === 'dedicated-servers') {
    void refreshDedicatedServices()
  }
})

const relayAllowance = computed(() =>
  togetherOverview.value?.subscription?.status === 'active'
    ? togetherOverview.value.allowances.turnEgressBytes
    : undefined,
)
const hasTogetherHome = computed(() => togetherOverview.value?.subscription?.status === 'active')
const turnserverItems = computed(() =>
  Object.entries(turnservers.value).map(([value, text]) => ({ value, text })),
)
function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index =
    bytes > 0 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1000)), units.length - 1) : 0
  return `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(bytes / 1000 ** index)} ${units[index]}`
}

useTutorial(
  computed(() => [
    {
      element: '#multiplayer-rail',
      popover: {
        title: t('tutorial.multiplayer.railTitle'),
        description: t('tutorial.multiplayer.railDescription'),
      },
    },
    {
      element: '#multiplayer-join',
      popover: {
        title: t('tutorial.multiplayer.groupTitle'),
        description: t('tutorial.multiplayer.groupDescription'),
      },
    },
    {
      element: '#multiplayer-content',
      popover: {
        title: t('tutorial.multiplayer.contentTitle'),
        description: t('tutorial.multiplayer.contentDescription'),
      },
    },
  ]),
)
</script>

<style scoped>
.multiplayer-desktop {
  --workspace-side-panel-width: 280px;
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  overflow: hidden;
}

.multiplayer-rail-container {
  min-height: 0;
  padding: 12px;
}

.desktop-rail {
  display: flex;
  min-height: 0;
  flex-direction: column;
  justify-content: space-between;
  padding: 18px 12px 14px;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
  border-radius: var(--card-subsection-radius, 12px);
}

.rail-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px 6px;
}

.rail-nav {
  padding: 0;
}

.rail-network,
.rail-context {
  padding: 14px 10px 4px;
  border-top: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.rail-stat-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rail-stat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.rail-trial {
  padding: 10px;
  border: 1px solid rgba(var(--v-theme-primary), 0.25);
  border-radius: 6px;
  background: rgba(var(--v-theme-primary), 0.06);
}

.rail-network-row {
  min-height: 34px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), 0.035);
}

.rail-router {
  appearance: none;
  display: flex;
  width: 100%;
  min-width: 0;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.rail-router:hover:not(:disabled),
.rail-router:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.rail-router:disabled {
  cursor: default;
}

.rail-ip {
  appearance: none;
  display: flex;
  width: 100%;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.rail-ip:hover,
.rail-ip:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.rail-ip:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}

.rail-relay {
  padding: 9px 10px;
  border: 1px solid rgba(var(--v-theme-success), 0.28);
  border-radius: 6px;
  background: rgba(var(--v-theme-success), 0.08);
}

.rail-support {
  padding: 9px 10px;
  border-left: 2px solid rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.06);
}

.desktop-main {
  display: grid;
  min-width: 0;
  min-height: 0;
  grid-template-rows: minmax(0, 1fr);
  padding: 12px 12px 12px 0;
  overflow: hidden;
}

.desktop-section {
  display: grid;
  min-width: 0;
  min-height: 0;
  height: 100%;
  gap: 12px;
}

.desktop-section--connections {
  grid-template-rows: auto minmax(0, 1fr);
}

/* Smooth directional transitions when switching Together sidebar tabs */
.together-section-up-enter-active,
.together-section-up-leave-active,
.together-section-down-enter-active,
.together-section-down-leave-active {
  transition: opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
  will-change: opacity, transform;
}

.together-section-up-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.together-section-up-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

.together-section-down-enter-from {
  opacity: 0;
  transform: translateY(-10px);
}

.together-section-down-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

.together-rail-fade-enter-active,
.together-rail-fade-leave-active {
  transition: opacity 0.16s ease, transform 0.18s ease;
}

.together-rail-fade-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.together-rail-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .together-section-up-enter-active,
  .together-section-up-leave-active,
  .together-section-down-enter-active,
  .together-section-down-leave-active,
  .together-rail-fade-enter-active,
  .together-rail-fade-leave-active {
    transition: opacity 0.1s ease;
  }

  .together-section-up-enter-from,
  .together-section-up-leave-to,
  .together-section-down-enter-from,
  .together-section-down-leave-to,
  .together-rail-fade-enter-from,
  .together-rail-fade-leave-to {
    transform: none;
  }
}

.join-panel,
.content-panel {
  min-width: 0;
  padding: 18px 20px;
  border: var(--card-subsection-border, 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08)));
  border-radius: var(--card-subsection-radius, 12px);
  background: var(--color-card-bg, var(--surface-bg));
  -webkit-backdrop-filter: blur(var(--blur-card, var(--surface-blur)));
  backdrop-filter: blur(var(--blur-card, var(--surface-blur)));
}

.join-heading,
.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.join-heading {
  flex-wrap: wrap;
}

.join-heading > div:first-child {
  min-width: 0;
  flex: 1 1 230px;
}

.join-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
}

.join-controls > .v-input {
  min-width: 0;
  flex: 1 1 220px;
}

.content-panel {
  min-height: 0;
  height: 100%;
  padding: 20px;
  overflow: auto;
}

.content-panel--canvas {
  padding: 24px 28px;
}

.multiplayer-billing :deep(h2) {
  margin: 0;
}

.content-panel--connections {
  display: flex;
  flex-direction: column;
}

.connection-list {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}
.connection-row,
.port-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
  padding: 11px 12px;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
  border-radius: var(--card-item-radius, 10px);
  background: rgba(var(--v-theme-on-surface), 0.025);
}

.connection-empty {
  height: auto;
  min-height: 150px;
  flex: 1 0 150px;
  margin-top: 16px;
}

.settings-list {
  margin-top: 14px;
}

.port-row {
  margin: 6px 16px;
  justify-content: space-between;
}

@media (max-width: 920px) {
  .multiplayer-desktop {
    --workspace-side-panel-width: 220px;
  }

  .join-panel,
  .content-panel {
    padding: 12px 14px;
  }

  .content-panel {
    padding: 14px;
  }

  .rail-brand .text-caption {
    display: none;
  }
}

@media (max-height: 520px) {
  .desktop-main--connections {
    grid-template-rows: minmax(0, auto) minmax(0, 1fr);
  }

  .desktop-rail {
    padding-top: 10px;
  }

  .rail-brand {
    padding-bottom: 8px;
  }

  .rail-network .rail-router,
  .rail-network .rail-ip,
  .rail-network .rail-relay {
    display: none;
  }

  .join-panel {
    min-height: 0;
    overflow: auto;
    padding-top: 10px;
    padding-bottom: 10px;
  }

  .join-heading .text-body-2 {
    display: none;
  }

  .join-controls {
    margin-top: 8px;
  }
}
</style>
