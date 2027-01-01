<template>
  <div class="bp-library-root flex-1 flex flex-col justify-between overflow-hidden relative">
    <div v-if="backdropUrl" class="bp-backdrop">
      <transition :name="performanceMode ? undefined : 'fade-transition'">
        <div :key="backdropUrl" class="bp-backdrop-inner">
          <video
            v-if="isVideoBackdrop"
            :src="backdropUrl"
            class="bp-backdrop-ambient"
            autoplay
            loop
            muted
            playsinline
          />
          <img
            v-else
            :src="backdropUrl"
            class="bp-backdrop-ambient"
            :class="{ 'bp-backdrop-ambient--icon': isIconBackdrop }"
            alt=""
            @error="backdropLoadFailed = true"
          >
        </div>
      </transition>
      <div class="bp-backdrop-overlay" />
    </div>

    <!-- Hero Showcase of Current Selected Instance -->
    <div class="bp-hero relative z-10">
      <div v-if="currentInstance && currentInstance.path" class="bp-hero-card mx-10">
        <div class="bp-hero-icon-wrap">
          <div class="bp-hero-icon-glow" />
          <img
            :src="heroFavicon"
            class="bp-hero-icon"
            alt=""
          >
        </div>

        <div class="bp-hero-info">
          <h1 class="bp-hero-title">
            {{ heroName }}
          </h1>

          <div class="bp-hero-chips">
            <!-- Bedrock Edition Chips -->
            <template v-if="isBedrockInstance">
              <span class="bp-chip bp-chip--primary">
                <v-icon size="16">view_in_ar</v-icon>
                {{ t('instances.editionBedrock') }}
              </span>
              <span v-if="!bedrockSupported" class="bp-chip text-warning">
                <v-icon size="16">warning</v-icon>
                {{ t('instances.editionBedrockWindowsOnly') }}
              </span>
              <span v-else-if="bedrockInstallation.installed" class="bp-chip text-success">
                <v-icon size="16">check_circle</v-icon>
                {{ t('bedrock.installed', { version: bedrockInstallation.version || '—' }) }}
              </span>
              <span v-else class="bp-chip text-warning">
                <v-icon size="16">download</v-icon>
                {{ t('bedrock.install') }}
              </span>
            </template>

            <!-- Java Edition Chips -->
            <template v-else>
              <span v-if="currentInstance.runtime.minecraft" class="bp-chip bp-chip--primary">
                <img :src="BuiltinImages.minecraft" class="w-4 h-4 object-contain inline-block mr-1" alt="" />
                Minecraft {{ currentInstance.runtime.minecraft }}
              </span>
              <span v-if="modLoaderBadge" class="bp-chip">
                <img v-if="modLoaderImage" :src="modLoaderImage" class="w-4 h-4 object-contain inline-block mr-1" alt="" />
                <v-icon v-else size="16">extension</v-icon>
                {{ modLoaderBadge }}
              </span>
            </template>

            <span v-if="currentInstance.server" class="bp-chip">
              <v-icon size="16">dns</v-icon>
              {{ currentInstance.server.host }}:{{ currentInstance.server.port }}
            </span>
            <span v-if="currentInstance.playtime" class="bp-chip">
              <v-icon size="16">schedule</v-icon>
              {{ formatPlaytime(currentInstance.playtime) }}
            </span>
            <span
              v-if="currentInstanceFolder"
              class="bp-chip"
              :style="currentInstanceFolder.color ? { borderColor: getBaseColor(currentInstanceFolder.color) } : {}"
            >
              <v-icon size="16" :style="currentInstanceFolder.color ? { color: getBaseColor(currentInstanceFolder.color) } : {}">
                folder
              </v-icon>
              {{ currentInstanceFolder.name }}
            </span>
          </div>

          <div class="bp-hero-actions">
            <!-- Row 1: Primary Actions -->
            <div class="bp-hero-actions-main">
              <!-- Bedrock Install Button if Bedrock not installed -->
              <button
                v-if="isBedrockInstance && !bedrockInstallation.installed"
                type="button"
                class="bp-play-btn"
                :disabled="bedrockInstalling || !bedrockSupported"
                tabindex="0"
                data-gamepad-focusable
                @click="onInstallBedrock"
              >
                <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
                <v-progress-circular
                  v-if="bedrockInstalling"
                  indeterminate
                  size="20"
                  width="3"
                  color="white"
                />
                <v-icon v-else size="24">get_app</v-icon>
                <span>{{ t('bedrock.install') }}</span>
              </button>

              <!-- Game Running: Stop & Force Close Buttons -->
              <template v-else-if="isRunning(currentInstance.path)">
                <button
                  type="button"
                  class="bp-play-btn bp-play-btn--stop"
                  :disabled="stoppingGame"
                  tabindex="0"
                  data-gamepad-focusable
                  @click="onStopGame(false)"
                >
                  <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
                  <v-icon size="24">stop</v-icon>
                  <span>{{ t('bigPicture.stopGame') }}</span>
                </button>

                <button
                  type="button"
                  class="bp-sec-btn bp-sec-btn--kill"
                  :disabled="stoppingGame"
                  tabindex="0"
                  data-gamepad-focusable
                  :title="t('bigPicture.forceKillHint')"
                  @click="onStopGame(true)"
                >
                  <v-icon size="20" color="error">power_settings_new</v-icon>
                  <span>{{ t('bigPicture.forceKill') }}</span>
                </button>
              </template>

              <!-- Game Launching: Cancel Launch Button -->
              <button
                v-else-if="isLaunching(currentInstance.path)"
                type="button"
                class="bp-play-btn opacity-85 hover:opacity-100"
                tabindex="0"
                data-gamepad-focusable
                @click="onCancelLaunch"
              >
                <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
                <v-progress-circular
                  indeterminate
                  size="20"
                  width="3"
                  color="white"
                />
                <span>{{ t('launch.cancel') }}</span>
              </button>

              <!-- Large Play Button (reflects actual launch facade state when busy/installing) -->
              <button
                v-else
                type="button"
                class="bp-play-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="onPlayClick"
              >
                <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
                <v-progress-circular
                  v-if="launchButtonLoading"
                  indeterminate
                  size="20"
                  width="3"
                  color="white"
                />
                <v-icon v-else size="24">{{ launchButtonIcon || 'play_arrow' }}</v-icon>
                <span>{{ playButtonText }}</span>
              </button>

              <!-- Instance Settings Button -->
              <button
                type="button"
                class="bp-sec-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="onOpenSettings"
              >
                <span v-if="gamepadActive" class="bp-glyph bp-glyph--x">{{ buttonXLabel }}</span>
                <v-icon size="20">settings</v-icon>
                <span>{{ t('bigPicture.instanceSettings') }}</span>
              </button>

              <!-- Open Folder Button -->
              <button
                type="button"
                class="bp-sec-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="onOpenFolder"
              >
                <span v-if="gamepadActive" class="bp-glyph bp-glyph--y">{{ buttonYLabel }}</span>
                <v-icon size="20">folder_open</v-icon>
                <span>{{ t('bigPicture.openFolder') }}</span>
              </button>

              <button
                type="button"
                class="bp-sec-btn"
                :class="isCurrentFavorite ? '!border-amber-400/60 !bg-amber-500/15 !text-amber-300' : ''"
                tabindex="0"
                data-gamepad-focusable
                :title="isCurrentFavorite ? t('bigPicture.unfavorite') : t('bigPicture.favorite')"
                @click="onToggleCurrentFavorite"
              >
                <v-icon size="20" :color="isCurrentFavorite ? 'amber' : undefined">
                  {{ isCurrentFavorite ? 'star' : 'star_border' }}
                </v-icon>
                <span>{{ isCurrentFavorite ? t('bigPicture.favorited') : t('bigPicture.favorite') }}</span>
              </button>

              <button
                type="button"
                class="bp-sec-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="emit('open-background')"
              >
                <v-icon size="20">wallpaper</v-icon>
                <span>{{ t('bigPicture.changeBackground') }}</span>
              </button>

              <!-- Delete Instance Button -->
              <button
                type="button"
                class="bp-sec-btn hover:!border-red-500/50 hover:!text-red-400"
                tabindex="0"
                data-gamepad-focusable
                :title="t('instance.delete')"
                @click="openDeleteConfirm"
              >
                <v-icon size="20" color="error">delete</v-icon>
                <span>{{ t('instance.delete') }}</span>
              </button>
            </div>

            <!-- Row 2: Console Game Content Strip (Mods, Shaders, Saves, Blueprints) -->
            <div v-if="!isBedrockInstance" class="bp-content-strip">
              <button
                type="button"
                class="bp-content-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="emit('open-mods')"
              >
                <v-icon size="18">extension</v-icon>
                <span>{{ t('mod.name', 2) }}</span>
              </button>

              <button
                type="button"
                class="bp-content-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="resourcePacksDrawer = true"
              >
                <v-icon size="18">palette</v-icon>
                <span>{{ t('resourcepack.name', 2) }}</span>
              </button>

              <!-- Manage Shaders Button -->
              <button
                type="button"
                class="bp-content-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="shadersDrawer = true"
              >
                <v-icon size="18">wb_sunny</v-icon>
                <span>{{ t('shaderPack.name', 2) }}</span>
              </button>

              <!-- Manage Maps Button -->
              <button
                type="button"
                class="bp-content-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="savesDrawer = true"
              >
                <v-icon size="18">map</v-icon>
                <span>{{ t('save.name', 2) }}</span>
              </button>

              <button
                type="button"
                class="bp-content-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="blueprintsDrawer = true"
              >
                <v-icon size="18">view_in_ar</v-icon>
                <span>{{ t('blueprint.name', 2) }}</span>
              </button>

              <button
                type="button"
                class="bp-content-btn"
                tabindex="0"
                data-gamepad-focusable
                @click="screenshotsDrawer = true"
              >
                <v-icon size="18">photo_library</v-icon>
                <span>{{ t('screenshots.gallery') }}</span>
                <span v-if="screenshotUrls.length > 0" class="bp-content-count">
                  {{ screenshotUrls.length }}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- No instances empty state: High-end Console Welcome Hero -->
      <div v-else class="relative flex flex-col items-center justify-center w-full py-16 px-6 text-center select-none">
        <!-- Ambient radial glow behind the emblem -->
        <div class="absolute w-72 h-72 rounded-full bg-primary/15 blur-3xl pointer-events-none -z-10" />

        <!-- Console Controller Icon Emblem -->
        <div class="relative w-28 h-28 rounded-3xl bg-gradient-to-br from-white/10 to-white/[0.02] border border-[var(--color-border)] flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.6)] mb-6">
          <div class="absolute inset-0 rounded-3xl bg-primary/10 blur-md pointer-events-none" />
          <v-icon size="56" color="primary">sports_esports</v-icon>
        </div>

        <!-- Typography -->
        <h2 class="text-3xl sm:text-4xl font-extrabold text-white tracking-tight my-0">
          {{ t('bigPicture.noInstances') }}
        </h2>
        <p class="text-sm sm:text-base text-white/60 max-w-lg mx-auto leading-relaxed mt-1 mb-8">
          {{ t('bigPicture.createFirstInstance') }}
        </p>

        <!-- Action Buttons with ample spacing -->
        <div class="flex items-center justify-center gap-4 flex-wrap mt-6">
          <button
            type="button"
            class="bp-play-btn !px-8 !py-3.5 !h-14 font-extrabold text-lg flex items-center gap-3 rounded-2xl shadow-[0_8px_32px_rgba(var(--v-theme-primary),0.4)]"
            tabindex="0"
            data-gamepad-focusable
            @click="openAddInstance()"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--a !text-xs">{{ buttonALabel }}</span>
            <v-icon size="24">add_circle</v-icon>
            <span>{{ t('bigPicture.addInstance') }}</span>
          </button>

          <button
            type="button"
            class="bp-sec-btn !px-6 !py-3.5 !h-14 font-bold text-base flex items-center gap-2.5 rounded-2xl"
            tabindex="0"
            data-gamepad-focusable
            @click="emit('browse-market')"
          >
            <v-icon size="22" color="primary">storefront</v-icon>
            <span>{{ t('bigPicture.discover') }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Horizontal Shelf / Carousel of Instances -->
    <div class="bp-shelf relative z-10 mx-8 mb-1 mt-1">
      <div class="bp-shelf-header">
        <div class="flex items-center justify-between gap-3 min-w-0 w-full flex-wrap">
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <span class="bp-shelf-title shrink-0">
              {{ t('bigPicture.recentInstances') }} ({{ displayInstances.length }})
            </span>

            <div v-if="folderTabs.length > 0 || currentInstance" class="bp-folder-tabs">
              <button
                v-for="folder in folderTabs"
                :key="folder.id"
                type="button"
                class="bp-folder-tab"
                :class="{ 'active': selectedFolderId === folder.id }"
                tabindex="0"
                data-gamepad-focusable
                @click="selectFolder(folder.id)"
                @keydown.enter.prevent="selectFolder(folder.id)"
              >
                <v-icon size="14" :style="folder.color ? { color: folder.color } : {}">
                  {{ folder.icon }}
                </v-icon>
                <span>{{ folder.name }}</span>
                <span class="bp-folder-tab-count">({{ folder.count }})</span>
              </button>

              <button
                v-if="currentInstance"
                type="button"
                class="bp-folder-tab bp-folder-tab--add"
                tabindex="0"
                data-gamepad-focusable
                :title="t('bigPicture.createFolder')"
                @click="openCreateFolderDialog"
                @keydown.enter.prevent="openCreateFolderDialog"
              >
                <v-icon size="14">add</v-icon>
                <span>{{ t('bigPicture.createFolder') }}</span>
              </button>
            </div>
          </div>

          <div class="bp-shelf-tools shrink-0">
            <div v-if="showShelfSearch" class="bp-shelf-search">
              <v-icon size="15" class="text-white/50">search</v-icon>
              <input
                ref="shelfSearchInputRef"
                v-model="shelfSearch"
                type="text"
                class="bp-shelf-search-input"
                :placeholder="t('shared.filter')"
                data-gamepad-focusable
                @keydown.escape.stop="closeShelfSearch"
              />
              <button
                v-if="shelfSearch"
                type="button"
                class="bp-shelf-search-clear"
                @click="shelfSearch = ''"
              >
                <v-icon size="14">close</v-icon>
              </button>
            </div>

            <button
              type="button"
              class="bp-folder-tab"
              :class="{ active: showShelfSearch || !!shelfSearch }"
              tabindex="0"
              data-gamepad-focusable
              :title="t('shared.filter')"
              @click="toggleShelfSearch"
            >
              <v-icon size="14">search</v-icon>
            </button>

            <button
              v-if="displayInstances.length > 1"
              type="button"
              class="bp-folder-tab"
              tabindex="0"
              data-gamepad-focusable
              :title="t('bigPicture.randomInstance')"
              @click="pickRandomInstance"
            >
              <v-icon size="14">casino</v-icon>
            </button>

            <button
              type="button"
              class="bp-folder-tab"
              tabindex="0"
              data-gamepad-focusable
              :title="t('bigPicture.sortInstances')"
              @click="cycleLibrarySort"
            >
              <v-icon size="14">sort</v-icon>
              <span>{{ activeSortLabel }}</span>
            </button>
          </div>
        </div>
      </div>

      <div
        ref="carouselRef"
        class="bp-carousel"
        role="region"
        :aria-label="t('bigPicture.recentInstances')"
        @wheel="onCarouselWheel"
      >
        <div
          v-for="(inst, idx) in displayInstances"
          :id="'bp-card-' + idx"
          :key="inst.path"
          class="bp-card"
          :class="{
            'selected': inst.path === selectedPath,
            'is-running': isRunning(inst.path),
            'is-launching': isLaunching(inst.path),
          }"
          role="button"
          tabindex="0"
          data-gamepad-focusable
          :aria-label="inst.name || t('instance.name')"
          @click="onCardActivate(inst.path)"
          @keydown.enter.prevent="onCardActivate(inst.path)"
          @keydown.space.prevent="selectInstance(inst.path)"
          @focus="selectInstance(inst.path)"
        >
          <div class="bp-card-image-wrap">
            <img
              :src="instanceIconMap.get(inst.path) || ''"
              class="bp-card-image"
              alt=""
              loading="lazy"
            >
            <div v-if="favoriteSet.has(inst.path)" class="bp-card-fav-badge">
              <v-icon size="13" color="amber">star</v-icon>
            </div>
            <div v-if="isRunning(inst.path)" class="bp-card-status-badge bp-card-status-badge--running">
              <span class="bp-status-pulse-dot" />
              <span>{{ t('bigPicture.running') }}</span>
            </div>
            <div v-else-if="isLaunching(inst.path)" class="bp-card-status-badge bp-card-status-badge--launching">
              <v-icon size="11" class="animate-spin" color="white">sync</v-icon>
              <span>{{ t('bigPicture.launching') }}</span>
            </div>
          </div>
          <div class="bp-card-info">
            <div class="bp-card-name" :title="inst.name">
              {{ inst.name || 'Minecraft' }}
            </div>
            <div class="bp-card-meta flex items-center justify-between">
              <span v-if="inst.edition === 'bedrock'" class="text-primary font-bold">
                {{ t('instances.editionBedrock') }}
              </span>
              <span v-else>{{ inst.runtime.minecraft ? `MC ${inst.runtime.minecraft}` : t('bigPicture.defaultVersion') }}</span>
              <span
                v-if="instanceFolderMap.get(inst.path)"
                class="bp-card-folder-badge"
                :style="instanceFolderMap.get(inst.path)?.color ? { color: instanceFolderMap.get(inst.path)?.color } : {}"
                :title="instanceFolderMap.get(inst.path)?.name"
              >
                <v-icon size="11">folder</v-icon>
                <span>{{ instanceFolderMap.get(inst.path)?.name }}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- Add Instance Card -->
        <div
          class="bp-card bp-card--add"
          role="button"
          tabindex="0"
          data-gamepad-focusable
          :aria-label="t('bigPicture.addInstance')"
          @click="openAddInstance()"
          @keydown.enter.prevent="openAddInstance()"
          @keydown.space.prevent="openAddInstance()"
        >
          <div class="bp-card--add-icon">
            <v-icon size="28">add</v-icon>
          </div>
          <div class="bp-card--add-label">
            {{ t('bigPicture.addInstance') }}
          </div>
        </div>
      </div>
    </div>

    <BigPictureResourcePacksDrawer
      v-if="resourcePacksDrawer"
      v-model="resourcePacksDrawer"
      @browse-market="emit('browse-market', 'resourcepack')"
    />
    <BigPictureShadersDrawer
      v-if="shadersDrawer"
      v-model="shadersDrawer"
      @browse-market="emit('browse-market', 'shader')"
    />
    <BigPictureSavesDrawer
      v-if="savesDrawer"
      v-model="savesDrawer"
      @browse-market="emit('browse-market', 'datapack')"
    />
    <BigPictureBlueprintsDrawer
      v-if="blueprintsDrawer"
      v-model="blueprintsDrawer"
    />
    <BigPictureScreenshotsDrawer
      v-if="screenshotsDrawer"
      v-model="screenshotsDrawer"
      :urls="screenshotUrls"
      :key="selectedPath"
      :instance-name="heroName"
      @set-background="onScreenshotSetBackground"
    />

    <!-- Create Folder Dialog -->
    <v-dialog v-model="createFolderDialog" max-width="480">
      <div class="bp-subpage-card !m-0 !p-6 flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
            <v-icon color="primary" size="24">create_new_folder</v-icon>
          </div>
          <div>
            <h3 class="text-xl font-bold text-white">{{ t('bigPicture.createFolder') }}</h3>
            <div class="text-xs text-white/50">{{ t('bigPicture.folderName') }}</div>
          </div>
        </div>

        <v-text-field
          v-model="newFolderName"
          :placeholder="t('bigPicture.folderName')"
          variant="outlined"
          density="comfortable"
          rounded="lg"
          autofocus
          hide-details
          class="bg-white/5"
          data-gamepad-focusable
          @keydown.enter="onConfirmCreateFolder"
        />

        <div class="flex flex-col gap-2">
          <span class="text-xs font-semibold text-white/70">{{ t('bigPicture.folderColor') }}</span>
          <div class="flex items-center gap-2 flex-wrap" role="radiogroup" :aria-label="t('bigPicture.folderColor')">
            <button
              v-for="color in folderColorPresets"
              :key="color"
              type="button"
              role="radio"
              :aria-checked="newFolderColor === color"
              :aria-label="`${t('bigPicture.folderColor')} ${color}`"
              class="w-8 h-8 rounded-full border-2 transition-transform cursor-pointer"
              :class="newFolderColor === color ? 'border-white scale-110 shadow-lg' : 'border-transparent hover:scale-105'"
              :style="{ backgroundColor: color }"
              data-gamepad-focusable
              @click="newFolderColor = color"
            />
          </div>
        </div>

        <div class="flex items-center justify-end gap-3 pt-2 border-t border-[var(--color-border)]">
          <button
            type="button"
            class="bp-sec-btn !px-5 !py-2.5 text-sm"
            data-gamepad-focusable
            @click="createFolderDialog = false"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--b">{{ buttonBLabel }}</span>
            <span>{{ t('shared.cancel') }}</span>
          </button>
          <button
            type="button"
            class="bp-play-btn !px-6 !py-2.5 text-sm font-bold"
            :disabled="!newFolderName.trim()"
            data-gamepad-focusable
            @click="onConfirmCreateFolder"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
            <span>{{ t('create') }}</span>
          </button>
        </div>
      </div>
    </v-dialog>

    <!-- Delete Instance Confirmation Dialog (bound to snapshotted target) -->
    <v-dialog v-model="deleteConfirmDialog" max-width="480">
      <div class="bp-subpage-card !m-0 !p-6 flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-red-500/20 flex items-center justify-center">
            <v-icon color="error" size="24">delete_forever</v-icon>
          </div>
          <div>
            <h3 class="text-xl font-bold text-white">{{ t('instance.delete') }}</h3>
            <div class="text-xs text-white/50">{{ pendingDeleteTarget?.name }}</div>
          </div>
        </div>
        <p class="text-sm text-white/70">
          {{ pendingDeleteTarget?.isBedrock ? t('instance.deleteHintBedrock') : t('instance.deleteHint') }}
        </p>
        <div class="bg-white/5 p-3 rounded-xl border border-[var(--color-border)]">
          <div class="font-bold text-white">{{ pendingDeleteTarget?.name }}</div>
          <div class="text-xs text-white/40 font-mono truncate">{{ pendingDeleteTarget?.path }}</div>
        </div>
        <div class="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            class="bp-sec-btn !px-5 !py-2.5"
            :disabled="deletingInstance"
            data-gamepad-focusable
            @click="deleteConfirmDialog = false"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--b">{{ buttonBLabel }}</span>
            <span>{{ t('shared.cancel') }}</span>
          </button>
          <button
            type="button"
            class="bp-play-btn !bg-red-600 hover:!bg-red-500 !px-6 !py-2.5 font-bold"
            :disabled="deletingInstance"
            data-gamepad-focusable
            @click="confirmDeleteInstance"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
            <v-icon size="18">delete</v-icon>
            <span>{{ t('delete.yes') }}</span>
          </button>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { BigPictureBgConfig } from './BigPictureBackgroundDialog.vue'
