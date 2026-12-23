<template>
  <div class="server-catalog-page flex flex-col h-full w-full overflow-hidden">
    <!-- Top Header & Account-Mode Filter Bar -->
    <div class="sc-header px-6 pt-5 pb-4 flex flex-col gap-3.5 flex-shrink-0">
      <!-- Row 1: Brand Title & Right Action Controls -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3.5 min-w-0">
          <div class="sc-title-icon flex items-center justify-center rounded-xl flex-shrink-0">
            <v-icon color="primary" size="24">dns</v-icon>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h1 class="text-xl font-bold leading-tight m-0 tracking-tight">
                {{ tr('serverCatalog.title', 'Каталог серверів', 'Server Catalog') }}
              </h1>
              <span v-if="modeFilteredServers.length > 0" class="sc-count-badge">
                {{ modeFilteredServers.length }}
              </span>
            </div>
            <p class="text-xs opacity-65 m-0 mt-0.5 truncate">
              {{ tr('serverCatalog.subtitle', 'Обирай сервер із MeowLab API та грай в один клік', 'Browse verified Minecraft servers from MeowLab API and jump right in') }}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <span
            class="sc-mode-pill"
            :class="isLicensed ? 'is-licensed' : 'is-offline'"
          >
            <v-icon size="15" :color="isLicensed ? 'success' : 'warning'">
              {{ isLicensed ? 'verified_user' : 'no_accounts' }}
            </v-icon>
            <span>
              {{
                isLicensed
                  ? tr('serverCatalog.modeLicensed', 'Ліцензія · Ліцензійні сервери', 'Licensed Account · Official Servers')
                  : tr('serverCatalog.modeOffline', 'Без ліцензії · Піратські сервери', 'Offline Account · Cracked Servers')
              }}
            </span>
          </span>

          <button
            type="button"
            class="sc-action-btn"
            :disabled="loading"
            @click="onManualRefresh"
          >
            <v-icon size="16" :class="{ 'sc-spin': loading }">refresh</v-icon>
            <span>{{ tr('serverCatalog.refresh', 'Оновити', 'Refresh') }}</span>
          </button>

          <button
            type="button"
            class="sc-action-btn"
            @click="infoDialogOpen = true"
          >
            <span class="sc-api-dot" :class="`sc-api-dot--${apiInfo.status}`" />
            <v-icon size="16">info_outline</v-icon>
            <span>{{ tr('serverCatalog.infoBtn', 'Інформація', 'Info') }}</span>
          </button>
        </div>
      </div>

      <!-- Row 2: Wide Search Input + Sleek Segmented Sort Bar -->
      <div class="flex flex-wrap items-center gap-2.5">
        <div class="sc-search-wrap">
          <v-icon size="18" class="sc-search-icon">search</v-icon>
          <input
            v-model="searchQuery"
            type="text"
            class="sc-search-input"
            :placeholder="tr('serverCatalog.searchPlaceholder', 'Пошук сервера за назвою, IP або тегом...', 'Search servers by name, IP, or tag...')"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="sc-search-clear"
            @click="searchQuery = ''"
          >
            <v-icon size="15">close</v-icon>
          </button>
        </div>

        <div class="sc-sort-group" role="tablist">
          <button
            v-for="opt in sortOptions"
            :key="opt.value"
            type="button"
            role="tab"
            :aria-selected="sortBy === opt.value"
            class="sc-sort-btn"
            :class="{ 'is-active': sortBy === opt.value }"
            @click="sortBy = opt.value"
          >
            <v-icon size="14">{{ opt.icon }}</v-icon>
            <span>{{ opt.label }}</span>
          </button>
        </div>
      </div>

      <!-- Row 3: Online Filter across entire catalog -->
      <div class="sc-filters-bar">
        <div class="sc-filter-group">
          <span class="sc-filter-label">
            <v-icon size="14">people</v-icon>
            {{ tr('serverCatalog.filterOnlineLabel', 'Онлайн:', 'Online:') }}
          </span>
          <button
            v-for="opt in onlineFilterOptions"
            :key="opt.value"
            type="button"
            class="sc-filter-pill"
            :class="{ 'is-active': onlineFilter === opt.value }"
            @click="onlineFilter = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <!-- Row 4: Tag Filter Pills -->
      <div class="sc-tags-row">
        <button
          type="button"
          class="sc-filter-pill"
          :class="{ 'is-active': selectedTag === '' }"
          @click="selectedTag = ''"
        >
          <span>{{ tr('serverCatalog.allTags', 'Усі', 'All') }}</span>
          <span class="sc-pill-count">{{ filteredServers.length }}</span>
        </button>
        <button
          v-for="tag in popularTags"
          :key="tag"
          type="button"
          class="sc-filter-pill"
          :class="{ 'is-active': selectedTag === tag }"
          @click="selectedTag = selectedTag === tag ? '' : tag"
        >
          {{ tag }}
        </button>
      </div>
    </div>

    <v-divider />

    <!-- Scrollable Catalog Grid -->
    <div ref="scrollContainerRef" class="flex-1 overflow-y-auto px-6 py-5">
      <div v-if="loading && servers.length === 0" class="flex flex-col items-center justify-center py-16 gap-3 opacity-75">
        <v-progress-circular indeterminate color="primary" size="36" />
        <span class="text-sm">{{ tr('serverCatalog.loading', 'Завантаження каталогу серверів...', 'Loading server catalog...') }}</span>
      </div>

      <v-alert
        v-else-if="error && servers.length === 0"
        type="error"
        outlined
        class="max-w-xl mx-auto mt-8"
      >
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <span>{{ tr('serverCatalog.loadError', 'Не вдалося завантажити список серверів:', 'Failed to load server list:') }} {{ error }}</span>
          <v-btn small color="error" text @click="onManualRefresh">{{ tr('serverCatalog.retry', 'Повторити', 'Retry') }}</v-btn>
        </div>
      </v-alert>

      <div
        v-else-if="filteredServers.length === 0"
        class="flex flex-col items-center justify-center py-16 text-center opacity-75 gap-2"
      >
        <v-icon size="42">dns</v-icon>
        <div class="text-base font-semibold">
          {{ tr('serverCatalog.empty', 'Серверів за цими фільтрами не знайдено', 'No matching servers found') }}
        </div>
        <div class="text-xs opacity-70 max-w-md">
          {{
            isLicensed
              ? tr('serverCatalog.emptyLicensedHint', 'Спробуйте змінити пошуковий запит або скинути тег.', 'Try clearing your search query or selected tag.')
              : tr('serverCatalog.emptyOfflineHint', 'Для офлайн-акаунту показуються лише сервери без ліцензії. Скиньте пошук або увійдіть у Microsoft-акаунт для доступу до ліцензійних серверів.', 'Offline accounts only display cracked/non-licensed servers. Clear search or sign in with Microsoft for licensed servers.')
          }}
        </div>
      </div>

      <template v-else>
        <div class="sc-grid">
          <article
            v-for="server in renderedServers"
            :key="server.slug"
            v-memo="[
              server.slug,
              liveMap[server.slug]?.loading,
              liveMap[server.slug]?.online,
              liveMap[server.slug]?.playersOnline,
              liveMap[server.slug]?.ping,
              liveMap[server.slug]?.versionName,
              getMatchedInstance(server)?.path,
              copiedIp === server.ip,
            ]"
            class="sc-card flex flex-col justify-between pa-4 rounded-xl"
          >
            <div>
              <!-- Top Row: Icon + Name + Live Status -->
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-center gap-3 min-w-0">
                  <div class="sc-icon-wrap flex-shrink-0 rounded-lg overflow-hidden">
                    <img
                      :src="liveMap[server.slug]?.favicon || server.icon"
                      :alt="server.name"
                      width="48"
                      height="48"
                      class="w-full h-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <h2 class="text-base font-bold truncate m-0" :title="cleanServerName(server.name)">{{ cleanServerName(server.name) }}</h2>
                      <span v-if="server.verified" class="sc-verified-dot" title="Verified">✓</span>
                    </div>
                    <button
                      type="button"
                      class="sc-ip-pill mt-1"
                      :class="{ 'is-copied': copiedIp === server.ip }"
                      :title="tr('serverCatalog.copyIp', 'Скопіювати IP', 'Copy IP')"
                      @click.stop="copyIp(server.ip)"
                    >
                      <span class="font-mono truncate">{{ server.ip }}</span>
                      <span class="sc-copy-glyph">{{ copiedIp === server.ip ? '✓' : '⧉' }}</span>
                    </button>
                  </div>
                </div>

                <!-- Live Online Status (clean, no ping ms clutter) -->
                <div class="flex flex-col items-end flex-shrink-0">
                  <span
                    v-if="liveMap[server.slug]?.loading"
                    class="sc-live-pill is-loading"
                  >
                    ...
                  </span>
                  <span
                    v-else-if="liveMap[server.slug]?.online"
                    class="sc-live-pill is-online cursor-pointer"
                    :title="`${liveMap[server.slug].playersOnline} / ${liveMap[server.slug].playersMax}`"
                    @click.stop="pingOne(server, true, true)"
                  >
                    <span class="sc-dot" />
                    {{ liveMap[server.slug].playersOnline.toLocaleString() }}
                  </span>
                  <span
                    v-else-if="liveMap[server.slug]?.updatedAt && !liveMap[server.slug]?.online"
                    class="sc-live-pill is-offline cursor-pointer"
                    :title="tr('serverCatalog.retryPingHint', 'Натисни, щоб перевірити знову', 'Click to re-ping')"
                    @click.stop="pingOne(server, true, true)"
                  >
                    {{ tr('serverCatalog.offline', 'Офлайн', 'Offline') }}
                  </span>
                  <span
                    v-else-if="typeof server.onlineHint === 'number' && server.onlineHint > 0"
                    class="sc-live-pill is-online cursor-pointer opacity-85"
                    :title="tr('serverCatalog.cachedOnlineHint', 'Останній відомий онлайн · натисни для перевірки', 'Last known online · click to check')"
                    @click.stop="pingOne(server, true, true)"
                  >
                    <span class="sc-dot" />
                    ~{{ server.onlineHint.toLocaleString() }}
                  </span>
                  <span
                    v-else
                    class="sc-live-pill is-loading cursor-pointer"
                    @click.stop="pingOne(server, true, true)"
                  >
                    ...
                  </span>
                </div>
              </div>

              <!-- Short Description -->
              <p class="sc-desc text-xs opacity-80 mt-3 mb-3">
                {{ cleanServerDescription(server) }}
              </p>

              <!-- Meta Chips: Supported Versions + Rating + Country -->
              <div class="flex flex-wrap items-center gap-1.5 mb-3">
                <span class="sc-meta-pill sc-meta-pill--ver">
                  <span>{{ formatSupportedVersions(server, liveMap[server.slug]?.versionName) }}</span>
                </span>

                <span class="sc-meta-pill">
                  {{ server.country }}
                </span>

                <span v-if="server.rating" class="sc-meta-pill sc-meta-pill--rating">
                  ★ {{ server.rating.average }}/100
                </span>
              </div>

              <!-- Tags -->
              <div class="flex flex-wrap gap-1 mb-3">
                <span
                  v-for="tag in getDisplayTags(server)"
                  :key="tag"
                  class="sc-tag text-xs cursor-pointer"
                  @click="selectedTag = tag"
                >
                  #{{ tag }}
                </span>
              </div>
            </div>

            <!-- Native XMCL Footer Actions: Play / Connect to Instance / Create Instance -->
            <div class="pt-3 sc-card-foot flex items-center justify-between gap-2">
              <template v-if="getMatchedInstance(server)">
                <span class="text-xs text-green-400 flex items-center gap-1.5 truncate">
                  <v-icon size="14" color="success">check_circle</v-icon>
                  <span class="truncate">{{ getMatchedInstance(server)!.name || tr('serverCatalog.instanceReady', 'Екземпляр готовий', 'Instance ready') }}</span>
                </span>
                <div class="flex items-center gap-1.5 flex-shrink-0">
                  <v-btn
                    x-small
                    icon
                    :title="tr('serverCatalog.attachToInstance', 'Додати в інший екземпляр', 'Add to another instance')"
                    @click="openServerDialog(server, 'attach')"
                  >
                    <v-icon size="16">playlist_add</v-icon>
                  </v-btn>
                  <v-btn
                    small
                    depressed
                    color="primary"
                    class="sc-native-btn px-3"
                    @click="openExistingInstance(getMatchedInstance(server)!)"
                  >
                    <v-icon size="16" class="mr-1.5">play_arrow</v-icon>
                    <span>{{ tr('serverCatalog.playBtn', 'Грати', 'Play') }}</span>
                  </v-btn>
                </div>
              </template>
              <template v-else>
                <v-btn
                  small
                  text
                  class="sc-native-btn px-3"
                  :disabled="instances.length === 0"
                  @click="openServerDialog(server, 'attach')"
                >
                  <v-icon size="16" class="mr-1.5">link</v-icon>
                  <span>{{ tr('serverCatalog.attachBtn', 'До екземпляра', 'Add to Instance') }}</span>
                </v-btn>
                <v-btn
                  small
                  depressed
                  color="primary"
                  class="sc-native-btn px-3"
                  @click="openServerDialog(server, 'create')"
                >
                  <v-icon size="16" class="mr-1.5">add</v-icon>
                  <span>{{ tr('serverCatalog.createBtn', 'Створити', 'Create') }}</span>
                </v-btn>
              </template>
            </div>
          </article>
        </div>

        <!-- Numbered Pagination Bar (10 servers per page, 1..N) -->
        <div
          v-if="totalPages > 1"
          class="sc-pagination"
          role="navigation"
          :aria-label="tr('serverCatalog.paginationLabel', 'Сторінки каталогу', 'Catalog pagination')"
        >
          <div class="sc-pagination-info text-xs opacity-70">
            {{ pageRangeStart }}–{{ pageRangeEnd }} / {{ filteredServers.length }}
          </div>

          <div class="sc-pagination-controls">
            <button
              type="button"
              class="sc-page-btn"
              :disabled="currentPage <= 1"
              :title="tr('serverCatalog.firstPage', 'Перша сторінка', 'First page')"
              @click="goToPage(1)"
            >
              «
            </button>
            <button
              type="button"
              class="sc-page-btn"
              :disabled="currentPage <= 1"
              :title="tr('serverCatalog.prevPage', 'Попередня', 'Previous')"
              @click="goToPage(currentPage - 1)"
            >
              ‹
            </button>

            <template v-for="(item, idx) in paginationItems" :key="`p-${idx}-${item}`">
              <span v-if="item === '...'" class="sc-page-ellipsis">…</span>
              <button
                v-else
                type="button"
                class="sc-page-btn"
                :class="{ 'is-active': currentPage === item }"
                @click="goToPage(item)"
              >
                {{ item }}
              </button>
            </template>

            <button
              type="button"
              class="sc-page-btn"
              :disabled="currentPage >= totalPages"
              :title="tr('serverCatalog.nextPage', 'Наступна', 'Next')"
              @click="goToPage(currentPage + 1)"
            >
              ›
            </button>
            <button
              type="button"
              class="sc-page-btn"
              :disabled="currentPage >= totalPages"
              :title="tr('serverCatalog.lastPage', 'Остання сторінка', 'Last page')"
              @click="goToPage(totalPages)"
            >
              »
            </button>
          </div>

          <form class="sc-page-jump" @submit.prevent="submitPageJump">
            <input
              v-model="pageJumpInput"
              type="number"
              min="1"
              :max="totalPages"
              class="sc-page-input"
              :placeholder="`${currentPage}/${totalPages}`"
            />
            <button type="submit" class="sc-page-btn sc-page-go">
              {{ tr('serverCatalog.goPage', 'Перейти', 'Go') }}
            </button>
          </form>
        </div>
      </template>
    </div>

    <!-- Native XMCL Server Action Dialog: Create New Instance OR Connect to Existing Instance -->
    <v-dialog v-model="createDialogOpen" max-width="520">
      <v-card v-if="pendingServer" class="rounded-xl pa-2">
        <v-card-title class="flex items-center gap-3 pb-2">
          <div class="sc-icon-wrap rounded-lg overflow-hidden flex-shrink-0">
            <img
              :src="liveMap[pendingServer.slug]?.favicon || pendingServer.icon"
              :alt="cleanServerName(pendingServer.name)"
              class="w-full h-full object-cover"
            />
          </div>
          <div class="min-w-0">
            <div class="text-base font-bold truncate">
              {{ cleanServerName(pendingServer.name) }}
            </div>
            <div class="text-xs opacity-70 font-mono truncate">{{ pendingServer.ip }}</div>
          </div>
        </v-card-title>

        <v-tabs v-model="dialogTab" grow class="px-3 sc-dialog-tabs">
          <v-tab class="sc-dialog-tab">
            <v-icon size="17" class="mr-2">add_box</v-icon>
            <span>{{ tr('serverCatalog.tabCreate', 'Створити екземпляр', 'Create Instance') }}</span>
          </v-tab>
          <v-tab class="sc-dialog-tab" :disabled="instances.length === 0">
            <v-icon size="17" class="mr-2">link</v-icon>
            <span>{{ tr('serverCatalog.tabAttach', 'Підключити до екземпляра', 'Add to Instance') }} ({{ instances.length }})</span>
          </v-tab>
        </v-tabs>

        <v-divider class="mx-3" />

        <v-card-text class="pt-4 flex flex-col gap-3">
          <template v-if="dialogTab === 0">
            <p class="text-xs opacity-80 m-0">
              {{
                tr(
                  'serverCatalog.createDialogHint',
                  'XMCL створить новий екземпляр, одразу прив’яже його до адреси сервера та відкриє для запуску.',
                  'XMCL will create a new instance pre-configured for this server address and open it so you can play immediately.',
                )
              }}
            </p>

            <v-text-field
              v-model="createName"
              dense
              outlined
              hide-details
              :label="tr('serverCatalog.instanceNameLabel', 'Назва екземпляра', 'Instance Name')"
            />

            <v-select
              v-model="createMcVersion"
              :items="mcVersionOptions"
              dense
              outlined
              hide-details
              :label="tr('serverCatalog.mcVersionLabel', 'Версія Minecraft', 'Minecraft Version')"
            />

            <div class="text-xs opacity-70">
              {{ tr('serverCatalog.supportedLabel', 'Підтримувані версії сервера:', 'Server supported versions:') }}
              <strong>{{ formatSupportedVersions(pendingServer, liveMap[pendingServer.slug]?.versionName) }}</strong>
            </div>
          </template>

          <template v-else>
            <p class="text-xs opacity-80 m-0">
              {{
                tr(
                  'serverCatalog.attachDialogHint',
                  'Обери існуючий екземпляр — XMCL додасть цей сервер прямо у його список серверів (servers.dat) і відкриє екземпляр.',
                  'Pick an existing instance — XMCL will add this server directly into its multiplayer server list (servers.dat) and open it.',
                )
              }}
            </p>

            <div class="sc-instance-list">
              <button
                v-for="inst in instances"
                :key="inst.path"
                type="button"
                class="sc-instance-row"
                :class="{ 'is-selected': selectedAttachPath === inst.path }"
                @click="selectedAttachPath = inst.path"
              >
                <div class="flex items-center gap-2.5 min-w-0">
                  <v-icon size="20" :color="selectedAttachPath === inst.path ? 'primary' : undefined">
                    {{ selectedAttachPath === inst.path ? 'radio_button_checked' : 'radio_button_unchecked' }}
                  </v-icon>
                  <div class="min-w-0 text-left">
                    <div class="text-sm font-semibold truncate">{{ inst.name || inst.path }}</div>
                    <div class="text-xs opacity-65 truncate">
                      MC {{ inst.runtime?.minecraft || '?' }}
                      <template v-if="inst.runtime?.fabricLoader"> · Fabric</template>
                      <template v-else-if="inst.runtime?.forge"> · Forge</template>
                      <template v-else-if="inst.runtime?.neoForged"> · NeoForge</template>
                      <template v-else-if="inst.runtime?.quiltLoader"> · Quilt</template>
                    </div>
                  </div>
                </div>
              </button>
            </div>
          </template>

          <v-alert v-if="createError" type="error" dense text class="m-0 text-xs">
            {{ createError }}
          </v-alert>
          <v-alert v-if="attachSuccess" type="success" dense text class="m-0 text-xs">
            {{ attachSuccess }}
          </v-alert>
        </v-card-text>

        <v-card-actions class="px-4 pb-3 pt-2 gap-2">
          <v-spacer />
          <v-btn text class="sc-native-btn px-3" :disabled="creating" @click="createDialogOpen = false">
            {{ tr('serverCatalog.cancel', 'Скасувати', 'Cancel') }}
          </v-btn>
          <v-btn
            v-if="dialogTab === 0"
            color="primary"
            depressed
            class="sc-native-btn px-4"
            :loading="creating"
            :disabled="!createName.trim() || !createMcVersion"
            @click="confirmCreateInstance"
          >
            <v-icon size="16" class="mr-1.5">add</v-icon>
            <span>{{ tr('serverCatalog.confirmCreate', 'Створити і відкрити', 'Create & Open') }}</span>
          </v-btn>
          <v-btn
            v-else
            color="primary"
            depressed
            class="sc-native-btn px-4"
            :loading="creating"
            :disabled="!selectedAttachPath"
            @click="confirmAttachToInstance"
          >
            <v-icon size="16" class="mr-1.5">link</v-icon>
            <span>{{ tr('serverCatalog.confirmAttach', 'Підключити і відкрити', 'Add & Open') }}</span>
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- API Info & Status Dialog -->
    <v-dialog v-model="infoDialogOpen" max-width="580">
      <v-card class="rounded-xl pa-2">
        <v-card-title class="flex items-center justify-between gap-2 pb-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <v-icon color="primary">info</v-icon>
            <span class="text-base font-bold truncate">
              {{ tr('serverCatalog.infoTitle', 'Джерело серверів і стан MeowLab API', 'Server Source & MeowLab API Status') }}
            </span>
          </div>
          <v-chip
            x-small
            label
            :color="apiStatusColor"
            class="font-weight-bold"
          >
            {{ apiStatusLabel }}
          </v-chip>
        </v-card-title>

        <v-card-text class="pt-2 flex flex-col gap-4">
          <!-- Section 1: Live API Health -->
          <div class="sc-info-box rounded-lg pa-3">
            <div class="flex items-center justify-between gap-2 mb-2">
              <span class="text-xs font-bold uppercase opacity-75">
                {{ tr('serverCatalog.infoStatusSection', 'Стан API', 'API Status') }}
              </span>
              <v-btn
                x-small
                outlined
                :loading="loading"
                @click="refresh(true)"
              >
                <v-icon left x-small>network_check</v-icon>
                {{ tr('serverCatalog.infoCheckNow', 'Перевірити API', 'Check API') }}
              </v-btn>
            </div>

            <div class="sc-info-metrics">
              <div class="sc-info-metric">
                <span class="text-xs opacity-65">{{ tr('serverCatalog.infoEndpoint', 'Ендпоінт', 'Endpoint') }}</span>
                <span class="text-xs font-mono font-semibold truncate">{{ apiInfo.endpoint }}</span>
              </div>
              <div class="sc-info-metric">
                <span class="text-xs opacity-65">{{ tr('serverCatalog.infoLatency', 'Відповідь / HTTP', 'Latency / HTTP') }}</span>
                <span class="text-xs font-mono font-semibold">
                  <template v-if="apiInfo.latencyMs !== null">
                    {{ apiInfo.latencyMs }} ms · HTTP {{ apiInfo.httpStatus || 200 }}
                  </template>
                  <template v-else-if="apiInfo.status === 'cached'">
                    {{ tr('serverCatalog.infoFromCache', 'З локального кешу', 'From local cache') }}
                  </template>
                  <template v-else-if="apiInfo.errorMessage">
                    {{ apiInfo.errorMessage }}
                  </template>
                  <template v-else>—</template>
                </span>
              </div>
              <div class="sc-info-metric">
                <span class="text-xs opacity-65">{{ tr('serverCatalog.infoCatalogCount', 'Серверів у базі', 'Catalog servers') }}</span>
                <span class="text-xs font-semibold">
                  {{ apiInfo.totalServers }} ({{ apiInfo.licensedCount }} {{ tr('serverCatalog.infoLicShort', 'ліц.', 'lic.') }} / {{ apiInfo.offlineCount }} {{ tr('serverCatalog.infoOffShort', 'пір.', 'off.') }})
                </span>
              </div>
              <div class="sc-info-metric">
                <span class="text-xs opacity-65">{{ tr('serverCatalog.infoLastCheck', 'Остання перевірка', 'Last checked') }}</span>
                <span class="text-xs font-semibold">{{ formattedLastCheck }}</span>
              </div>
            </div>
          </div>

          <!-- Section 2: Where Servers Come From -->
          <div class="flex flex-col gap-1.5">
            <div class="text-xs font-bold uppercase opacity-75">
              {{ tr('serverCatalog.infoSourceSection', 'Звідки йдуть сервери', 'Where servers come from') }}
            </div>
            <p class="text-xs opacity-85 m-0 leading-relaxed">
              {{
                tr(
                  'serverCatalog.infoSourceDesc',
                  'Список серверів завантажується з відкритого публічного каталогу MeowLab (meowlab.fun) — некомерційного open-source проєкту спільноти на GitHub. Кожен сервер перевіряється на доступність, має реальну іконку, теги, підтримувані версії та режим доступу (ліцензія або без ліцензії).',
                  'Servers are fetched from the open public MeowLab catalog (meowlab.fun) — a non-commercial open-source community project on GitHub. Every listed server is checked for availability and includes verified icons, tags, supported versions, and access mode (licensed or offline).',
                )
              }}
            </p>
            <div class="flex items-center gap-2 flex-wrap mt-1">
              <v-btn x-small outlined href="https://meowlab.fun" target="_blank" rel="noopener">
                <v-icon left x-small>public</v-icon>
                meowlab.fun
              </v-btn>
              <v-btn x-small outlined :href="apiInfo.endpoint" target="_blank" rel="noopener">
                <v-icon left x-small>code</v-icon>
                /api/servers
              </v-btn>
              <v-btn x-small outlined href="https://github.com/BANSAFAn/meowproject" target="_blank" rel="noopener">
                <v-icon left x-small>open_in_new</v-icon>
                GitHub
              </v-btn>
            </div>
          </div>

          <!-- Section 3: How It Works -->
          <div class="flex flex-col gap-1.5">
            <div class="text-xs font-bold uppercase opacity-75">
              {{ tr('serverCatalog.infoHowSection', 'Як працює каталог і API', 'How the catalog & API work') }}
            </div>
            <ul class="sc-info-list text-xs opacity-85 m-0 pl-4 flex flex-col gap-1">
              <li>
                {{
                  tr(
                    'serverCatalog.infoStep1',
                    'XMCL отримує компактний JSON-список (1 235+ серверів) через відкритий REST API (без ключів і авторизації) та кешує його локально на 10 хвилин для миттєвого відкриття.',
                    'XMCL fetches a compact JSON list (1,235+ servers) from the public REST API (no API keys or auth) and caches it locally for 10 minutes for instant loading.',
                  )
                }}
              </li>
              <li>
                {{
                  tr(
                    'serverCatalog.infoStep2',
                    'Фільтр автоматично підлаштовується під активний акаунт: для Microsoft-ліцензії показуються лише ліцензійні сервери, для офлайн-акаунту — лише сервери без ліцензії.',
                    'The list automatically adapts to your active account: Microsoft accounts see licensed servers only, while offline accounts see non-licensed servers only.',
                  )
                }}
              </li>
              <li>
                {{
                  tr(
                    'serverCatalog.infoStep3',
                    'Каталог відображається сторінками по 10 серверів без лагів: пошук, теги та фільтр онлайну працюють по всій базі, а живий онлайн перевіряється легким міні-пінгом лише для поточної сторінки.',
                    'The catalog is paginated at 10 servers per page for lag-free browsing: search, tags, and online filters cover the entire database, while live status checks run only for the current page.',
                  )
                }}
              </li>
              <li>
                {{
                  tr(
                    'serverCatalog.infoStep4',
                    'Ти можеш або створити новий екземпляр під сервер, або підключити сервер прямо до вже існуючого екземпляра (додається у servers.dat) в один клік.',
                    'You can either create a new pre-configured instance for a server or add the server directly into any existing instance’s multiplayer list (servers.dat) in one click.',
                  )
                }}
              </li>
            </ul>
          </div>
        </v-card-text>

        <v-card-actions class="px-4 pb-3 pt-1">
          <v-spacer />
          <v-btn color="primary" depressed small @click="infoDialogOpen = false">
            {{ tr('serverCatalog.infoClose', 'Зрозуміло', 'Got it') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { kInstances } from '@/composables/instances'
import {
  CatalogServer,
  cleanServerDescription,
  cleanServerName,
  formatSupportedVersions,
  getServerAccessMode,
  pickRecommendedMinecraftVersion,
  useServerCatalog,
} from '@/composables/serverCatalog'
import { kUserContext } from '@/composables/user'
import { kLatestMinecraftVersion } from '@/composables/version'
import { injection } from '@/util/inject'
import type { Instance } from '@xmcl/instance'
import { AUTHORITY_MICROSOFT, InstanceServerInfoServiceKey, InstanceServiceKey } from '@xmcl/runtime-api'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

const { t, te, locale } = useI18n()
const router = useRouter()
const { userProfile } = injection(kUserContext)
const { instances, selectedInstance } = injection(kInstances)
const { release: latestRelease } = injection(kLatestMinecraftVersion)
const { createInstance } = useService(InstanceServiceKey)
const { addServer } = useService(InstanceServerInfoServiceKey)

const isUk = computed(() => String(locale.value || '').toLowerCase().startsWith('uk'))
const tr = (key: string, ukFallback: string, enFallback: string) =>
  te(key) ? t(key) : (isUk.value ? ukFallback : enFallback)

const isLicensed = computed(() => userProfile.value?.authority === AUTHORITY_MICROSOFT)

const {
  servers,
  loading,
  error,
  liveMap,
  apiInfo,
  refresh,
  pingOne,
  pingVisible,
  cancelPings,
} = useServerCatalog(locale)

const PAGE_SIZE = 10
const scrollContainerRef = ref<HTMLElement | null>(null)
const currentPage = ref(1)
const pageJumpInput = ref('')

const infoDialogOpen = ref(false)
const searchQuery = ref('')
const debouncedQuery = ref('')
const selectedTag = ref('')
const sortBy = ref<'online' | 'rating' | 'name'>('online')
const onlineFilter = ref<'all' | 'online' | '10' | '100' | '1000'>('all')
const copiedIp = ref('')

let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(searchQuery, (val) => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    debouncedQuery.value = (val || '').trim().toLowerCase()
    currentPage.value = 1
  }, 150)
})

