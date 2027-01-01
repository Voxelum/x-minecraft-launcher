<template>
  <SettingCard v-if="cancelledService && !requiresSignIn" class="base-setting-card--wide">
    <div>{{ cancelledService.name }} · {{ stageLabel(cancelledService) }}</div>
    <template v-if="cancelledService.canonical && hasDownloadableRentalWorld(cancelledService)">
      <span class="text-sm mr-2">{{ t('dedicatedServer.restorePoint', { time: formatDateTime(cancelledService.canonical.committedAt) }) }}</span>
      <v-btn size="small" prepend-icon="download" :loading="downloading" @click="downloadWorld(cancelledService)">
        {{ t('dedicatedServer.downloadWorld') }}
      </v-btn>
    </template>
    <v-alert v-if="hasRecoveryCopy(cancelledService)" type="warning" variant="tonal" density="compact">
      <div class="mb-2">{{ t('dedicatedServer.recoveryCopyWarning') }}</div>
      <v-btn size="small" prepend-icon="download" :loading="downloading" @click="downloadWorld(cancelledService, 'recovery')">
        {{ t('dedicatedServer.downloadRecovery') }}
      </v-btn>
    </v-alert>
  </SettingCard>
  <!-- Loading state -->
  <SettingCard
    v-if="loading && !services.length && !offers.length && !requiresSignIn"
    class="base-setting-card--wide"
    data-testid="base-setting-server-together"
  >
    <div class="flex items-center gap-3 py-4">
      <v-progress-circular indeterminate size="20" width="2" color="primary" />
      <span class="text-sm opacity-70">{{ t('shared.loading') }}</span>
    </div>
  </SettingCard>

  <!-- Sign-in prompt -->
  <SettingCard
    v-else-if="requiresSignIn"
    class="base-setting-card--wide"
    data-testid="base-setting-server-together"
  >
    <div
      class="flex flex-wrap items-center justify-between gap-3 py-1"
      data-testid="together-server-signin-card"
    >
      <div class="min-w-0 flex-1">
        <div class="text-base font-semibold">{{ t('dedicatedServer.signInTitle') }}</div>
        <div class="mt-1 text-sm opacity-75">
          {{ t('dedicatedServer.signInRequired') }}
        </div>
      </div>
      <v-btn
        color="primary"
        prepend-icon="login"
        @click="goToTogetherServers"
      >
        {{ t('dedicatedServer.goToTogether') }}
      </v-btn>
    </div>
  </SettingCard>

  <!-- Bound server: multi-card dashboard -->
  <template v-else-if="activeService">
    <!-- 1. Hero Status & Connection Card -->
    <SettingCard
      class="base-setting-card--wide together-hero-card"
      :class="`together-hero-card--${stageTone}`"
      data-testid="base-setting-server-together"
    >
      <div class="flex flex-col gap-4" data-testid="together-server-bound-card">
        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          density="compact"
          closable
          @click:close="errorMessage = undefined"
        >
          {{ errorMessage }}
        </v-alert>

        <!-- Header row: server identity + status + overflow menu -->
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="status-dot"
                :class="`status-dot--${stageTone}`"
                aria-hidden="true"
              />
              <h3 class="text-xl font-semibold leading-tight truncate">
                {{ activeService.name }}
              </h3>
              <v-chip
                size="small"
                :color="stageColor(activeService)"
                variant="tonal"
                data-testid="together-server-stage-chip"
              >
                <v-progress-circular
                  v-if="isTransitional(activeService)"
                  indeterminate
                  size="12"
                  width="2"
                  class="mr-1.5"
                />
                <v-icon v-else start size="small">{{ stageIcon(activeService) }}</v-icon>
                {{ stageLabel(activeService) }}
              </v-chip>
              <v-chip size="x-small" variant="outlined" prepend-icon="location_on">
                {{ regionLabel(activeService) }}
              </v-chip>
              <v-chip size="x-small" variant="tonal">
                {{ t('dedicatedServer.generation', { count: activeService.generation }) }}
              </v-chip>
            </div>
            <p class="mt-1.5 text-sm opacity-75">
              {{ stageHint(activeService) }}
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <v-btn
              :aria-label="t('shared.refresh')"
              icon="refresh"
              size="small"
              variant="text"
              :loading="loading"
              @click="refresh"
            />
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="open_in_new"
              @click="goToTogetherServers"
            >
              {{ t('dedicatedServer.manageInTogether') }}
            </v-btn>
            <v-menu location="bottom end">
              <template #activator="{ props: menuProps }">
                <v-btn
                  v-bind="menuProps"
                  icon="more_vert"
                  size="small"
                  variant="text"
                  :aria-label="t('dedicatedServer.moreActions')"
                  data-testid="together-server-more-btn"
                />
              </template>
              <v-list density="compact">
                <v-list-item
                  prepend-icon="link_off"
                  data-testid="together-server-unbind-btn"
                  @click="unbindActiveServer"
                >
                  <v-list-item-title>{{ t('dedicatedServer.unbindInstance') }}</v-list-item-title>
                </v-list-item>
              </v-list>
            </v-menu>
          </div>
        </div>

        <!-- Transitional Stepper (startup / shutdown progress) -->
        <div
          v-if="progressSteps.length"
          class="progress-stepper rounded-xl p-3.5"
          data-testid="together-server-progress-stepper"
        >
          <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-semibold opacity-85">
              {{ isStoppingPhase ? t('dedicatedServer.progressStoppingTitle') : t('dedicatedServer.progressStartingTitle') }}
            </span>
            <span v-if="elapsedPhaseLabel" class="font-mono opacity-70">
              {{ t('dedicatedServer.elapsedLabel', { time: elapsedPhaseLabel }) }}
            </span>
          </div>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div
              v-for="(step, idx) in progressSteps"
              :key="step.key"
              class="progress-step rounded-lg px-2.5 py-2"
              :class="`progress-step--${step.state}`"
            >
              <div class="flex items-center gap-1.5 text-xs font-medium">
                <v-progress-circular
                  v-if="step.state === 'active'"
                  indeterminate
                  size="12"
                  width="2"
                  color="primary"
                />
                <v-icon
                  v-else-if="step.state === 'done'"
                  size="14"
                  color="success"
                >
                  check_circle
                </v-icon>
                <span v-else class="progress-step__index">{{ idx + 1 }}</span>
                <span class="truncate">{{ step.label }}</span>
              </div>
              <div v-if="step.sub" class="mt-0.5 text-[11px] opacity-60 truncate">
                {{ step.sub }}
              </div>
            </div>
          </div>
        </div>

        <!-- Low-Balance Grace Period Alert -->
        <v-alert
          v-if="activeGraceCountdown"
          type="warning"
          variant="tonal"
          density="compact"
          data-testid="together-server-grace-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-medium">
              {{ t('dedicatedServer.gracePeriodBanner', { countdown: activeGraceCountdown }) }}
            </span>
            <div class="flex flex-wrap items-center gap-1.5">
              <v-btn
                size="x-small"
                color="warning"
                variant="flat"
                prepend-icon="payments"
                @click="goToTogetherBilling"
              >
                {{ t('multiplayer.addFunds') }}
              </v-btn>
              <v-btn
                size="x-small"
                variant="tonal"
                prepend-icon="share"
                @click="fundingShareDialogOpen = true"
              >
                {{ t('dedicatedServer.copyChipInLink') }}
              </v-btn>
            </div>
          </div>
        </v-alert>

        <!-- Past Due Recovery Alert -->
        <v-alert
          v-if="activeService.status === 'past_due'"
          type="error"
          variant="tonal"
          density="compact"
          data-testid="together-server-past-due-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-medium">
              {{ t('dedicatedServer.pastDueBanner') }}
            </span>
            <v-btn
              size="x-small"
              color="error"
              variant="flat"
              prepend-icon="payments"
              @click="goToTogetherBilling"
            >
              {{ t('multiplayer.addFunds') }}
            </v-btn>
          </div>
        </v-alert>

        <!-- Friend Pool Summary & Chip-In Share -->
        <div
          v-if="activeService.funding"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5 address-panel"
          data-testid="together-server-friend-pool"
        >
          <div class="text-xs">
            <span class="opacity-70">{{ t('dedicatedServer.friendPoolLabel') }}:</span>
            <span class="ml-1.5 font-semibold text-success">
              {{
                formatDedicatedMoney(
                  activeService.funding.currency || activeService.offer.currency,
                  activeService.funding.poolAvailableMinor,
                  locale,
                )
              }}
            </span>
            <span class="ml-1 opacity-70">
              (~{{ formatEstimatedHours(activeService.funding.estimatedHoursFromPool) }} {{ t('dedicatedServer.hoursShort') }})
            </span>
          </div>
          <v-btn
            size="x-small"
            variant="tonal"
            color="primary"
            prepend-icon="share"
            data-testid="together-server-chip-in-btn"
            @click="fundingShareDialogOpen = true"
          >
            {{ t('dedicatedServer.shareChipInLink') }}
          </v-btn>
        </div>

        <!-- Connection Address & Direct Join Bar -->
        <div class="address-panel rounded-xl px-4 py-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 text-xs font-medium opacity-70">
              <v-icon size="15" color="primary">public</v-icon>
              <span>{{ t('dedicatedServer.connectionAddressLabel') }}</span>
            </div>
            <div class="flex items-center gap-1">
              <v-btn
                v-if="isReady && activeService.activeAllocation?.ip && activeService.hostname"
                size="x-small"
                variant="text"
                @click="showBackupIp = !showBackupIp"
              >
                {{ showBackupIp ? t('dedicatedServer.hideDirectIp') : t('dedicatedServer.showDirectIp') }}
              </v-btn>
              <v-btn
                v-if="!editingSubdomain"
                size="x-small"
                variant="text"
                prepend-icon="edit"
                data-testid="together-server-edit-subdomain-btn"
                @click="startEditSubdomain(activeService)"
              >
                {{ activeService.hostname ? t('dedicatedServer.subdomainEdit') : t('dedicatedServer.subdomainSet') }}
              </v-btn>
            </div>
          </div>

          <div
            v-if="editingSubdomain"
            class="mt-2.5 flex max-w-lg flex-wrap items-center gap-2"
          >
            <v-text-field
              v-model="editingSubdomainValue"
              density="compact"
              hide-details
              variant="outlined"
              maxlength="32"
              :suffix="`.${dnsBaseDomain}`"
              :placeholder="t('dedicatedServer.subdomainPlaceholder')"
              :disabled="savingSubdomain"
              data-testid="together-server-subdomain-input"
              @keyup.enter="saveSubdomain(activeService)"
            />
            <v-btn
              size="small"
              color="primary"
              :loading="savingSubdomain"
              data-testid="together-server-subdomain-save"
              @click="saveSubdomain(activeService)"
            >
              {{ t('dedicatedServer.subdomainSave') }}
            </v-btn>
            <v-btn
              size="small"
              variant="text"
              :disabled="savingSubdomain"
              @click="cancelEditSubdomain"
            >
              {{ t('dedicatedServer.subdomainCancel') }}
            </v-btn>
          </div>

          <div v-else class="mt-2 flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2.5 min-w-0">
              <AppCopyChip
                v-if="primaryAddress(activeService)"
                :value="primaryAddress(activeService)"
                large
                label
              />
              <span v-else class="text-xs opacity-60">
                {{ t('dedicatedServer.addressPendingHint') }}
              </span>
              <div
                v-if="isReady && activeService.activeAllocation?.ip && (!activeService.hostname || showBackupIp)"
                class="flex items-center gap-1.5 text-xs opacity-75"
              >
                <span class="opacity-70">{{ t('dedicatedServer.directIpShort') }}</span>
                <AppCopyChip :value="rawIpAddress(activeService)" label />
              </div>
            </div>

            <!-- Player join actions -->
            <div v-if="primaryAddress(activeService)" class="flex shrink-0 flex-wrap items-center gap-2">
              <v-btn
                size="small"
                variant="tonal"
                :color="isAddressInServersDat ? 'success' : undefined"
                :prepend-icon="isAddressInServersDat ? 'check' : 'playlist_add'"
                :loading="addingToServerList"
                :disabled="isAddressInServersDat"
                data-testid="together-server-add-to-list-btn"
                @click="addToServersList"
              >
                {{ isAddressInServersDat ? t('dedicatedServer.inServersList') : t('dedicatedServer.addToServersList') }}
              </v-btn>
              <v-btn
                v-if="isReady"
                size="small"
                color="success"
                variant="flat"
                prepend-icon="sports_esports"
                data-testid="together-server-play-join-btn"
                @click="playAndJoinServer"
              >
                {{ t('dedicatedServer.playAndJoin') }}
              </v-btn>
            </div>
          </div>
        </div>

        <!-- Live Metrics Row -->
        <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4" data-testid="together-server-metrics">
          <div class="metric-tile rounded-xl px-3 py-2.5">
            <div class="flex items-center gap-1.5 text-[11px] opacity-65">
              <v-icon size="14" color="primary">memory</v-icon>
              <span>{{ t('dedicatedServer.metricPlan') }}</span>
            </div>
            <div class="mt-1 text-sm font-semibold">
              {{ activeService.offer.vcpu }} vCPU · {{ activeService.offer.memoryGiB }} GiB
            </div>
            <div v-if="isDedicatedOfferHourly(activeService.offer)" class="text-[11px] opacity-60">
              {{ formatMoney(activeService.offer.currency, activeService.offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}
            </div>
          </div>

          <div class="metric-tile rounded-xl px-3 py-2.5">
            <div class="flex items-center gap-1.5 text-[11px] opacity-65">
              <v-icon size="14" :color="onlineCount > 0 ? 'success' : 'primary'">group</v-icon>
              <span>{{ t('dedicatedServer.metricPlayers') }}</span>
            </div>
            <div class="mt-1 text-sm font-semibold">
              <template v-if="isReady">
                {{ onlineCount }} / {{ configuredMaxPlayers }}
              </template>
              <template v-else>—</template>
            </div>
            <div class="text-[11px] opacity-60 truncate">
              <template v-if="isReady && onlinePlayerNames.length">
                {{ onlinePlayerNames.slice(0, 3).join(', ') }}
              </template>
              <template v-else-if="isReady">
                {{ t('dedicatedServer.noPlayersOnline') }}
              </template>
              <template v-else>
                {{ t('dedicatedServer.metricOffline') }}
              </template>
            </div>
          </div>

          <div class="metric-tile rounded-xl px-3 py-2.5">
            <div class="flex items-center gap-1.5 text-[11px] opacity-65">
              <v-icon size="14" color="primary">schedule</v-icon>
              <span>{{ t('dedicatedServer.metricSession') }}</span>
            </div>
            <div class="mt-1 text-sm font-semibold font-mono">
              {{ sessionUptimeLabel || '—' }}
            </div>
            <div class="text-[11px] opacity-60 truncate">
              {{ sessionCostHint }}
            </div>
          </div>

          <div class="metric-tile rounded-xl px-3 py-2.5">
            <div class="flex items-center gap-1.5 text-[11px] opacity-65">
              <v-icon size="14" :color="idleCountdownText ? 'warning' : 'primary'">bedtime</v-icon>
              <span>{{ t('dedicatedServer.metricAutoStop') }}</span>
            </div>
            <div class="mt-1 text-sm font-semibold truncate">
              {{ idleStatusPrimary }}
            </div>
            <div class="text-[11px] opacity-60 truncate">
              {{ idleStatusSecondary }}
            </div>
          </div>
        </div>

        <!-- Quick AI Diagnostics Strip -->
        <div
          class="flex flex-wrap items-center gap-1.5"
          data-testid="together-quick-diagnostics"
        >
          <span class="flex items-center gap-1 text-xs font-medium opacity-70 mr-1">
            <v-icon size="14" color="secondary">auto_awesome</v-icon>
            {{ t('dedicatedServer.quickDiagLabel') }}
          </span>
          <v-btn
            size="x-small"
            :variant="activeService.activeAllocation?.lastError ? 'flat' : 'tonal'"
            :color="activeService.activeAllocation?.lastError ? 'error' : 'secondary'"
            prepend-icon="play_disabled"
            :loading="diagnosingKind === 'start_failed'"
            :disabled="!!diagnosingKind"
            data-testid="together-quick-diag-start-failed"
            @click="runQuickDiagnostic('start_failed')"
          >
            {{ t('dedicatedServer.quickDiagStartFailed') }}
          </v-btn>
          <v-btn
            size="x-small"
            variant="tonal"
            color="secondary"
            prepend-icon="bug_report"
            :loading="diagnosingKind === 'crash'"
            :disabled="!!diagnosingKind"
            data-testid="together-quick-diag-crash"
            @click="runQuickDiagnostic('crash')"
          >
            {{ t('dedicatedServer.quickDiagCrash') }}
          </v-btn>
          <v-btn
            size="x-small"
            variant="tonal"
            color="secondary"
            prepend-icon="wifi_off"
            :loading="diagnosingKind === 'lag_connection'"
            :disabled="!!diagnosingKind"
            data-testid="together-quick-diag-lag"
            @click="runQuickDiagnostic('lag_connection')"
          >
            {{ t('dedicatedServer.quickDiagLagConnection') }}
          </v-btn>
        </div>

        <!-- Startup / Runtime Error Banner -->
        <v-alert
          v-if="activeService.activeAllocation?.lastError"
          type="error"
          variant="tonal"
          density="compact"
          data-testid="together-server-error-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs">{{ activeService.activeAllocation.lastError }}</span>
            <v-btn
              size="x-small"
              variant="flat"
              color="error"
              prepend-icon="auto_awesome"
              :loading="diagnosingKind === 'start_failed'"
              :disabled="!!diagnosingKind"
              data-testid="together-server-diagnose-error-btn"
              @click="runQuickDiagnostic('start_failed')"
            >
              {{ t('dedicatedServer.quickDiagDiagnoseError') }}
            </v-btn>
          </div>
        </v-alert>
      </div>
    </SettingCard>

    <!-- 2. Inline Live Console Card (always visible when active, collapsible when idle) -->
    <SettingCard
      v-if="showConsoleCard"
      class="base-setting-card--wide"
      :title="t('dedicatedServer.consoleTitle')"
      icon="terminal"
      data-testid="together-console-card"
    >
      <template #header-action>
        <v-chip
          v-if="isReady"
          size="x-small"
          color="success"
          variant="tonal"
        >
          {{ t('dedicatedServer.consoleLiveBadge') }}
        </v-chip>
      </template>
      <BaseSettingServerTogetherConsole
        :service="activeService"
        :compact="isTransitional(activeService)"
      />
    </SettingCard>

    <!-- 3. Modpack & Instance Sync Card -->
    <SettingCard
      :title="t('dedicatedServer.modpackCardTitle')"
      icon="extension"
      data-testid="together-modpack-card"
    >
      <template #header-action>
        <v-btn
          size="small"
          variant="tonal"
          color="primary"
          prepend-icon="cloud_upload"
          :loading="deploying"
          :disabled="!canStart(activeService) || busy"
          data-testid="together-server-deploy-btn"
          @click="deployCurrentInstance"
        >
          {{ t('dedicatedServer.syncModpack') }}
        </v-btn>
      </template>

      <div class="flex flex-col gap-3">
        <!-- Cloud vs Local Runtime Comparison -->
        <div class="grid grid-cols-2 gap-2.5">
          <div class="sub-panel rounded-lg px-3 py-2.5">
            <div class="text-[11px] opacity-60">{{ t('dedicatedServer.cloudRuntimeLabel') }}</div>
            <div class="mt-1 text-sm font-semibold truncate">
              <template v-if="activeService.modpack">
                MC {{ activeService.modpack.minecraftVersion }} · {{ formatLoader(activeService.modpack.loader.kind, activeService.modpack.loader.version) }}
              </template>
              <template v-else>
                {{ t('dedicatedServer.notDeployedYet') }}
              </template>
            </div>
            <div v-if="activeService.modpack" class="mt-1 flex flex-wrap gap-1.5 text-[11px] opacity-70">
              <span>{{ t('dedicatedServer.remoteModsCount', { count: activeService.modpack.remoteMods.length }) }}</span>
              <span v-if="activeService.modpack.bundleSizeBytes">
                · {{ t('dedicatedServer.bundleSize', { size: formatBytes(activeService.modpack.bundleSizeBytes) }) }}
              </span>
            </div>
          </div>

          <div class="sub-panel rounded-lg px-3 py-2.5">
            <div class="text-[11px] opacity-60">{{ t('dedicatedServer.localInstanceLabel') }}</div>
            <div class="mt-1 text-sm font-semibold truncate">
              MC {{ instance.runtime.minecraft }} · {{ localLoaderSummary }}
            </div>
            <div class="mt-1 text-[11px] opacity-70">
              {{ t('dedicatedServer.localModsCount', { count: localEnabledModCount }) }}
            </div>
          </div>
        </div>

        <!-- One-Click Migration Pipeline Progress -->
        <v-alert
          v-if="migrationStep"
          type="info"
          variant="tonal"
          density="compact"
          data-testid="together-migration-progress"
        >
          <div class="flex items-center gap-2.5">
            <v-progress-circular indeterminate size="14" width="2" color="primary" />
            <span class="text-xs font-medium">{{ migrationStep }}</span>
          </div>
        </v-alert>

        <v-alert
          v-if="migrationCompleteNotice"
          type="success"
          variant="tonal"
          density="compact"
          closable
          data-testid="together-migration-complete"
          @click:close="migrationCompleteNotice = ''"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-medium">{{ migrationCompleteNotice }}</span>
            <v-btn
              v-if="canStart(activeService)"
              size="x-small"
              color="success"
              variant="flat"
              prepend-icon="play_arrow"
              :loading="busy"
              @click="startActiveServer"
            >
              {{ t('dedicatedServer.startNow') }}
            </v-btn>
          </div>
        </v-alert>

        <!-- Mod Selection Source Hint -->
        <div
          v-if="localMigration?.selectedModCount !== undefined"
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 sub-panel text-xs"
          data-testid="together-local-mod-selection-banner"
        >
          <div class="flex items-center gap-1.5 opacity-85">
            <v-icon size="15" color="success">checklist</v-icon>
            <span>
              {{ t('dedicatedServer.usingLocalModSelection', { count: localMigration.selectedModCount }) }}
            </span>
          </div>
          <v-btn
            size="x-small"
            variant="text"
            color="primary"
            prepend-icon="tune"
            @click="emit('edit-local-mods')"
          >
            {{ t('dedicatedServer.editLocalModSelection') }}
          </v-btn>
        </div>

        <v-alert
          v-if="runtimeMismatchHint"
          type="warning"
          variant="tonal"
          density="compact"
        >
          <span class="text-xs">{{ runtimeMismatchHint }}</span>
        </v-alert>

        <v-alert
          v-if="!canStart(activeService)"
          type="info"
          variant="tonal"
          density="compact"
        >
          <span class="text-xs">{{ t('dedicatedServer.syncStopFirstHint') }}</span>
        </v-alert>

        <div v-if="deploySummary" class="text-xs text-success">
          {{ deploySummary }}
        </div>

        <v-alert
          v-if="skippedClientModsNotice"
          type="info"
          variant="tonal"
          density="compact"
          closable
          data-testid="together-server-skipped-mods-alert"
          @click:close="skippedClientModsNotice = ''"
        >
          <span class="text-xs">{{ skippedClientModsNotice }}</span>
        </v-alert>

        <!-- World Snapshot section inside the same left card -->
        <v-divider class="my-1" />

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 text-xs font-semibold opacity-75">
            <v-icon size="16" color="primary">cloud_done</v-icon>
            <span>{{ t('dedicatedServer.worldArchiveTitle') }}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <v-btn
              v-if="canStart(activeService) && uploadableWorldChoices.length > 0"
              size="x-small"
              variant="tonal"
              color="primary"
              prepend-icon="upload"
              :loading="uploadingWorld"
              data-testid="together-server-upload-world-btn"
              @click="openUploadWorldDialog"
            >
              {{ t('dedicatedServer.uploadWorld') }}
            </v-btn>
            <v-btn
              v-if="activeService.canonical"
              size="x-small"
              variant="tonal"
              prepend-icon="download"
              :loading="downloading"
              data-testid="together-server-download-world-btn"
              @click="downloadWorld(activeService)"
            >
              {{ t('dedicatedServer.downloadWorld') }}
            </v-btn>
            <v-btn
              v-if="activeService.canonical && canStart(activeService)"
              size="x-small"
              variant="text"
              color="error"
              prepend-icon="restart_alt"
              data-testid="together-server-reset-world-btn"
              @click="resetWorldDialogOpen = true"
            >
              {{ t('dedicatedServer.resetWorld') }}
            </v-btn>
          </div>
        </div>

        <div class="sub-panel rounded-lg px-3 py-2.5 text-xs">
          <template v-if="activeService.canonical">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-medium">
                {{ formatBytes(activeService.canonical.sizeBytes) }}
                <span class="opacity-60">
                  / {{ t('dedicatedServer.storageQuota', { size: activeService.offer.maxStorageGiB }) }}
                </span>
              </span>
              <span class="opacity-70">
                {{ formatDateTime(activeService.canonical.committedAt) }}
              </span>
            </div>
            <v-progress-linear
              class="mt-2"
              :model-value="storageUsagePercent"
              color="primary"
              height="5"
              rounded
            />
          </template>
          <div v-else-if="!hasRecoveryCopy(activeService)" class="opacity-70">
            {{ t('dedicatedServer.noSnapshotYet') }}
          </div>
        </div>
        <v-alert v-if="hasRecoveryCopy(activeService)" type="warning" variant="tonal" density="compact">
          <div class="mb-2">{{ t('dedicatedServer.recoveryCopyWarning') }}</div>
          <v-btn size="small" prepend-icon="download" :loading="downloading" @click="downloadWorld(activeService, 'recovery')">
            {{ t('dedicatedServer.downloadRecovery') }}
          </v-btn>
        </v-alert>
      </div>
    </SettingCard>

    <!-- 4. Inline Server Gameplay & Auto-Stop Settings Card -->
    <SettingCard
      :title="t('dedicatedServer.settingsTitle')"
      icon="tune"
      data-testid="together-settings-card"
    >
      <template #header-action>
        <v-btn
          size="small"
          :color="settingsDirty ? 'primary' : undefined"
          :variant="settingsDirty ? 'flat' : 'tonal'"
          prepend-icon="save"
          :loading="savingSettings"
          :disabled="!settingsDirty"
          data-testid="together-inline-settings-save-btn"
          @click="saveInlineSettings"
        >
          {{ t('dedicatedServer.settingsSave') }}
        </v-btn>
      </template>

      <div class="flex flex-col gap-3">
        <v-alert
          v-if="!canStart(activeService)"
          type="info"
          variant="tonal"
          density="compact"
        >
          <span class="text-xs">{{ t('dedicatedServer.settingsNextStartHint') }}</span>
        </v-alert>

        <v-alert
          v-if="settingsFeedback"
          :type="settingsFeedback.type"
          variant="tonal"
          density="compact"
          closable
          @click:close="settingsFeedback = undefined"
        >
          <span class="text-xs">{{ settingsFeedback.text }}</span>
        </v-alert>

        <DedicatedServerSettingsFields
          :form="settingsForm"
          :offer="activeService.offer"
          :disabled="savingSettings"
          layout="inline"
          test-id-prefix="together-inline-settings"
        />
      </div>
    </SettingCard>

    <!-- Upload local world dialog -->
    <v-dialog v-model="uploadWorldDialogOpen" max-width="480" :persistent="uploadingWorld">
      <v-card data-testid="together-upload-world-dialog">
        <v-card-title class="text-base font-semibold">
          {{ t('dedicatedServer.uploadWorldDialogTitle') }}
        </v-card-title>
        <v-card-text class="flex flex-col gap-3 text-sm">
          <p class="my-0 opacity-80">
            {{ t('dedicatedServer.uploadWorldDialogDescription') }}
          </p>
          <v-select
            v-model="selectedUploadWorldPath"
            :items="uploadableWorldChoices"
            item-title="title"
            item-value="path"
            density="comfortable"
            variant="outlined"
            hide-details
            :label="t('dedicatedServer.selectLocalWorldLabel')"
            :disabled="uploadingWorld"
            data-testid="together-upload-world-select"
          />
          <v-alert
            v-if="activeService.canonical"
            type="warning"
            variant="tonal"
            density="compact"
          >
            <span class="text-xs">{{ t('dedicatedServer.uploadWorldOverwriteWarning') }}</span>
          </v-alert>
          <v-alert
            v-if="uploadWorldError"
            type="error"
            variant="tonal"
            density="compact"
          >
            <span class="text-xs">{{ uploadWorldError }}</span>
          </v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="uploadingWorld" @click="uploadWorldDialogOpen = false">
            {{ t('shared.cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            prepend-icon="cloud_upload"
            :loading="uploadingWorld"
            :disabled="!selectedUploadWorldPath"
            data-testid="together-upload-world-confirm-btn"
            @click="confirmUploadWorld"
          >
            {{ t('dedicatedServer.uploadWorldConfirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Reset world confirmation dialog -->
    <v-dialog v-model="resetWorldDialogOpen" max-width="440">
      <v-card>
        <v-card-title class="text-base font-semibold">
          {{ t('dedicatedServer.resetWorldConfirmTitle') }}
        </v-card-title>
        <v-card-text class="text-sm opacity-80">
          {{ t('dedicatedServer.resetWorldConfirmBody', { name: activeService.name }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="resettingWorld" @click="resetWorldDialogOpen = false">
            {{ t('shared.cancel') }}
          </v-btn>
          <v-btn color="error" variant="flat" :loading="resettingWorld" @click="confirmResetWorld">
            {{ t('dedicatedServer.resetWorldConfirmAction') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </template>

  <!-- Unbound instance: direct Together offer catalog + optional link to unassigned server -->
  <SettingCard
    v-else
    class="base-setting-card--wide"
    data-testid="base-setting-server-together"
  >
    <div class="flex flex-col gap-4">
      <v-alert
        v-if="errorMessage"
        type="error"
        variant="tonal"
        closable
        @click:close="errorMessage = undefined"
      >
        {{ errorMessage }}
      </v-alert>

      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <v-icon color="primary">cloud</v-icon>
            <h3 class="text-base font-semibold my-0">
              {{ t('dedicatedServer.deployInstanceTitle') }}
            </h3>
          </div>
          <p class="mt-1 text-sm opacity-75">
            {{ t('dedicatedServer.deployInstanceDescription') }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <v-btn
            :aria-label="t('shared.refresh')"
            icon="refresh"
            size="small"
            variant="text"
            :loading="loading"
            @click="refresh"
          />
          <v-btn
            size="small"
            variant="tonal"
            prepend-icon="open_in_new"
            @click="goToTogetherServers"
          >
            {{ t('dedicatedServer.manageInTogether') }}
          </v-btn>
        </div>
      </div>

      <!-- Local Environment Migration Checklist (shown when local setup/world/mods are detected) -->
      <v-card
        v-if="showMigrationPreview"
        variant="tonal"
        color="success"
        class="pa-4 migration-preview-card"
        data-testid="together-local-migration-card"
      >
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <v-icon size="20" color="success">task_alt</v-icon>
              <span class="text-sm font-semibold">
                {{ t('dedicatedServer.migrationCardTitle') }}
              </span>
            </div>
            <v-chip size="x-small" color="success" variant="flat">
              {{ t('dedicatedServer.migrationReadyBadge') }}
            </v-chip>
          </div>

          <div class="grid gap-2 sm:grid-cols-3 text-xs">
            <div class="migration-check-item rounded-lg px-3 py-2">
              <div class="flex items-center gap-1.5 font-medium">
                <v-icon size="15" color="success">check_circle</v-icon>
                <span>{{ t('dedicatedServer.migrationModsLabel') }}</span>
              </div>
              <div class="mt-0.5 opacity-80">
                <template v-if="localMigration?.selectedModCount !== undefined">
                  {{ t('dedicatedServer.migrationModsSelected', { count: localMigration.selectedModCount }) }}
                </template>
                <template v-else>
                  {{ t('dedicatedServer.migrationModsAuto', { count: localEnabledModCount }) }}
                </template>
              </div>
            </div>

            <div class="migration-check-item rounded-lg px-3 py-2">
              <div class="flex items-center gap-1.5 font-medium">
                <v-icon size="15" color="success">check_circle</v-icon>
                <span>{{ t('dedicatedServer.migrationConfigsLabel') }}</span>
              </div>
              <div class="mt-0.5 opacity-80">
                {{
                  t('dedicatedServer.migrationConfigsSummary', {
                    count: localMigration?.configFileCount ?? 0,
                  })
                }}
              </div>
            </div>

            <div class="migration-check-item rounded-lg px-3 py-2">
              <div class="flex items-center gap-1.5 font-medium">
                <v-icon size="15" color="success">check_circle</v-icon>
                <span>{{ t('dedicatedServer.migrationEulaLabel') }}</span>
              </div>
              <div class="mt-0.5 opacity-80">
                {{
                  localMigration?.eulaAccepted
                    ? t('dedicatedServer.migrationEulaAccepted')
                    : t('dedicatedServer.migrationEulaAuto')
                }}
              </div>
            </div>
          </div>

          <!-- Optional Local World Upload Selection -->
          <div
            v-if="uploadableWorldChoices.length > 0"
            class="flex flex-wrap items-center gap-3 pt-1"
            data-testid="together-migration-world-picker"
          >
            <v-checkbox
              v-model="migrateWorldEnabled"
              density="compact"
              hide-details
              color="success"
              :label="t('dedicatedServer.migrationIncludeWorldLabel')"
              data-testid="together-migration-world-checkbox"
            />
            <v-select
              v-if="migrateWorldEnabled"
              v-model="selectedMigrationWorldPath"
              :items="uploadableWorldChoices"
              item-title="title"
              item-value="path"
              density="compact"
              variant="outlined"
              hide-details
              class="max-w-sm flex-1"
              data-testid="together-migration-world-select"
            />
          </div>
        </div>
      </v-card>

      <v-card
        v-if="unassignedServices.length"
        variant="tonal"
        class="pa-3"
        data-testid="together-server-link-existing-card"
      >
        <div class="flex flex-wrap items-center gap-3">
          <v-icon size="18" color="primary">link</v-icon>
          <span class="text-xs font-medium opacity-80">
            {{ t('dedicatedServer.linkExistingServer') }}
          </span>
          <v-select
            v-model="pendingLinkServiceId"
            :items="unassignedServiceItems"
            item-title="title"
            item-value="serviceId"
            density="compact"
            hide-details
            variant="outlined"
            class="max-w-sm flex-1"
            :label="t('dedicatedServer.selectServer')"
            data-testid="together-server-link-select"
          />
          <v-btn
            size="small"
            color="primary"
            variant="tonal"
            :disabled="!pendingLinkServiceId"
            data-testid="together-server-link-confirm-btn"
            @click="bindExistingService"
          >
            {{
              showMigrationPreview
                ? t('dedicatedServer.linkExistingAndMigrateAction')
                : t('dedicatedServer.linkExistingServerAction')
            }}
          </v-btn>
        </div>
      </v-card>

      <MultiplayerDedicatedOfferCatalog
        v-if="offers.length"
        :offers="offers"
        :recommended-region-code="recommendedRegionCode"
        :ai-escalations-per-period="aiEscalationsPerPeriod"
        compact
        @select="openCreateDialog"
      />

      <v-card
        v-else-if="!loading && !errorMessage"
        class="surface-card-subsection theme-card pa-4 text-sm opacity-75"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        {{ t('dedicatedServer.unavailable') }}
      </v-card>
    </div>

    <MultiplayerDedicatedCreateDialog
      v-model="createDialogOpen"
      :offer="selectedOffer"
      :dns-base-domain="dnsBaseDomain"
      :default-subdomain="defaultSubdomain"
      :default-name="defaultServerName"
      :available-balance-minor="availableBalanceMinor"
      :migration-notice="createDialogMigrationNotice"
      :creating="creating"
      :error="createDialogError"
      @confirm="confirmCreate"
      @starter-pack-fulfilled="onStarterPackFulfilled"
    />

    <MultiplayerDedicatedFundingShareDialog
      v-model="fundingShareDialogOpen"
      :service="activeService"
      :dns-base-domain="dnsBaseDomain"
      @updated="refresh"
    />
  </SettingCard>
</template>

<script setup lang="ts">
import AppCopyChip from '@/components/AppCopyChip.vue'
import SettingCard from '@/components/SettingCard.vue'
import { useService } from '@/composables'
import {
  getUnassignedDedicatedServices,
  resolveInstanceBoundService,
  useDedicatedServerBindings,
  useDedicatedPolling,
} from '@/composables/dedicatedServerBindings'
import { kInstance } from '@/composables/instance'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { kInstanceModsContext } from '@/composables/instanceMods'
import { kInstances } from '@/composables/instances'
import { kInstanceServerInfo } from '@/composables/instanceServerInfo'
import { kInstanceServerLaunch } from '@/composables/instanceServerLaunch'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { kUserContext } from '@/composables/user'
import {
  advanceDedicatedServerStep,
  createDedicatedIdempotencyKey,
  formatDedicatedMoney,
  formatDedicatedRentalError,
  formatDedicatedServerAddress,
  formatEstimatedHours,
  formatGraceCountdown,
  estimateRentalCost,
  getDedicatedStagePresentation,
  hasDownloadableRentalWorld,
  hasRecoveryCopy,
  isRentalLive,
  rentalAllocationEnded,
  sameLiveRental,
  shouldPollRental,
  isDedicatedOfferHourly,
  isDedicatedServerTransitional,
  resolveDedicatedOfferTierMeta,
  resolveDedicatedTierLimits,
  suggestDefaultSubdomain,
} from '@/util/dedicatedRental'
import { kAgent } from '@/composables/agent'
import { useAgentChatOpen } from '@/composables/agentChat'
import { useAgentSettings } from '@/composables/agent/settings'
import {
  createAiEscalationId,
  formatDedicatedDiagnosticPrompt,
  type DedicatedQuickDiagnosticKind,
} from '@/util/dedicatedDiagnostics'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { useIntervalFn } from '@vueuse/core'
import {
  DedicatedRentalServiceKey,
  XmclAccountServiceKey,
  type DedicatedRentalLocalMigrationSummary,
  type DedicatedRentalOffer,
  type DedicatedRentalServiceRecord,
  type DedicatedRentalUpdateInput,
} from '@xmcl/runtime-api'
import BaseSettingServerTogetherConsole from './BaseSettingServerTogetherConsole.vue'
import DedicatedServerSettingsFields, { type DedicatedServerSettingsFormState } from './DedicatedServerSettingsFields.vue'
import MultiplayerDedicatedCreateDialog from './MultiplayerDedicatedCreateDialog.vue'
import MultiplayerDedicatedFundingShareDialog from './MultiplayerDedicatedFundingShareDialog.vue'
import MultiplayerDedicatedOfferCatalog from './MultiplayerDedicatedOfferCatalog.vue'

const emit = defineEmits<{
  (e: 'edit-local-mods'): void
}>()

const { t, locale } = useI18n()
const router = useRouter()
const tokens = injection(kSurfaceTokens)
const { path, instance } = injection(kInstance)
const { instances } = injection(kInstances)
const serverLaunch = injection(kInstanceServerLaunch)
const { launch } = injection(kInstanceLaunch)
const { servers: datServers, addServer } = injection(kInstanceServerInfo)
const { enabledMods } = injection(kInstanceModsContext)
const { gameProfile, userProfile } = injection(kUserContext)
const dedicatedService = useService(DedicatedRentalServiceKey)
const accountService = useService(XmclAccountServiceKey)
const availableBalanceMinor = ref<number | undefined>()
const aiEscalationsPerPeriod = ref<number | undefined>()
const fundingShareDialogOpen = ref(false)
const { bindings, bind, unbind } = useDedicatedServerBindings()
const agent = injection(kAgent)
const agentSettings = useAgentSettings()
const { open: openAgentChat } = useAgentChatOpen()
const diagnosingKind = ref<DedicatedQuickDiagnosticKind | undefined>()

async function runQuickDiagnostic(kind: DedicatedQuickDiagnosticKind) {
  const svc = activeService.value
  if (!svc || diagnosingKind.value) return
  diagnosingKind.value = kind
  try {
    const consoleRes = await dedicatedService
      .getDedicatedRentalConsole(svc.serviceId)
      .catch(() => undefined)
    const prompt = formatDedicatedDiagnosticPrompt({
      kind,
      service: svc,
      console: consoleRes,
      serverSettings: {
        viewDistance: settingsForm.viewDistance,
        maxPlayers: settingsForm.maxPlayers,
        difficulty: settingsForm.difficulty,
        onlineMode: settingsForm.onlineMode,
      },
      onlinePlayers: onlinePlayerNames.value,
      localRuntime: instance.value?.runtime,
    })
    const escalationId = createAiEscalationId()
    await agentSettings.ready
    if (!agent.available.value) {
      await agentSettings.refreshStatus().catch(() => undefined)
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
    diagnosingKind.value = undefined
  }
}

const loading = ref(false)
const requiresSignIn = ref(false)
const errorMessage = ref<string>()
const services = ref<DedicatedRentalServiceRecord[]>([])
const offers = ref<DedicatedRentalOffer[]>([])
const recommendedRegionCode = ref<string>()
const dnsBaseDomain = ref('play.xmcl.app')

const busy = ref(false)
const deploying = ref(false)
const downloading = ref(false)
const uploadingWorld = ref(false)
const uploadWorldDialogOpen = ref(false)
const selectedUploadWorldPath = ref<string>()
const uploadWorldError = ref<string>()
const migrationStep = ref('')
const migrationCompleteNotice = ref('')
const localMigration = ref<DedicatedRentalLocalMigrationSummary>()
const migrateWorldEnabled = ref(true)
const selectedMigrationWorldPath = ref<string>()
const addingToServerList = ref(false)
const resettingWorld = ref(false)
const resetWorldDialogOpen = ref(false)
const showBackupIp = ref(false)
const deploySummary = ref('')
const skippedClientModsNotice = ref('')

const uploadableWorldChoices = computed(() => {
  const m = localMigration.value
  if (!m) return []
  const items: Array<{ path: string; title: string; sizeBytes: number }> = []
  if (m.localServerWorld) {
    items.push({
      path: m.localServerWorld.path,
      title: t('dedicatedServer.localServerWorldChoice', {
        size: formatBytes(m.localServerWorld.sizeBytes),
      }),
      sizeBytes: m.localServerWorld.sizeBytes,
    })
  }
  for (const save of m.saves) {
    items.push({
      path: save.path,
      title: t('dedicatedServer.localSaveWorldChoice', {
        name: save.name,
        size: formatBytes(save.sizeBytes),
      }),
      sizeBytes: save.sizeBytes,
    })
  }
  return items
})

const showMigrationPreview = computed(() => {
  const m = localMigration.value
  if (!m) return false
  return m.hasServerConfig || m.configFileCount > 0 || uploadableWorldChoices.value.length > 0
})

const createDialogMigrationNotice = computed(() => {
  if (!showMigrationPreview.value) return undefined
  const parts: string[] = []
  const modCount = localMigration.value?.selectedModCount ?? localEnabledModCount.value
  if (modCount > 0) {
    parts.push(t('dedicatedServer.migrationModsShort', { count: modCount }))
  }
  if ((localMigration.value?.configFileCount ?? 0) > 0) {
    parts.push(t('dedicatedServer.migrationConfigsShort', { count: localMigration.value!.configFileCount }))
  }
  if (migrateWorldEnabled.value && selectedMigrationWorldPath.value) {
    const picked = uploadableWorldChoices.value.find((w) => w.path === selectedMigrationWorldPath.value)
    if (picked) {
      parts.push(picked.title)
    }
  }
  if (parts.length === 0) return undefined
  return t('dedicatedServer.createDialogMigrationNotice', { summary: parts.join(' · ') })
})

async function refreshLocalMigration() {
  if (!path.value) {
    localMigration.value = undefined
    return
  }
  try {
    const summary = await dedicatedService.inspectLocalServerMigration(path.value)
    localMigration.value = summary
    const choices = uploadableWorldChoices.value
    if (choices.length > 0) {
      if (!selectedMigrationWorldPath.value || !choices.some((c) => c.path === selectedMigrationWorldPath.value)) {
        selectedMigrationWorldPath.value = choices[0].path
      }
      if (!selectedUploadWorldPath.value || !choices.some((c) => c.path === selectedUploadWorldPath.value)) {
        selectedUploadWorldPath.value = choices[0].path
      }
    } else {
      selectedMigrationWorldPath.value = undefined
      selectedUploadWorldPath.value = undefined
    }
  } catch {
    localMigration.value = undefined
  }
}

watch(path, () => {
  void refreshLocalMigration()
}, { immediate: true })

const createDialogOpen = ref(false)
const selectedOffer = ref<DedicatedRentalOffer>()
const creating = ref(false)
const createDialogError = ref<string>()
const pendingLinkServiceId = ref<string>()

const editingSubdomain = ref(false)
const editingSubdomainValue = ref('')
const savingSubdomain = ref(false)
let disposed = false
let polling = false

// Clock tick every second while active/transitional for live uptime & idle countdown
const nowMs = ref(Date.now())
const { pause: pauseClock, resume: resumeClock } = useIntervalFn(
  () => {
    nowMs.value = Date.now()
  },
  1000,
  { immediate: false },
)

const defaultSubdomain = computed(() =>
  suggestDefaultSubdomain(
    gameProfile.value?.name || userProfile.value?.username,
    gameProfile.value?.id || userProfile.value?.id,
  ),
)

const defaultServerName = computed(() =>
  instance.value?.name || instance.value?.runtime?.minecraft || '',
)

const cancelledService = computed(() => services.value.find(s =>
  s.status === 'cancelled' && !!path.value && bindings.value[s.serviceId] === path.value,
))

const activeService = computed(() =>
  resolveInstanceBoundService(services.value, bindings.value, path.value),
)

const unassignedServices = computed(() =>
  getUnassignedDedicatedServices(services.value, bindings.value, instances.value),
)

const unassignedServiceItems = computed(() =>
  unassignedServices.value.map((s) => ({
    serviceId: s.serviceId,
    title: `${s.name} (${s.offer.vcpu} vCPU / ${s.offer.memoryGiB} GiB · ${stageLabel(s)})`,
  })),
)

watch(unassignedServices, (list) => {
  if (pendingLinkServiceId.value && !list.some((s) => s.serviceId === pendingLinkServiceId.value)) {
    pendingLinkServiceId.value = undefined
  }
})

// Stage helpers
const currentStage = computed(() => activeService.value?.activeAllocation?.stage)
const isReady = computed(() => !!activeService.value && isRentalLive(activeService.value))
const isStoppingPhase = computed(() => {
  const s = currentStage.value
  return s === 'stopping' || s === 'saved' || s === 'releasing'
})

const stageTone = computed<'ready' | 'transitional' | 'error' | 'idle'>(() => {
  const s = currentStage.value
  if (activeService.value?.saveStatus === 'recovery_required') return 'error'
  if (isReady.value) return 'ready'
  if (s === 'failed') return 'error'
  if (isDedicatedServerTransitional(s)) return 'transitional'
  return 'idle'
})

const showConsoleCard = computed(() => {
  const s = currentStage.value
  return !!s && s !== 'released'
})

// Live clock activation when server is active/transitional
watch(
  () => !!activeService.value?.activeAllocation,
  (hasAlloc) => {
    nowMs.value = Date.now()
    if (hasAlloc) resumeClock()
    else pauseClock()
  },
  { immediate: true },
)

// Startup / Shutdown 4-step progress bar
interface ProgressStep {
  key: string
  label: string
  sub?: string
  state: 'done' | 'active' | 'pending'
}

const progressSteps = computed<ProgressStep[]>(() => {
  const stage = currentStage.value
  if (activeService.value?.saveStatus === 'recovery_required' || !isDedicatedServerTransitional(stage)) return []

  if (stage === 'stopping' || stage === 'saved' || stage === 'releasing') {
    const order = ['stopping', 'saved', 'releasing', 'done']
    const idx = order.indexOf(stage)
    const stateAt = (i: number): ProgressStep['state'] => (i < idx ? 'done' : i === idx ? 'active' : 'pending')
    return [
      { key: 'save', label: t('dedicatedServer.stepSaveWorld'), sub: t('dedicatedServer.stepSaveWorldSub'), state: stateAt(0) },
      { key: 'verify', label: t('dedicatedServer.stepVerifyArchive'), sub: t('dedicatedServer.stepVerifyArchiveSub'), state: stateAt(1) },
      { key: 'release', label: t('dedicatedServer.stepReleaseHost'), sub: t('dedicatedServer.stepReleaseHostSub'), state: stateAt(2) },
      { key: 'settle', label: t('dedicatedServer.stepSettleBilling'), sub: t('dedicatedServer.stepSettleBillingSub'), state: stateAt(3) },
    ]
  }

  // Startup steps: creating -> bootstrapping -> enrolled (downloading/booting/binding) -> ready
  let activeIdx = 0
  if (stage === 'bootstrapping') activeIdx = 1
  else if (stage === 'enrolled') {
    const tail = activeService.value?.activeAllocation?.consoleTail ?? []
    if (tail.some((line) => /Done\s*\(|Timings Reset|RCON running/i.test(line))) {
      activeIdx = 3
    } else if (tail.length > 0) {
      activeIdx = 2
    } else {
      activeIdx = 1
    }
  }
  const stateAt = (i: number): ProgressStep['state'] => (i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'pending')
  return [
    { key: 'provision', label: t('dedicatedServer.stepProvisionHost'), sub: t('dedicatedServer.stepProvisionHostSub'), state: stateAt(0) },
    { key: 'sync', label: t('dedicatedServer.stepSyncFiles'), sub: t('dedicatedServer.stepSyncFilesSub'), state: stateAt(1) },
    { key: 'boot', label: t('dedicatedServer.stepBootMinecraft'), sub: t('dedicatedServer.stepBootMinecraftSub'), state: stateAt(2) },
    { key: 'dns', label: t('dedicatedServer.stepBindDomain'), sub: t('dedicatedServer.stepBindDomainSub'), state: stateAt(3) },
  ]
})

const elapsedPhaseLabel = computed(() => {
  const alloc = activeService.value?.activeAllocation
  if (!alloc) return ''
  const anchorIso = isStoppingPhase.value ? (alloc.stoppedAt || alloc.updatedAt) : alloc.createdAt
  const anchor = Date.parse(anchorIso)
  if (!Number.isFinite(anchor)) return ''
  const sec = Math.max(0, Math.floor((nowMs.value - anchor) / 1000))
  return formatDuration(sec)
})

// Live metrics
const onlineCount = computed(() => isReady.value ? activeService.value?.activeAllocation?.onlinePlayers ?? 0 : 0)
const onlinePlayerNames = computed(() => isReady.value ? activeService.value?.activeAllocation?.onlinePlayerNames ?? [] : [])
const configuredMaxPlayers = computed(() => activeService.value?.modpack?.maxPlayers ?? 10)

const sessionUptimeLabel = computed(() => {
  if (!isReady.value) return ''
  const alloc = activeService.value?.activeAllocation
  if (!alloc?.readyAt) return ''
  const start = Date.parse(alloc.readyAt)
  if (!Number.isFinite(start)) return ''
  const end = alloc.stoppedAt ? Date.parse(alloc.stoppedAt) : nowMs.value
  const sec = Math.max(0, Math.floor((end - start) / 1000))
  return formatDuration(sec)
})

const sessionCostHint = computed(() => {
  const svc = activeService.value
  if (!svc) return ''
  if (!isDedicatedOfferHourly(svc.offer)) return ''
  const alloc = svc.activeAllocation
  if (!alloc?.readyAt) {
    return t('dedicatedServer.metricPausedBilling')
  }
  const estMinor = estimateRentalCost(alloc.readyAt, alloc.stoppedAt, nowMs.value, svc.offer.minimumSeconds ?? 3600, svc.offer.hourlyMinor)
  return t('dedicatedServer.metricEstimatedCost', {
    amount: formatMoney(svc.offer.currency, estMinor),
  })
})

const configuredIdleMinutes = computed(() => activeService.value?.idleAutoStopMinutes ?? 20)

const idleCountdownText = computed(() => {
  const alloc = activeService.value?.activeAllocation
  const mins = configuredIdleMinutes.value
  if (!alloc || !isReady.value || mins <= 0 || onlineCount.value > 0) return ''
  const idleAnchor = alloc.idleSince || alloc.readyAt
  if (!idleAnchor) return ''
  const idleStart = Date.parse(idleAnchor)
  if (!Number.isFinite(idleStart)) return ''
  const remainSec = Math.max(0, Math.ceil((idleStart + mins * 60_000 - nowMs.value) / 1000))
  return formatDuration(remainSec)
})

const idleStatusPrimary = computed(() => {
  const mins = configuredIdleMinutes.value
  if (mins <= 0) return t('dedicatedServer.idleAutoStopOff')
  if (idleCountdownText.value) {
    return t('dedicatedServer.idleCountdown', { time: idleCountdownText.value })
  }
  return t('dedicatedServer.idleAutoStopPreset', { minutes: mins })
})

const idleStatusSecondary = computed(() => {
  const mins = configuredIdleMinutes.value
  if (mins <= 0) return t('dedicatedServer.idleDisabledSub')
  if (isReady.value && onlineCount.value > 0) return t('dedicatedServer.idleActivePlayersSub')
  if (idleCountdownText.value) return t('dedicatedServer.idleEmptySub')
  return t('dedicatedServer.idleStandbySub')
})

// Local instance runtime & mods comparison
const localEnabledModCount = computed(() => enabledMods.value?.length ?? 0)

const localLoaderInfo = computed(() => {
  const rt = instance.value?.runtime
  if (!rt) return { kind: 'vanilla', version: '' }
  if (rt.fabricLoader) return { kind: 'fabric', version: rt.fabricLoader }
  if (rt.neoForged) return { kind: 'neoforge', version: rt.neoForged }
  if (rt.forge) return { kind: 'forge', version: rt.forge }
  if (rt.quiltLoader) return { kind: 'quilt', version: rt.quiltLoader }
  return { kind: 'vanilla', version: '' }
})

const localLoaderSummary = computed(() =>
  formatLoader(localLoaderInfo.value.kind, localLoaderInfo.value.version),
)

const runtimeMismatchHint = computed(() => {
  const cloud = activeService.value?.modpack
  if (!cloud) return t('dedicatedServer.deployBeforeStartHint')
  const localMc = instance.value?.runtime?.minecraft
  if (localMc && cloud.minecraftVersion !== localMc) {
    return t('dedicatedServer.runtimeMismatchHint', {
      cloud: `MC ${cloud.minecraftVersion}`,
      local: `MC ${localMc}`,
    })
  }
  if (cloud.loader.kind !== 'paper' && cloud.loader.kind !== localLoaderInfo.value.kind) {
    return t('dedicatedServer.runtimeMismatchHint', {
      cloud: cloud.loader.kind,
      local: localLoaderInfo.value.kind,
    })
  }
  return ''
})

const storageUsagePercent = computed(() => {
  const svc = activeService.value
  if (!svc?.canonical || !svc.offer.maxStorageGiB) return 0
  const maxBytes = svc.offer.maxStorageGiB * 1024 * 1024 * 1024
  return Math.min(100, Math.max(1, (svc.canonical.sizeBytes / maxBytes) * 100))
})

// Direct join & servers.dat integration
const activePrimaryAddress = computed(() =>
  activeService.value ? primaryAddress(activeService.value) : '',
)

const isAddressInServersDat = computed(() => {
  const addr = activePrimaryAddress.value.toLowerCase()
  if (!addr) return false
  return datServers.value.some((s) => s.ip.trim().toLowerCase() === addr)
})

function addToServersList() {
  return useCurrentAddress(false)
}

function playAndJoinServer() {
  return useCurrentAddress(true)
}

async function useCurrentAddress(join: boolean) {
  const svc = activeService.value
  const addr = activePrimaryAddress.value
  const instancePath = path.value
  if (!svc || !addr || addingToServerList.value || (!join && isAddressInServersDat.value)) return
  addingToServerList.value = true
  try {
    // A remote stop between refreshes may have already returned this IP to the provider.
    const { service, activeAllocation } = await dedicatedService.getDedicatedRentalService(svc.serviceId)
    if (disposed || path.value !== instancePath || !sameLiveRental(svc, activeService.value)) return
    if (!sameLiveRental(svc, { ...service, activeAllocation })) {
      await refresh()
      return
    }
    const [host, rawPort] = addr.split(':')
    const parsedPort = rawPort ? Number.parseInt(rawPort, 10) : 25565
    const server = { host, port: Number.isFinite(parsedPort) ? parsedPort : 25565 }
    if (!isAddressInServersDat.value) {
      const added = addServer({ instancePath, name: svc.name, ...server })
      if (!join) await added
      else void added.catch((err) => { errorMessage.value = getErrorMessage(err) })
    }
    if (join) void launch('client', { server })
  } catch (err) {
    errorMessage.value = getErrorMessage(err)
  } finally {
    addingToServerList.value = false
  }
}

// Inline server settings form
const savingSettings = ref(false)
const settingsFeedback = ref<{ type: 'success' | 'error'; text: string }>()

const settingsForm = reactive<DedicatedServerSettingsFormState>({
  name: '',
  idleAutoStopMinutes: 20,
  motd: '',
  maxPlayers: 10,
  viewDistance: 10,
  difficulty: 'normal',
  gamemode: 'survival',
  onlineMode: true,
  pvp: true,
  whitelistEnabled: false,
})

const settingsBaseline = ref('')

function snapshotSettingsForm() {
  return JSON.stringify({
    name: settingsForm.name.trim(),
    idleAutoStopMinutes: settingsForm.idleAutoStopMinutes,
    motd: settingsForm.motd.trim(),
    maxPlayers: settingsForm.maxPlayers,
    viewDistance: settingsForm.viewDistance,
    difficulty: settingsForm.difficulty,
    gamemode: settingsForm.gamemode,
    onlineMode: settingsForm.onlineMode,
    pvp: settingsForm.pvp,
    whitelistEnabled: settingsForm.whitelistEnabled,
  })
}

const settingsDirty = computed(() =>
  !!activeService.value && snapshotSettingsForm() !== settingsBaseline.value,
)

function syncSettingsFromService(service?: DedicatedRentalServiceRecord) {
  if (!service) return
  settingsForm.name = service.name || ''
  settingsForm.idleAutoStopMinutes = service.idleAutoStopMinutes ?? 20
  settingsForm.motd = service.modpack?.motd ?? ''
  settingsForm.maxPlayers = service.modpack?.maxPlayers ?? 10
  settingsForm.viewDistance = service.modpack?.viewDistance ?? 10
  settingsForm.difficulty = service.modpack?.difficulty ?? 'normal'
  settingsForm.gamemode = service.modpack?.gamemode ?? 'survival'
  settingsForm.onlineMode = service.modpack?.onlineMode ?? true
  settingsForm.pvp = service.modpack?.pvp ?? true
  settingsForm.whitelistEnabled = service.modpack?.whitelistEnabled ?? false
  settingsBaseline.value = snapshotSettingsForm()
}

watch(
  () => [activeService.value?.serviceId, activeService.value?.updatedAt] as const,
  (next, prev) => {
    if (!activeService.value) return
    const prevId = prev?.[0]
    if (next[0] !== prevId || !settingsDirty.value) {
      syncSettingsFromService(activeService.value)
    }
  },
  { immediate: true },
)

const activeTierLimits = computed(() => resolveDedicatedTierLimits(activeService.value?.offer))
const maxViewDistance = computed(() => activeTierLimits.value.maxViewDistance)
const maxPlayersLimit = computed(() => activeTierLimits.value.maxPlayers)

async function saveInlineSettings() {
  const service = activeService.value
  if (!service) return
  savingSettings.value = true
  settingsFeedback.value = undefined
  try {
    const payload: DedicatedRentalUpdateInput = {
      name: settingsForm.name.trim() || undefined,
      idleAutoStopMinutes: Math.max(0, Math.round(Number(settingsForm.idleAutoStopMinutes) || 0)),
      motd: settingsForm.motd.trim(),
      maxPlayers: Math.max(1, Math.min(maxPlayersLimit.value, Math.round(Number(settingsForm.maxPlayers) || 10))),
      viewDistance: Math.max(2, Math.min(maxViewDistance.value, Math.round(Number(settingsForm.viewDistance) || 10))),
      difficulty: settingsForm.difficulty,
      gamemode: settingsForm.gamemode,
      onlineMode: settingsForm.onlineMode,
      pvp: settingsForm.pvp,
      whitelistEnabled: settingsForm.whitelistEnabled,
    }
    const updated = await dedicatedService.updateDedicatedRentalService(service.serviceId, payload)
    const idx = services.value.findIndex((s) => s.serviceId === updated.serviceId)
    if (idx >= 0) {
      services.value[idx] = { ...services.value[idx], ...updated }
    }
    syncSettingsFromService(updated)
    settingsFeedback.value = {
      type: 'success',
      text: t('dedicatedServer.settingsSaved'),
    }
  } catch (err) {
    settingsFeedback.value = {
      type: 'error',
      text: getErrorMessage(err) || t('dedicatedServer.settingsSaveError'),
    }
  } finally {
    savingSettings.value = false
  }
}

async function confirmResetWorld() {
  const service = activeService.value
  if (!service || !canStart(service)) return
  resettingWorld.value = true
  errorMessage.value = undefined
  try {
    const updated = await dedicatedService.resetDedicatedRentalWorld(service.serviceId)
    // Reset removes canonical and saveStatus; spreading the old record would retain them.
    const idx = services.value.findIndex((s) => s.serviceId === updated.serviceId)
    if (idx >= 0) services.value[idx] = updated
    resetWorldDialogOpen.value = false
  } catch (err) {
    errorMessage.value = formatDedicatedError(err, 'dedicatedServer.resetWorldError')
  } finally {
    resettingWorld.value = false
  }
}

function formatDedicatedError(err: unknown, fallbackKey: string): string {
  return formatDedicatedRentalError(err, t, fallbackKey)
}

function formatSubdomainError(err: unknown, fallbackKey: string): string {
  return formatDedicatedRentalError(err, t, fallbackKey)
}

const hasTransitional = computed(() =>
  services.value.some(shouldPollRental),
)

const hasReady = computed(() => activeService.value?.activeAllocation?.stage === 'ready')
const suspended = useDedicatedPolling(false, hasTransitional, hasReady, pollTick)
watch(suspended, (hidden) => {
  if (!hidden) void refresh()
})

// Single unified primary CTA in the page header (BaseSettingExtension.vue) — no duplicate start/stop buttons!
watch(
  [activeService, busy, deploying, isReady, activePrimaryAddress],
  ([service, isBusy, isDeploying, ready, address]) => {
    const running = service ? canStop(service) : false
    const transitional = service ? isTransitional(service) : false
    serverLaunch.running.value = running
    serverLaunch.loading.value = isBusy || transitional
    serverLaunch.canLaunch.value =
      !!service && !isBusy && !isDeploying && (canStart(service) || canStop(service))
    serverLaunch.primaryLabel.value = service
      ? (running ? t('dedicatedServer.stop') : t('dedicatedServer.start'))
      : undefined
    serverLaunch.secondaryAction.value = ready && address
      ? {
          label: t('dedicatedServer.playAndJoin'),
          icon: 'sports_esports',
        }
      : undefined
    serverLaunch.togetherMeta.value = service
      ? {
          region: regionLabel(service),
          address: address || undefined,
          statusText: stageLabel(service),
          statusColor: stageColor(service) === 'default' ? undefined : stageColor(service),
        }
      : undefined
  },
  { immediate: true },
)

onMounted(() => {
  serverLaunch.active.value = true
  serverLaunch.setHandlers({
    launch: startActiveServer,
    kill: stopActiveServer,
    secondary: playAndJoinServer,
  })
  void refresh()
})

onBeforeUnmount(() => {
  disposed = true
  pauseClock()
  serverLaunch.active.value = false
  serverLaunch.primaryLabel.value = undefined
  serverLaunch.secondaryAction.value = undefined
  serverLaunch.togetherMeta.value = undefined
  serverLaunch.setHandlers({})
})

function createIdempotencyKey(prefix: string) {
  return createDedicatedIdempotencyKey(prefix)
}

function goToTogetherServers() {
  router.push({ path: '/multiplayer', hash: '#dedicated-servers' })
}

function goToTogetherBilling() {
  router.push({ path: '/multiplayer', hash: '#billing' })
}

const graceNowMs = ref(Date.now())
const activeGraceCountdown = computed(() =>
  formatGraceCountdown(activeService.value?.activeAllocation?.graceExpiresAt, graceNowMs.value),
)
const { pause: pauseGraceClock, resume: resumeGraceClock } = useIntervalFn(
  () => {
    graceNowMs.value = Date.now()
  },
  1000,
  { immediate: false },
)
watch(
  () => !!activeService.value?.activeAllocation?.graceExpiresAt,
  (active) => {
    if (active) {
      graceNowMs.value = Date.now()
      resumeGraceClock()
    } else {
      pauseGraceClock()
    }
  },
  { immediate: true },
)

async function runMigrationPipeline(serviceId: string, includeSelectedWorld: boolean) {
  deploying.value = true
  errorMessage.value = undefined
  deploySummary.value = ''
  skippedClientModsNotice.value = ''
  migrationCompleteNotice.value = ''
  const worldToUpload = includeSelectedWorld && migrateWorldEnabled.value
    ? selectedMigrationWorldPath.value
    : undefined
  const totalSteps = worldToUpload ? 2 : 1
  try {
    migrationStep.value = t('dedicatedServer.migrationStepModpack', { step: 1, total: totalSteps })
    const res = await dedicatedService.deployInstanceToDedicatedRental({
      serviceId,
      instancePath: path.value,
    })
    deploySummary.value = t('dedicatedServer.syncDone', {
      remote: res.remoteModCount,
      bundled: res.bundledModCount + res.bundledConfigCount,
      size: formatBytes(res.bundleSizeBytes),
    })
    if (res.skippedClientOnlyMods?.length) {
      const preview = res.skippedClientOnlyMods.slice(0, 5).join(', ')
      const suffix = res.skippedClientOnlyMods.length > 5 ? '…' : ''
      skippedClientModsNotice.value = t('dedicatedServer.skippedClientMods', {
        count: res.skippedClientOnlyMods.length,
        mods: `${preview}${suffix}`,
      })
    }

    if (worldToUpload) {
      migrationStep.value = t('dedicatedServer.migrationStepWorld', { step: 2, total: totalSteps })
      uploadingWorld.value = true
      try {
        await dedicatedService.uploadDedicatedRentalWorld({
          serviceId,
          sourcePath: worldToUpload,
        })
      } finally {
        uploadingWorld.value = false
      }
    }

    migrationCompleteNotice.value = worldToUpload
      ? t('dedicatedServer.migrationCompleteWithWorld')
      : t('dedicatedServer.migrationComplete')
  } catch (deployErr) {
    errorMessage.value = formatDedicatedError(deployErr, 'dedicatedServer.syncError')
  } finally {
    migrationStep.value = ''
    deploying.value = false
  }
}

async function onStarterPackFulfilled(payload: { serviceId?: string }) {
  await refresh()
  if (payload.serviceId) {
    bind(payload.serviceId, path.value)
    await runMigrationPipeline(payload.serviceId, true)
    await refresh()
  }
}

async function refresh() {
  loading.value = true
  errorMessage.value = undefined
  requiresSignIn.value = false
  try {
    const [nextServices, catalog, overview] = await Promise.all([
      dedicatedService.listDedicatedRentalServices(),
      dedicatedService.getDedicatedRentalCatalog().catch(() => undefined),
      accountService.getTogetherOverview().catch(() => undefined),
    ])
    services.value = nextServices
    if (overview) {
      availableBalanceMinor.value = overview.balance.available.amountMinor
      aiEscalationsPerPeriod.value = overview.allowances?.aiEscalations?.perServicePerPeriod
    }
    if (catalog) {
      offers.value = catalog.offers
      recommendedRegionCode.value = catalog.recommendedRegionCode
      if (catalog.dnsBaseDomain) {
        dnsBaseDomain.value = catalog.dnsBaseDomain
      }
    }
    void refreshLocalMigration()
  } catch (err) {
    const msg = getErrorMessage(err)
    if (msg.includes('xmcl_account_session_missing') || msg.includes('Sign in')) {
      requiresSignIn.value = true
    } else if (msg.includes('not_found') || msg.includes('404')) {
      services.value = []
      offers.value = []
    } else {
      errorMessage.value = msg || t('dedicatedServer.loadError')
    }
  } finally {
    loading.value = false
  }
}

async function pollTick() {
  if (disposed || suspended.value || polling) return
  polling = true
  try {
    const transitional = services.value.filter((s) =>
      isDedicatedServerTransitional(s.activeAllocation?.stage),
    )
    for (const service of transitional) {
      if (disposed || suspended.value) return
      try {
        await advanceDedicatedServerStep(dedicatedService, service)
      } catch {
        // Retry on next poll tick.
      }
    }
    if (disposed || suspended.value || loading.value) return
    const before = services.value
    const next = await dedicatedService.listDedicatedRentalServices()
    if (disposed || suspended.value || loading.value || services.value !== before) return
    services.value = next
    if (rentalAllocationEnded(before, next)) {
      const current = services.value
      const overview = await accountService.getTogetherOverview()
      if (!disposed && services.value === current) availableBalanceMinor.value = overview.balance.available.amountMinor
    }
  } catch (err) {
    errorMessage.value = getErrorMessage(err)
  } finally {
    polling = false
  }
}

function openCreateDialog(offer: DedicatedRentalOffer) {
  if (offer.availabilityStatus === 'coming_soon') return
  selectedOffer.value = offer
  createDialogError.value = undefined
  createDialogOpen.value = true
}

async function confirmCreate(payload: {
  offer: DedicatedRentalOffer
  name: string
  subdomain: string
}) {
  creating.value = true
  createDialogError.value = undefined
  errorMessage.value = undefined
  deploySummary.value = ''
  skippedClientModsNotice.value = ''
  try {
    const created = await dedicatedService.createDedicatedRentalService({
      offerId: payload.offer.offerId,
      offerVersion: payload.offer.version,
      name: payload.name || undefined,
      subdomain: payload.subdomain || undefined,
      idempotencyKey: createIdempotencyKey('create'),
    })
    bind(created.serviceId, path.value)
    createDialogOpen.value = false
    creating.value = false

    await runMigrationPipeline(created.serviceId, true)
    await refresh()
  } catch (err) {
    createDialogError.value = formatSubdomainError(err, 'dedicatedServer.createError')
  } finally {
    creating.value = false
  }
}

async function bindExistingService() {
  const targetId = pendingLinkServiceId.value
  if (!targetId || !unassignedServices.value.some(s => s.serviceId === targetId)) return
  bind(targetId, path.value)
  pendingLinkServiceId.value = undefined
  deploySummary.value = ''
  skippedClientModsNotice.value = ''
  const targetSvc = services.value.find((s) => s.serviceId === targetId)
  if (showMigrationPreview.value && targetSvc && canStart(targetSvc)) {
    await runMigrationPipeline(targetId, true)
    await refresh()
  }
}

function openUploadWorldDialog() {
  uploadWorldError.value = undefined
  if (!selectedUploadWorldPath.value && uploadableWorldChoices.value.length > 0) {
    selectedUploadWorldPath.value = uploadableWorldChoices.value[0].path
  }
  uploadWorldDialogOpen.value = true
}

async function confirmUploadWorld() {
  const service = activeService.value
  const sourcePath = selectedUploadWorldPath.value
  if (!service || !canStart(service) || !sourcePath || uploadingWorld.value) return
  uploadingWorld.value = true
  uploadWorldError.value = undefined
  errorMessage.value = undefined
  try {
    const res = await dedicatedService.uploadDedicatedRentalWorld({
      serviceId: service.serviceId,
      sourcePath,
    })
    const idx = services.value.findIndex((s) => s.serviceId === res.service.serviceId)
    if (idx >= 0) {
      services.value[idx] = { ...services.value[idx], ...res.service }
    }
    uploadWorldDialogOpen.value = false
    migrationCompleteNotice.value = t('dedicatedServer.uploadWorldSuccess', {
      size: formatBytes(res.sizeBytes),
    })
  } catch (err) {
    uploadWorldError.value = formatDedicatedError(err, 'dedicatedServer.uploadWorldError')
  } finally {
    uploadingWorld.value = false
  }
}

function unbindActiveServer() {
  if (!activeService.value) return
  unbind(activeService.value.serviceId)
  editingSubdomain.value = false
  deploySummary.value = ''
  skippedClientModsNotice.value = ''
}

async function downloadWorld(service: DedicatedRentalServiceRecord, source: 'canonical' | 'recovery' = 'canonical') {
  if (source === 'recovery' && !hasRecoveryCopy(service)) return
  downloading.value = true
  errorMessage.value = undefined
  try {
    const res = source === 'recovery'
      ? await dedicatedService.getDedicatedRentalWorldDownload(service.serviceId, { source, revisionId: service.recoverySnapshot!.revisionId })
      : await dedicatedService.getDedicatedRentalWorldDownload(service.serviceId)
    window.open(res.url, '_blank', 'noopener,noreferrer')
  } catch (err) {
    errorMessage.value = formatDedicatedError(err, 'dedicatedServer.downloadWorldError')
  } finally {
    downloading.value = false
  }
}

async function deployCurrentInstance() {
  const service = activeService.value
  if (!service || !canStart(service)) return
  deploying.value = true
  errorMessage.value = undefined
  deploySummary.value = ''
  skippedClientModsNotice.value = ''
  try {
    bind(service.serviceId, path.value)
    const res = await dedicatedService.deployInstanceToDedicatedRental({
      serviceId: service.serviceId,
      instancePath: path.value,
    })
    deploySummary.value = t('dedicatedServer.syncDone', {
      remote: res.remoteModCount,
      bundled: res.bundledModCount + res.bundledConfigCount,
      size: formatBytes(res.bundleSizeBytes),
    })
    if (res.skippedClientOnlyMods?.length) {
      const preview = res.skippedClientOnlyMods.slice(0, 5).join(', ')
      const suffix = res.skippedClientOnlyMods.length > 5 ? '…' : ''
      skippedClientModsNotice.value = t('dedicatedServer.skippedClientMods', {
        count: res.skippedClientOnlyMods.length,
        mods: `${preview}${suffix}`,
      })
    }
    await refresh()
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.syncError')
  } finally {
    deploying.value = false
  }
}

async function startActiveServer() {
  const service = activeService.value
  if (!service || !canStart(service)) return
  busy.value = true
  errorMessage.value = undefined
  try {
    bind(service.serviceId, path.value)
    await dedicatedService.startDedicatedRentalService(
      service.serviceId,
      createIdempotencyKey('start'),
    )
    await refresh()
  } catch (err) {
    errorMessage.value = formatDedicatedError(err, 'dedicatedServer.startError')
  } finally {
    busy.value = false
  }
}

async function stopActiveServer() {
  const service = activeService.value
  if (!service || !canStop(service)) return
  busy.value = true
  errorMessage.value = undefined
  try {
    const generation = service.activeAllocation?.generation ?? service.generation ?? 0
    await dedicatedService.stopDedicatedRentalService(
      service.serviceId,
      `stop-${service.serviceId}-g${generation}`,
      generation,
    )
    await refresh()
  } catch (err) {
    // The response can be lost even after release; refresh without replaying stop.
    await refresh()
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.stopError')
  } finally {
    busy.value = false
  }
}

function canStart(service: DedicatedRentalServiceRecord) {
  return service.status === 'active' && getDedicatedStagePresentation(service, t).canStart
}

function canStop(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  return getDedicatedStagePresentation(service, t).canStop && (stage === 'ready' || stage === 'enrolled')
}

function isTransitional(service: DedicatedRentalServiceRecord) {
  return service.saveStatus !== 'recovery_required' && shouldPollRental(service)
}

function startEditSubdomain(service: DedicatedRentalServiceRecord) {
  editingSubdomain.value = true
  editingSubdomainValue.value = service.subdomain || defaultSubdomain.value
  errorMessage.value = undefined
}

function cancelEditSubdomain() {
  editingSubdomain.value = false
  editingSubdomainValue.value = ''
}

async function saveSubdomain(service: DedicatedRentalServiceRecord) {
  const nextSubdomain = editingSubdomainValue.value.trim()
  if (!nextSubdomain) return
  savingSubdomain.value = true
  errorMessage.value = undefined
  try {
    const updated = await dedicatedService.updateDedicatedRentalSubdomain(
      service.serviceId,
      nextSubdomain,
    )
    const idx = services.value.findIndex((s) => s.serviceId === service.serviceId)
    if (idx >= 0) {
      services.value[idx] = { ...services.value[idx], ...updated }
    }
    editingSubdomain.value = false
  } catch (err) {
    errorMessage.value = formatSubdomainError(err, 'dedicatedServer.subdomainUpdateError')
  } finally {
    savingSubdomain.value = false
  }
}

function regionLabel(service: DedicatedRentalServiceRecord) {
  return resolveDedicatedOfferTierMeta(service.offer).regionLabel
}

function formatLoader(kind: string, version?: string) {
  const label = kind === 'neoforge' ? 'NeoForge' : kind.charAt(0).toUpperCase() + kind.slice(1)
  return version ? `${label} ${version}` : label
}

function formatDuration(totalSec: number) {
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`
  return `${s}s`
}

function primaryAddress(service: DedicatedRentalServiceRecord) {
  if (!isRentalLive(service)) return ''
  const byHostname = formatDedicatedServerAddress(service.activeAllocation, service)
  if (byHostname) return byHostname
  if (service.hostname) return service.hostname
  return formatDedicatedServerAddress(service.activeAllocation)
}

function rawIpAddress(service: DedicatedRentalServiceRecord) {
  return formatDedicatedServerAddress(service.activeAllocation)
}

function stageColor(service: DedicatedRentalServiceRecord) {
  return getDedicatedStagePresentation(service, t).color
}

function stageIcon(service: DedicatedRentalServiceRecord) {
  return getDedicatedStagePresentation(service, t).icon
}

function stageLabel(service: DedicatedRentalServiceRecord) {
  return getDedicatedStagePresentation(service, t).label
}

function stageHint(service: DedicatedRentalServiceRecord) {
  const { hint } = getDedicatedStagePresentation(service, t)
  const time = service.canonical?.committedAt
  const snapshot = time ? t('dedicatedServer.restorePoint', { time: formatDateTime(time) }) : t('dedicatedServer.noSnapshotYet')
  return `${hint} · ${snapshot}`
}

function formatMoney(currency: string, amountMinor: number) {
  return formatDedicatedMoney(currency, amountMinor, locale.value)
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`
}

function formatDateTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(locale.value)
}
</script>

<style scoped>
.together-hero-card {
  position: relative;
}

.together-hero-card--ready {
  border-color: rgba(34, 197, 94, 0.35);
}

.together-hero-card--transitional {
  border-color: rgba(245, 158, 11, 0.35);
}

.together-hero-card--error {
  border-color: rgba(239, 68, 68, 0.4);
}

.status-dot {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  flex-shrink: 0;
  background: rgba(var(--v-theme-on-surface), 0.32);
}

.status-dot--ready {
  background: #22c55e;
  box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.22);
}

.status-dot--transitional {
  background: #f59e0b;
  box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.22);
  animation: together-pulse 1.5s ease-in-out infinite;
}

.status-dot--error {
  background: #ef4444;
  box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.22);
}

@keyframes together-pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.55;
    transform: scale(0.88);
  }
}

.address-panel,
.progress-stepper,
.metric-tile,
.sub-panel,
.migration-check-item {
  background: rgba(var(--v-theme-on-surface), 0.04);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.migration-preview-card {
  border-radius: var(--card-radius, 16px);
  border: 1px solid rgba(34, 197, 94, 0.3);
}

.progress-step {
  background: rgba(var(--v-theme-on-surface), 0.03);
  border: 1px solid transparent;
  opacity: 0.6;
  transition: opacity 0.2s ease, border-color 0.2s ease, background-color 0.2s ease;
}

.progress-step--done {
  opacity: 0.92;
  border-color: rgba(34, 197, 94, 0.25);
}

.progress-step--active {
  opacity: 1;
  background: rgba(var(--v-theme-primary), 0.1);
  border-color: rgba(var(--v-theme-primary), 0.4);
}

.progress-step__index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  font-size: 10px;
  background: rgba(var(--v-theme-on-surface), 0.14);
}
</style>