import type { BigPictureMarketCategory } from './BigPictureMarket.vue'
import { useBigPicture, type BigPictureLibrarySort } from '@/composables/bigPicture'

const BigPictureResourcePacksDrawer = defineAsyncComponent(() => import('./BigPictureResourcePacksDrawer.vue'))
const BigPictureShadersDrawer = defineAsyncComponent(() => import('./BigPictureShadersDrawer.vue'))
const BigPictureSavesDrawer = defineAsyncComponent(() => import('./BigPictureSavesDrawer.vue'))
const BigPictureBlueprintsDrawer = defineAsyncComponent(() => import('./BigPictureBlueprintsDrawer.vue'))
const BigPictureScreenshotsDrawer = defineAsyncComponent(() => import('./BigPictureScreenshotsDrawer.vue'))
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { kInstanceTheme } from '@/composables/instanceTheme'
import { kTheme } from '@/composables/theme'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { useInstanceScreenshots } from '@/composables/screenshot'
import { useHasMinecraftLicense } from '@/composables/minecraftLicense'
import { useNotifier } from '@/composables/notifier'
import { kLaunchButton } from '@/composables/launchButton'
import { useGamepad } from '@/composables/gamepad'
import { useInstanceGroupOps } from '@/composables/instanceGroup'
import { useService } from '@/composables/service'
import { getInstanceIcon } from '@/util/favicon'
import { scrollHorizontallyOnWheel } from '@/util/scrollHorizontallyOnWheel'
import { injection } from '@/util/inject'
import { BuiltinImages } from '@/constant'
import { BaseServiceKey, LaunchServiceKey, BedrockServiceKey, InstanceServiceKey, type BedrockInstallation } from '@xmcl/runtime-api'