const apiStatusColor = computed(() => {
  if (apiInfo.value.status === 'online') return 'success'
  if (apiInfo.value.status === 'cached') return 'info'
  if (apiInfo.value.status === 'error') return 'error'
  return 'grey'
})

const apiStatusLabel = computed(() => {
  if (apiInfo.value.status === 'online') return tr('serverCatalog.statusOnline', 'API Онлайн', 'API Online')
  if (apiInfo.value.status === 'cached') return tr('serverCatalog.statusCached', 'Кеш', 'Cached')
  if (apiInfo.value.status === 'error') return tr('serverCatalog.statusError', 'Помилка API', 'API Error')
  return tr('serverCatalog.statusIdle', 'Очікування', 'Idle')
})

const formattedLastCheck = computed(() => {
  const ts = apiInfo.value.lastCheckedAt
  if (!ts) return '—'
  try {
    return new Date(ts).toLocaleTimeString()
  } catch {
    return '—'
  }
})

const sortOptions = computed(() => [
  { value: 'online' as const, icon: 'people', label: tr('serverCatalog.sortOnline', 'Онлайн', 'Online') },
  { value: 'rating' as const, icon: 'star', label: tr('serverCatalog.sortRating', 'Рейтинг', 'Rating') },
  { value: 'name' as const, icon: 'sort_by_alpha', label: tr('serverCatalog.sortName', 'Назва', 'Name') },
])

const onlineFilterOptions = computed(() => [
  { value: 'all' as const, label: tr('serverCatalog.filterAll', 'Усі', 'All') },
  { value: 'online' as const, label: tr('serverCatalog.filterOnlineOnly', 'Онлайн', 'Online') },
  { value: '10' as const, label: '10+' },
  { value: '100' as const, label: '100+' },
  { value: '1000' as const, label: '1,000+' },
])

// Strict account-mode filter:
// Licensed Microsoft account -> licensed servers only
// Offline / non-Microsoft account -> offline / cracked servers only
const modeFilteredServers = computed(() => {
  const want = isLicensed.value ? 'license' : 'offline'
  return servers.value.filter((s) => getServerAccessMode(s) === want)
})

const IGNORE_TAGS = new Set(['server', 'minecraft server', 'ліцензія', 'без ліцензії', 'no-license'])

// Precomputed O(1) search & tag indices (zero per-keystroke allocations)
const serverIndex = computed(() => {
  const searchMap = new Map<string, string>()
  const tagsMap = new Map<string, string[]>()
  const lowerTagsMap = new Map<string, Set<string>>()
  for (const s of modeFilteredServers.value) {
    const cleanTags = (s.tags || []).filter((tg) => !IGNORE_TAGS.has(tg.toLowerCase())).slice(0, 5)
    tagsMap.set(s.slug, cleanTags)
    lowerTagsMap.set(s.slug, new Set((s.tags || []).map((t) => t.toLowerCase())))
    searchMap.set(s.slug, `${s.name} ${s.shortName} ${s.ip} ${s.tagline} ${(s.tags || []).join(' ')}`.toLowerCase())
  }
  return { searchMap, tagsMap, lowerTagsMap }
})