const props = withDefaults(
  defineProps<{
    bgConfigVersion?: number
  }>(),
  {
    bgConfigVersion: 0,
  },
)

const emit = defineEmits<{
  (e: 'browse-market', category?: BigPictureMarketCategory): void
  (e: 'open-mods'): void
  (e: 'open-instance-settings'): void
  (e: 'open-add-instance'): void
  (e: 'open-background'): void
}>()

const resourcePacksDrawer = ref(false)
const shadersDrawer = ref(false)
const savesDrawer = ref(false)
const blueprintsDrawer = ref(false)
const screenshotsDrawer = ref(false)

const {
  performanceMode,
  favoriteInstances,
  librarySort,
  toggleFavorite,
  playSound,
} = useBigPicture()

const favoriteSet = computed(() => new Set(favoriteInstances.value))
const isCurrentFavorite = computed(() =>
  selectedPath.value ? favoriteSet.value.has(selectedPath.value) : false,
)

function onToggleCurrentFavorite() {
  if (!selectedPath.value) return
  toggleFavorite(selectedPath.value)
  playSound('favorite')
}

function onScreenshotSetBackground(url: string) {
  const path = selectedPath.value
  if (!path || !screenshotUrls.value.includes(url)) return
  const next: BigPictureBgConfig = { ...bgConfig.value, mode: 'screenshots', selectedScreenshot: url }
  try {
    localStorage.setItem(`xmcl:bp:bg:${path}`, JSON.stringify(next))
  } catch (err) {
    notify({ level: 'error', title: t('bigPicture.setAsBackground'), body: String(err) })
    return
  }
  bgConfig.value = next
  backdropLoadFailed.value = false
  playSound('confirm')
  notify({ level: 'success', title: t('bigPicture.backgroundUpdated') })
}