function getDisplayTags(server: CatalogServer): string[] {
  return serverIndex.value.tagsMap.get(server.slug) || []
}

const popularTags = computed(() => {
  const counts = new Map<string, number>()
  for (const tags of serverIndex.value.tagsMap.values()) {
    for (const tg of tags) {
      counts.set(tg, (counts.get(tg) || 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([tg]) => tg)
})

function getEffectiveOnline(server: CatalogServer, pings: Record<string, { online: boolean; playersOnline: number; updatedAt?: number }>): number {
  const live = pings[server.slug]
  if (live?.online && live.playersOnline >= 0) return live.playersOnline
  if (live?.updatedAt && !live.online) return -2
  if (typeof server.playersOnline === 'number' && server.playersOnline > 0) return server.playersOnline
  if (typeof server.onlineHint === 'number' && server.onlineHint > 0) return server.onlineHint
  return -1
}

const filteredServers = computed(() => {
  const q = debouncedQuery.value
  const tg = selectedTag.value.toLowerCase()
  const oFilter = onlineFilter.value
  const minPlayers = oFilter === 'all' ? -1 : oFilter === 'online' ? 1 : Number(oFilter)
  const { searchMap, lowerTagsMap } = serverIndex.value
  const pings = liveMap.value

  const list = modeFilteredServers.value.filter((s) => {
    if (tg && !lowerTagsMap.get(s.slug)?.has(tg)) return false
    if (q && !(searchMap.get(s.slug) || '').includes(q)) return false
    if (minPlayers >= 0) {
      const players = getEffectiveOnline(s, pings)
      if (players < minPlayers) return false
    }
    return true
  })

  return [...list].sort((a, b) => {
    if (sortBy.value === 'name') return a.name.localeCompare(b.name)
    if (sortBy.value === 'rating') {
      return (b.rating?.average ?? -1) - (a.rating?.average ?? -1) || a.name.localeCompare(b.name)
    }
    const oa = getEffectiveOnline(a, pings)
    const ob = getEffectiveOnline(b, pings)
    if (ob !== oa) return ob - oa
    const fa = a.featured ? 1 : 0
    const fb = b.featured ? 1 : 0
    return fb - fa || a.name.localeCompare(b.name)
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredServers.value.length / PAGE_SIZE)))

const safePage = computed(() => Math.min(Math.max(1, currentPage.value), totalPages.value))

const renderedServers = computed(() => {
  const start = (safePage.value - 1) * PAGE_SIZE
  return filteredServers.value.slice(start, start + PAGE_SIZE)
})

const pageRangeStart = computed(() =>
  filteredServers.value.length === 0 ? 0 : (safePage.value - 1) * PAGE_SIZE + 1,
)
const pageRangeEnd = computed(() =>
  Math.min(filteredServers.value.length, safePage.value * PAGE_SIZE),
)

const paginationItems = computed<Array<number | '...'>>(() => {
  const total = totalPages.value
  const cur = safePage.value
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const items: Array<number | '...'> = [1]
  const start = Math.max(2, cur - 1)
  const end = Math.min(total - 1, cur + 1)
  if (start > 2) items.push('...')
  for (let p = start; p <= end; p++) items.push(p)
  if (end < total - 1) items.push('...')
  items.push(total)
  return items
})

function goToPage(page: number) {
  const next = Math.min(Math.max(1, Math.floor(page)), totalPages.value)
  if (next === currentPage.value) return
  cancelPings()
  currentPage.value = next
  pageJumpInput.value = ''
  if (scrollContainerRef.value) scrollContainerRef.value.scrollTop = 0
}

function submitPageJump() {
  const parsed = Number(pageJumpInput.value)
  if (Number.isFinite(parsed) && parsed >= 1) {
    goToPage(parsed)
  }
}

// O(1) indexed instance lookup
const instanceLookup = computed(() => {
  const byHost = new Map<string, Instance>()
  const byName = new Map<string, Instance>()
  for (const inst of instances.value) {
    const h = inst.server?.host?.trim().toLowerCase()
    if (h && !byHost.has(h)) byHost.set(h, inst)
    const n = inst.name?.trim().toLowerCase()
    if (n && !byName.has(n)) byName.set(n, inst)
  }
  return { byHost, byName }
})

function getMatchedInstance(server: CatalogServer): Instance | undefined {
  const { byHost, byName } = instanceLookup.value
  return byHost.get(server.host.trim().toLowerCase()) || byName.get(server.name.trim().toLowerCase())
}

function openExistingInstance(inst: Instance) {
  selectedInstance.value = inst.path
  router.push('/')
}

function copyIp(ip: string) {
  try {
    navigator.clipboard?.writeText(ip)
    copiedIp.value = ip
    setTimeout(() => {
      if (copiedIp.value === ip) copiedIp.value = ''
    }, 1800)
  } catch {}
}

async function onManualRefresh() {
  cancelPings()
  await refresh(true)
  void pingVisible(renderedServers.value, true)
}

// Create / Attach Instance Dialog
const createDialogOpen = ref(false)
const dialogTab = ref(0)
const pendingServer = ref<CatalogServer | null>(null)
const createName = ref('')
const createMcVersion = ref('1.21.4')
const selectedAttachPath = ref('')
const creating = ref(false)
const createError = ref('')
const attachSuccess = ref('')

const mcVersionOptions = computed(() => {
  const base = ['1.21.5', '1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9']
  const rel = latestRelease.value?.id
  const set = new Set<string>(rel ? [rel, ...base] : base)
  if (createMcVersion.value) set.add(createMcVersion.value)
  return Array.from(set)
})

function openServerDialog(server: CatalogServer, mode: 'create' | 'attach' = 'create') {
  pendingServer.value = server
  dialogTab.value = mode === 'attach' && instances.value.length > 0 ? 1 : 0
  createName.value = cleanServerName(server.name)
  createMcVersion.value = pickRecommendedMinecraftVersion(
    server,
    latestRelease.value?.id || '1.21.4',
    liveMap.value[server.slug]?.versionName,
  )
  selectedAttachPath.value = selectedInstance.value || instances.value[0]?.path || ''
  createError.value = ''
  attachSuccess.value = ''
  createDialogOpen.value = true
}

async function confirmAttachToInstance() {
  if (!pendingServer.value || !selectedAttachPath.value) return
  creating.value = true
  createError.value = ''
  attachSuccess.value = ''
  try {
    const srv = pendingServer.value
    const rawFavicon = liveMap.value[srv.slug]?.favicon || ''
    const base64Icon = rawFavicon.startsWith('data:') ? rawFavicon.split(',')[1] : undefined
    await addServer({
      instancePath: selectedAttachPath.value,
      name: cleanServerName(srv.name),
      host: srv.host,
      port: srv.port && srv.port !== 25565 ? srv.port : undefined,
      icon: base64Icon,
      acceptTextures: 1,
    })
    selectedInstance.value = selectedAttachPath.value
    createDialogOpen.value = false
    router.push('/')
  } catch (e) {
    createError.value = e instanceof Error ? e.message : String(e)
  } finally {
    creating.value = false
  }
}

async function confirmCreateInstance() {
  if (!pendingServer.value || !createName.value.trim()) return
  creating.value = true
  createError.value = ''
  try {
    const srv = pendingServer.value
    const path = await createInstance({
      name: createName.value.trim(),
      runtime: {
        minecraft: createMcVersion.value,
      },
      server: {
        host: srv.host,
        port: srv.port || 25565,
      },
      icon: liveMap.value[srv.slug]?.favicon || srv.icon || '',
    })
    selectedInstance.value = path
    createDialogOpen.value = false
    router.push('/')
  } catch (e) {
    createError.value = e instanceof Error ? e.message : String(e)
  } finally {
    creating.value = false
  }
}

// Only ping the 10 servers on the current page (zero lag, cancels old page pings)
const renderedSlugsKey = computed(() => renderedServers.value.map((s) => s.slug).join(','))
watch(renderedSlugsKey, () => {
  if (renderedServers.value.length > 0) {
    void pingVisible(renderedServers.value, false)
  }
}, { immediate: true })

watch([selectedTag, sortBy, onlineFilter], () => {
  cancelPings()
  currentPage.value = 1
  if (scrollContainerRef.value) scrollContainerRef.value.scrollTop = 0
})

watch(totalPages, (maxPage) => {
  if (currentPage.value > maxPage) currentPage.value = maxPage
})

watch(locale, async () => {
  await refresh(false)
  void pingVisible(renderedServers.value, false)
})

watch(isLicensed, () => {
  cancelPings()
  selectedTag.value = ''
  onlineFilter.value = 'all'
  currentPage.value = 1
})

onMounted(async () => {
  await refresh(false)
  void pingVisible(renderedServers.value, false)
})

onBeforeUnmount(() => {
  cancelPings()
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<style scoped>
.sc-header {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.03) 0%, rgba(255, 255, 255, 0.0) 100%);
}

.sc-title-icon {
  width: 44px;
  height: 44px;
  background: linear-gradient(135deg, rgba(74, 222, 128, 0.16), rgba(56, 189, 248, 0.12));
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22);
}

.sc-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
  opacity: 0.85;
}

.sc-mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.sc-mode-pill.is-licensed {
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.32);
}

.sc-mode-pill.is-offline {
  background: rgba(245, 158, 11, 0.14);
  color: #fbbf24;
  border: 1px solid rgba(245, 158, 11, 0.34);
}

.sc-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
  color: inherit;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.11);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

.sc-action-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.22);
}

.sc-action-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.sc-action-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.sc-spin {
  animation: scSpin 0.8s linear infinite;
}

@keyframes scSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.sc-search-wrap {
  flex: 1 1 280px;
  min-width: 240px;
  max-width: 460px;
  height: 38px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.sc-search-wrap:focus-within {
  background: rgba(255, 255, 255, 0.075);
  border-color: rgba(74, 222, 128, 0.55);
  box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.12);
}

.sc-search-icon {
  opacity: 0.55;
  flex-shrink: 0;
}

.sc-search-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  color: inherit;
  font-size: 13px;
}

.sc-search-input::placeholder {
  color: rgba(255, 255, 255, 0.45);
}

.sc-search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.1);
  color: inherit;
  cursor: pointer;
  opacity: 0.75;
}

.sc-search-clear:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.18);
}

.sc-sort-group {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  gap: 2px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.09);
}

.sc-sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: 9px;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.7;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, opacity 0.15s ease, color 0.15s ease;
}

.sc-sort-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.06);
}

.sc-sort-btn.is-active {
  opacity: 1;
  background: rgba(74, 222, 128, 0.18);
  color: #4ade80;
  box-shadow: inset 0 0 0 1px rgba(74, 222, 128, 0.32);
}