const showShelfSearch = ref(false)
const shelfSearch = ref('')
const shelfSearchInputRef = ref<HTMLInputElement | null>(null)

function toggleShelfSearch() {
  showShelfSearch.value = !showShelfSearch.value
  playSound('navigate')
  if (showShelfSearch.value) {
    nextTick(() => {
      shelfSearchInputRef.value?.focus()
    })
  } else {
    shelfSearch.value = ''
  }
}

function closeShelfSearch() {
  showShelfSearch.value = false
  shelfSearch.value = ''
}

const SORT_ORDER: BigPictureLibrarySort[] = ['recent', 'favorites', 'playtime', 'name']

const activeSortLabel = computed(() => {
  switch (librarySort.value) {
    case 'favorites':
      return t('bigPicture.sortFavorites')
    case 'playtime':
      return t('bigPicture.sortPlaytime')
    case 'name':
      return t('bigPicture.sortName')
    default:
      return t('bigPicture.sortRecent')
  }
})

function cycleLibrarySort() {
  const idx = SORT_ORDER.indexOf(librarySort.value)
  librarySort.value = SORT_ORDER[(idx + 1) % SORT_ORDER.length]
  playSound('tab')
}

function pickRandomInstance() {
  const candidates = displayInstances.value.filter((i) => i.path !== selectedPath.value)
  const pool = candidates.length > 0 ? candidates : displayInstances.value
  if (pool.length === 0) return
  const picked = pool[Math.floor(Math.random() * pool.length)]
  select(picked.path)
  playSound('favorite')
}