.sc-filters-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
}

.sc-filter-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.sc-filter-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
  opacity: 0.72;
  margin-right: 2px;
}

.sc-scan-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.14);
  border: 1px solid rgba(59, 130, 246, 0.34);
}

.sc-scan-stop {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  padding: 0 2px;
  opacity: 0.75;
}

.sc-scan-stop:hover {
  opacity: 1;
}

.sc-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 20px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.09);
}

.sc-pagination-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.sc-page-btn {
  min-width: 32px;
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.11);
  background: rgba(255, 255, 255, 0.05);
  color: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.sc-page-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.24);
}

.sc-page-btn.is-active {
  background: rgba(74, 222, 128, 0.2);
  color: #4ade80;
  border-color: rgba(74, 222, 128, 0.45);
}

.sc-page-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.sc-page-ellipsis {
  padding: 0 4px;
  opacity: 0.55;
  font-size: 12px;
}

.sc-page-jump {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sc-page-input {
  width: 68px;
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: inherit;
  font-size: 12px;
  text-align: center;
  outline: none;
}

.sc-page-input:focus {
  border-color: rgba(74, 222, 128, 0.5);
}

.sc-tags-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.sc-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: inherit;
  opacity: 0.78;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.09);
  cursor: pointer;
  transition: all 0.14s ease;
}