const { t } = useI18n()
const { notify } = useNotifier()
const { hasMinecraftLicense } = useHasMinecraftLicense()
const { isDark } = injection(kTheme)
const {
  isSupported: isBedrockSupported,
  getInstallation: getBedrockInstallation,
  install: installBedrockService,
} = useService(BedrockServiceKey)

const bedrockSupported = ref(false)
const bedrockInstallation = ref<BedrockInstallation>({
  installed: false,
  version: '',
  packageFullName: '',
  aumid: '',
})
const bedrockInstalling = ref(false)

async function refreshBedrockStatus() {
  bedrockSupported.value = await isBedrockSupported().catch(() => false)
  if (bedrockSupported.value) {
    bedrockInstallation.value = await getBedrockInstallation().catch(() => ({
      installed: false,
      version: '',
      packageFullName: '',
      aumid: '',
    }))
  }
}

onMounted(() => {
  void refreshBedrockStatus()
})

const { instances } = injection(kInstances)
const { path: selectedPath, select } = injection(kInstance)
const { isLaunching, isRunning, cancelCommandLaunch } = injection(kInstanceLaunchCoordinator)
const {
  onClick: onLaunchClick,
  text: launchButtonFacadeText,
  icon: launchButtonIcon,
  loading: launchButtonLoading,
} = injection(kLaunchButton)
const { abort: abortJavaLaunch } = injection(kInstanceLaunch)
const { getGameProcesses, kill: killProcess } = useService(LaunchServiceKey)
const { killGame: killBedrockGame } = useService(BedrockServiceKey)

const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB
const buttonXLabel = gamepad.buttonX
const buttonYLabel = gamepad.buttonY