.sc-filter-pill:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(255, 255, 255, 0.2);
}

.sc-filter-pill.is-active {
  opacity: 1;
  background: rgba(74, 222, 128, 0.18);
  color: #4ade80;
  border-color: rgba(74, 222, 128, 0.42);
}

.sc-pill-count {
  font-size: 11px;
  opacity: 0.8;
}

.sc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 14px;
}

.sc-card {
  background: var(--color-sidebar-bg, rgba(255, 255, 255, 0.04));
  border: 1px solid rgba(255, 255, 255, 0.08);
  contain: layout style paint;
  content-visibility: auto;
  contain-intrinsic-size: 238px;
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
}

.sc-card:hover {
  transform: translateY(-2px);
  border-color: var(--color-primary, rgba(74, 222, 128, 0.45));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
}

.sc-native-btn {
  text-transform: none !important;
  letter-spacing: 0 !important;
  font-weight: 600 !important;
  border-radius: 8px !important;
  padding: 0 12px !important;
}

.sc-native-btn :deep(.v-btn__content) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.sc-dialog-tab {
  text-transform: none !important;
  letter-spacing: 0 !important;
  font-weight: 600 !important;
  padding: 0 16px !important;
  gap: 8px;
}

.sc-instance-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 240px;
  overflow-y: auto;
  padding-right: 4px;
}

.sc-instance-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.035);
  color: inherit;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.sc-instance-row:hover {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.2);
}

.sc-instance-row.is-selected {
  background: rgba(74, 222, 128, 0.12);
  border-color: rgba(74, 222, 128, 0.45);
}

.sc-verified-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  font-size: 10px;
  font-weight: 800;
  background: rgba(34, 197, 94, 0.2);
  color: #4ade80;
  flex-shrink: 0;
}

.sc-copy-glyph {
  font-size: 11px;
  line-height: 1;
  opacity: 0.8;
}

.sc-ready-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22c55e;
  flex-shrink: 0;
}

.sc-card-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 9px;
  border: none;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: filter 0.14s ease, transform 0.1s ease;
}

.sc-card-btn:hover {
  filter: brightness(1.1);
}

.sc-card-btn:active {
  transform: scale(0.97);
}

.sc-card-btn--play {
  background: #22c55e;
  color: #052e16;
}

.sc-card-btn--create {
  background: rgba(59, 130, 246, 0.22);
  color: #93c5fd;
  border: 1px solid rgba(59, 130, 246, 0.38);
}

.sc-icon-wrap {
  width: 48px;
  height: 48px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.sc-ip-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  opacity: 0.78;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.14s ease;
}

.sc-ip-pill:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(255, 255, 255, 0.2);
}

.sc-ip-pill.is-copied {
  opacity: 1;
  color: #4ade80;
  border-color: rgba(74, 222, 128, 0.4);
  background: rgba(74, 222, 128, 0.12);
}

.sc-meta-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.sc-meta-pill--ver {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.12);
  border-color: rgba(59, 130, 246, 0.28);
}

.sc-meta-pill--rating {
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.14);
  border-color: rgba(245, 158, 11, 0.32);
}

.sc-desc {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.45;
  height: 2.9em;
  max-height: 2.9em;
  word-break: break-word;
}

.sc-live-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.sc-live-pill.is-online {
  background: rgba(34, 197, 94, 0.16);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.35);
}

.sc-live-pill.is-offline {
  background: rgba(239, 68, 68, 0.12);
  color: #f87171;
  border: 1px solid rgba(239, 68, 68, 0.28);
}

.sc-live-pill.is-loading {
  background: rgba(255, 255, 255, 0.08);
  color: inherit;
  opacity: 0.7;
}

.sc-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22c55e;
  margin-right: 5px;
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.8);
}

.sc-tag {
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  opacity: 0.75;
}

.sc-tag:hover {
  opacity: 1;
}

.sc-card-foot {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.sc-api-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.sc-api-dot--online {
  background: #22c55e;
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.8);
}

.sc-api-dot--cached {
  background: #38bdf8;
}

.sc-api-dot--error {
  background: #ef4444;
}

.sc-api-dot--idle {
  background: #9ca3af;
}

.sc-info-box {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.sc-info-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}

.sc-info-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sc-info-list li {
  line-height: 1.45;
}
</style>