const openAddInstance = () => {
  emit('open-add-instance')
}
const { openDirectory } = useService(BaseServiceKey)

const currentInstance = computed(() => instances.value.find((i) => i.path === selectedPath.value))

const heroName = computed(() => {
  if (!currentInstance.value) return ''
  return currentInstance.value.name || `Minecraft ${currentInstance.value.runtime.minecraft || ''}`
})

const heroFavicon = computed(() => {
  if (!currentInstance.value) return ''
  return getInstanceIcon(currentInstance.value, undefined)
})

const { instanceTheme } = injection(kInstanceTheme)
const { urls: screenshotUrls } = useInstanceScreenshots(selectedPath)

const VALID_BG_MODES = new Set<BigPictureBgConfig['mode']>([
  'auto',
  'theme',
  'screenshots',
  'icon',
  'custom',
])

function getBgConfig(path: string): BigPictureBgConfig {
  if (!path) return { mode: 'auto' }
  try {
    const raw = localStorage.getItem(`xmcl:bp:bg:${path}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && VALID_BG_MODES.has(parsed.mode)) {
        return {
          mode: parsed.mode,
          selectedScreenshot:
            typeof parsed.selectedScreenshot === 'string' ? parsed.selectedScreenshot : undefined,
          customUrl: typeof parsed.customUrl === 'string' ? parsed.customUrl : undefined,
        }
      }
    }
  } catch {}
  return { mode: 'auto' }
}

const bgConfig = ref<BigPictureBgConfig>(getBgConfig(selectedPath.value))
const backdropLoadFailed = ref(false)

watch([selectedPath, () => props.bgConfigVersion], ([newPath]) => {
  bgConfig.value = getBgConfig(newPath)
  backdropLoadFailed.value = false
})

// Screenshot slideshow cycling
const currentScreenshotIndex = ref(0)
let slideshowTimer: ReturnType<typeof setInterval> | null = null

function startSlideshow() {
  stopSlideshow()
  if (performanceMode.value) return
  if (typeof document !== 'undefined' && document.hidden) return
  if (screenshotUrls.value.length > 1) {
    slideshowTimer = setInterval(() => {
      currentScreenshotIndex.value = (currentScreenshotIndex.value + 1) % screenshotUrls.value.length
    }, 8000)
  }
}

function stopSlideshow() {
  if (slideshowTimer) {
    clearInterval(slideshowTimer)
    slideshowTimer = null
  }
}

function onVisibilityChange() {
  if (document.hidden) {
    stopSlideshow()
  } else {
    startSlideshow()
  }
}

watch(
  [screenshotUrls, performanceMode],
  () => {
    currentScreenshotIndex.value = 0
    startSlideshow()
  },
  { immediate: true },
)

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
})

onUnmounted(() => {
  stopSlideshow()
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
})

const activeScreenshotUrl = computed(() => {
  if (
    bgConfig.value.selectedScreenshot &&
    screenshotUrls.value.includes(bgConfig.value.selectedScreenshot)
  ) {
    return bgConfig.value.selectedScreenshot
  }
  if (screenshotUrls.value.length > 0) {
    return screenshotUrls.value[currentScreenshotIndex.value % screenshotUrls.value.length]
  }
  return ''
})

const themeBgMedia = computed(() => {
  const th = instanceTheme.value
  if (!th) return undefined
  return isDark.value
    ? th.backgroundImageDark || th.backgroundImage
    : th.backgroundImage || th.backgroundImageDark
})

const rawBackdrop = computed<{ url: string; isVideo: boolean; isIcon: boolean }>(() => {
  const mode = bgConfig.value.mode || 'auto'
  const themeMedia = themeBgMedia.value
  const themeIsVideo = themeMedia?.type === 'video'
  const themeUrl = themeIsVideo && performanceMode.value ? '' : themeMedia?.url || ''

  if (mode === 'custom' && bgConfig.value.customUrl) {
    return { url: bgConfig.value.customUrl, isVideo: false, isIcon: false }
  }
  if (mode === 'screenshots') {
    if (activeScreenshotUrl.value) {
      return { url: activeScreenshotUrl.value, isVideo: false, isIcon: false }
    }
    return { url: heroFavicon.value || '', isVideo: false, isIcon: !!heroFavicon.value }
  }
  if (mode === 'icon') {
    return { url: heroFavicon.value || '', isVideo: false, isIcon: !!heroFavicon.value }
  }
  if (mode === 'theme') {
    if (themeUrl) return { url: themeUrl, isVideo: themeIsVideo, isIcon: false }
    return { url: heroFavicon.value || '', isVideo: false, isIcon: !!heroFavicon.value }
  }

  // mode === 'auto'
  if (themeUrl) return { url: themeUrl, isVideo: themeIsVideo, isIcon: false }
  if (activeScreenshotUrl.value) {
    return { url: activeScreenshotUrl.value, isVideo: false, isIcon: false }
  }
  return { url: heroFavicon.value || '', isVideo: false, isIcon: !!heroFavicon.value }
})

const backdropUrl = computed(() => {
  if (backdropLoadFailed.value && !rawBackdrop.value.isIcon) {
    return heroFavicon.value || ''
  }
  return rawBackdrop.value.url
})

const isVideoBackdrop = computed(() => !backdropLoadFailed.value && rawBackdrop.value.isVideo)
const isIconBackdrop = computed(() => backdropLoadFailed.value || rawBackdrop.value.isIcon)

watch(
  () => rawBackdrop.value.url,
  () => {
    backdropLoadFailed.value = false
  },
)

const modLoaderBadge = computed(() => {
  const rt = currentInstance.value?.runtime
  if (!rt) return ''
  if (rt.fabricLoader) return `Fabric ${rt.fabricLoader}`
  if (rt.neoForged) return `NeoForge ${rt.neoForged}`
  if (rt.forge) return `Forge ${rt.forge}`
  if (rt.quiltLoader) return `Quilt ${rt.quiltLoader}`
  if (rt.optifine) return `OptiFine ${rt.optifine}`
  if (rt.labyMod) return `LabyMod ${rt.labyMod}`
  return ''
})

const modLoaderImage = computed(() => {
  const rt = currentInstance.value?.runtime
  if (!rt) return undefined
  if (rt.fabricLoader) return BuiltinImages.fabric
  if (rt.neoForged) return BuiltinImages.neoForged
  if (rt.forge) return BuiltinImages.forge
  if (rt.quiltLoader) return BuiltinImages.quilt
  if (rt.optifine) return BuiltinImages.optifine
  if (rt.labyMod) return BuiltinImages.labyMod
  return undefined
})

const deleteConfirmDialog = ref(false)
const deletingInstance = ref(false)
const pendingDeleteTarget = ref<{ path: string; name: string; isBedrock: boolean } | null>(null)
const { deleteInstance } = useService(InstanceServiceKey)

function openDeleteConfirm() {
  if (!currentInstance.value?.path) return
  pendingDeleteTarget.value = {
    path: currentInstance.value.path,
    name: heroName.value,
    isBedrock: currentInstance.value.edition === 'bedrock',
  }
  deleteConfirmDialog.value = true
}

async function confirmDeleteInstance() {
  const target = pendingDeleteTarget.value
  if (!target || deletingInstance.value) return
  deletingInstance.value = true
  deleteConfirmDialog.value = false
  try {
    await deleteInstance(target.path)
    notify({ level: 'success', title: t('bigPicture.deleteInstanceSuccess', { name: target.name }) })
    // Only adjust selection if the deleted instance is still the active selection.
    if (selectedPath.value === target.path) {
      const remaining = instances.value.filter((i) => i.path !== target.path)
      if (remaining.length > 0) {
        select(remaining[0].path)
      }
    }
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.deleteInstanceFailed'),
      body: e?.message || String(e),
    })
  } finally {
    deletingInstance.value = false
    pendingDeleteTarget.value = null
  }
}

const playButtonText = computed(() => {
  if (!currentInstance.value) return t('bigPicture.play')
  if (isLaunching(currentInstance.value.path)) return t('bigPicture.launching')
  if (isRunning(currentInstance.value.path)) return t('bigPicture.running')
  if (launchButtonLoading.value && launchButtonFacadeText.value) {
    return launchButtonFacadeText.value
  }
  return t('bigPicture.play')
})

function formatPlaytime(ms: number) {
  if (!ms || ms <= 0) return ''
  const totalMinutes = Math.floor(ms / (60 * 1000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return t('bigPicture.playtimeHoursMinutes', { hours, minutes })
  return t('bigPicture.playtimeMinutes', { minutes })
}

function selectInstance(path: string) {
  if (selectedPath.value !== path) {
    select(path)
    playSound('navigate')
  }
}

function onPlayClick() {
  playSound('launch')
  onLaunchClick()
}

const stoppingGame = ref(false)
async function onStopGame(force = false) {
  if (!currentInstance.value || stoppingGame.value) return
  const targetPath = currentInstance.value.path
  const isBedrockTarget = currentInstance.value.edition === 'bedrock'
  stoppingGame.value = true
  try {
    if (isBedrockTarget) {
      await killBedrockGame()
      notify({
        level: force ? 'warning' : 'info',
        title: force ? t('bigPicture.gameKilled') : t('bigPicture.gameStopped'),
        body: force ? t('bigPicture.gameKilledBody') : undefined,
      })
      return
    }
    const processes = await getGameProcesses()
    const matched = processes.filter(
      (p) => p.options.gameDirectory === targetPath && p.options.side !== 'server',
    )
    let stoppedAny = false
    let firstError: unknown
    for (const p of matched) {
      try {
        await killProcess(p.pid, force)
        stoppedAny = true
      } catch (err) {
        firstError ??= err
      }
    }
    if (force && selectedPath.value === targetPath && isLaunching(targetPath)) {
      if (!cancelCommandLaunch(targetPath)) abortJavaLaunch()
    }
    if (stoppedAny) {
      notify({
        level: force ? 'warning' : 'info',
        title: force ? t('bigPicture.gameKilled') : t('bigPicture.gameStopped'),
        body: force ? t('bigPicture.gameKilledBody') : undefined,
      })
    } else if (firstError) {
      notify({
        level: 'error',
        title: t('bigPicture.stopGameFailed'),
        body: firstError instanceof Error ? firstError.message : String(firstError),
      })
    }
  } catch (err: any) {
    notify({
      level: 'error',
      title: t('bigPicture.stopGameFailed'),
      body: err?.message || String(err),
    })
  } finally {
    stoppingGame.value = false
  }
}

function onCancelLaunch() {
  if (!cancelCommandLaunch(selectedPath.value)) abortJavaLaunch()
  notify({
    level: 'info',
    title: t('launch.cancel'),
  })
}

function onCardActivate(path: string) {
  if (selectedPath.value === path) {
    if (!isRunning(path) && !isLaunching(path)) {
      onPlayClick()
    }
  } else {
    select(path)
  }
}

const isBedrockInstance = computed(() => currentInstance.value?.edition === 'bedrock')

async function onInstallBedrock() {
  if (bedrockInstalling.value) return
  bedrockInstalling.value = true
  try {
    await installBedrockService()
    await refreshBedrockStatus()
  } catch (e: any) {
    notify({ level: 'error', title: t('bedrock.installFailed'), body: e?.message })
  } finally {
    bedrockInstalling.value = false
  }
}

const { groups, createGroup } = useInstanceGroupOps()

const createFolderDialog = ref(false)
const newFolderName = ref('')
const newFolderColor = ref('#2196F3')
const folderColorPresets = ['#2196F3', '#4CAF50', '#9C27B0', '#FF9800', '#E91E63', '#00BCD4', '#FF5722', '#607D8B']

function openCreateFolderDialog() {
  newFolderName.value = ''
  newFolderColor.value = '#2196F3'
  createFolderDialog.value = true
}

function onConfirmCreateFolder() {
  const name = newFolderName.value.trim()
  if (!name) return
  if (currentInstance.value) {
    createGroup(currentInstance.value.path, name, newFolderColor.value)
    notify({
      level: 'success',
      title: t('bigPicture.folderCreated', { name }),
    })
  }
  createFolderDialog.value = false
  newFolderName.value = ''
}

interface FolderTab {
  id: string
  name: string
  icon: string
  color?: string
  count: number
  instancePaths?: string[]
}

const instanceIconMap = computed(() => {
  const map = new Map<string, string>()
  for (const inst of instances.value) {
    map.set(inst.path, getInstanceIcon(inst, undefined))
  }
  return map
})

const instanceFolderMap = computed(() => {
  const map = new Map<string, { name: string; color?: string }>()
  const groupsList = groups.value || []
  let folderIdx = 1
  for (const g of groupsList) {
    if (typeof g !== 'string') {
      const folderName = g.name?.trim()
        ? g.name
        : t('bigPicture.folderNumbered', { number: folderIdx++ })
      const color = getBaseColor(g.color)
      for (const p of g.instances) {
        if (!map.has(p)) {
          map.set(p, { name: folderName, color })
        }
      }
    }
  }
  return map
})

const folderTabs = computed<FolderTab[]>(() => {
  const allList = instances.value.filter((i) => (i.edition === 'bedrock' ? hasMinecraftLicense.value : true))
  const allPathSet = new Set(allList.map((i) => i.path))
  const favPaths = allList.filter((i) => favoriteSet.value.has(i.path)).map((i) => i.path)
  const groupsList = groups.value || []

  const namedFolders: FolderTab[] = []
  const groupedPaths = new Set<string>()

  let folderIdx = 1
  for (const g of groupsList) {
    if (typeof g !== 'string') {
      const paths = g.instances.filter((p) => allPathSet.has(p))
      for (const p of paths) groupedPaths.add(p)
      const folderName = g.name?.trim()
        ? g.name
        : t('bigPicture.folderNumbered', { number: folderIdx++ })
      namedFolders.push({
        id: g.id,
        name: folderName,
        icon: 'folder',
        color: getBaseColor(g.color),
        count: paths.length,
        instancePaths: paths,
      })
    }
  }

  if (namedFolders.length === 0 && favPaths.length === 0) {
    return []
  }

  const tabs: FolderTab[] = [
    {
      id: 'all',
      name: t('bigPicture.allInstances'),
      icon: 'apps',
      count: allList.length,
    },
  ]

  if (favPaths.length > 0) {
    tabs.push({
      id: 'favorites',
      name: t('bigPicture.favorites'),
      icon: 'star',
      color: '#FFC107',
      count: favPaths.length,
      instancePaths: favPaths,
    })
  }

  tabs.push(...namedFolders)

  const ungrouped = allList.filter((i) => !groupedPaths.has(i.path))
  if (namedFolders.length > 0 && ungrouped.length > 0) {
    tabs.push({
      id: 'ungrouped',
      name: t('bigPicture.ungrouped'),
      icon: 'folder_open',
      count: ungrouped.length,
      instancePaths: ungrouped.map((i) => i.path),
    })
  }

  return tabs
})

const selectedFolderId = ref('all')
watch(folderTabs, (tabs) => {
  if (!tabs.some((tab) => tab.id === selectedFolderId.value)) selectedFolderId.value = 'all'
})

function selectFolder(id: string) {
  selectedFolderId.value = id
  playSound('tab')
  nextTick(() => {
    const filtered = displayInstances.value
    if (filtered.length > 0 && !filtered.some((i) => i.path === selectedPath.value)) {
      select(filtered[0].path)
    }
  })
}

const displayInstances = computed(() => {
  let list = instances.value.filter((i) => {
    if (i.edition === 'bedrock') {
      return hasMinecraftLicense.value
    }
    return true
  })

  if (selectedFolderId.value !== 'all') {
    const activeTab = folderTabs.value.find((f) => f.id === selectedFolderId.value)
    if (activeTab?.instancePaths) {
      const allowed = new Set(activeTab.instancePaths)
      list = list.filter((i) => allowed.has(i.path))
    }
  }

  const q = shelfSearch.value.trim().toLowerCase()
  if (q) {
    list = list.filter(
      (i) =>
        (i.name || '').toLowerCase().includes(q) ||
        (i.runtime?.minecraft || '').toLowerCase().includes(q),
    )
  }

  const sorted = [...list]
  switch (librarySort.value) {
    case 'name':
      sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      break
    case 'playtime':
      sorted.sort((a, b) => (b.playtime || 0) - (a.playtime || 0))
      break
    case 'favorites':
      sorted.sort((a, b) => {
        const fa = favoriteSet.value.has(a.path) ? 1 : 0
        const fb = favoriteSet.value.has(b.path) ? 1 : 0
        if (fa !== fb) return fb - fa
        return (b.lastPlayedDate || 0) - (a.lastPlayedDate || 0)
      })
      break
    default:
      sorted.sort((a, b) => (b.lastPlayedDate || 0) - (a.lastPlayedDate || 0))
      break
  }

  return sorted
})

function getBaseColor(val?: string): string | undefined {
  if (!val) return undefined
  if (!val.includes('gradient')) return val
  const match = val.match(/#(?:[0-9a-fA-F]{3,8})|rgba?\([^)]+\)/)
  return match ? match[0] : undefined
}

const currentInstanceFolder = computed(() => {
  if (!selectedPath.value) return null
  return instanceFolderMap.value.get(selectedPath.value) ?? null
})

function onOpenSettings() {
  emit('open-instance-settings')
}

function onOpenFolder() {
  if (currentInstance.value?.path) {
    openDirectory(currentInstance.value.path)
  }
}

const carouselRef = ref<HTMLElement | null>(null)

function onCarouselWheel(event: WheelEvent) {
  if (carouselRef.value) scrollHorizontallyOnWheel(carouselRef.value, event)
}

// Auto-scroll selected card into view
watch(selectedPath, (newPath) => {
  if (currentInstance.value?.edition === 'bedrock') {
    void refreshBedrockStatus()
  }
  if (!newPath || !carouselRef.value) return
  const idx = displayInstances.value.findIndex((i) => i.path === newPath)
  if (idx >= 0) {
    nextTick(() => {
      const card = document.getElementById('bp-card-' + idx)
      card?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    })
  }
})
</script>
