<template>
  <div v-if="!project" class="flex w-full flex-col gap-4 overflow-auto p-4 lg:flex-row select-none">
    <v-progress-linear
      class="absolute left-0 top-0 z-10 m-0 p-0"
      :active="refreshing"
      height="3"
      :indeterminate="true"
    />
    <ErrorView class="h-full" :error="error" />
  </div>

  <div v-else class="flex flex-col gap-4 p-4 select-none">
    <v-progress-linear
      class="absolute left-0 top-0 z-10 m-0 p-0"
      :active="refreshing"
      height="3"
      :indeterminate="true"
    />

    <div class="w-full flex flex-col gap-4 lg:(grid grid-cols-3 gap-4 max-w-360)">
      <v-card
        class="col-span-2 flex flex-col gap-1 surface-card-prominent"
        :color="cardColor"
        :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
      >
        <StoreProjectGallery class="h-full flex-grow" :project="project" />

        <StoreProjectHeader
          class="flex-shrink flex-grow-0"
          :project="project"
          :installing="installing || !!installDialog"
          :installed="installed"
          @open="onOpen"
          @install="onInstall"
        />
      </v-card>

      <div class="project-sidebar">
        <v-card
          class="project-sidebar-card flex flex-col p-4 surface-card-prominent"
          :color="cardColor"
          :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
        >
          <template v-if="project.links.length > 0">
            <StoreProjectExternal :project="project" />
            <v-divider class="my-2 w-full flex-shrink-0" />
          </template>

          <StoreProjectTags :project="project" />

          <v-divider class="my-2 w-full flex-shrink-0" />

          <StoreProjectMembers
            class="project-members"
            :members="members"
            :loading="loadingMembers"
            :error="teamError"
          />
        </v-card>
      </div>
    </div>

    <v-card
      class="flex flex-col max-w-360 select-text"
      :color="cardColor"
      :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
    >
      <div
        v-if="project.htmlDescription"
        class="markdown-body p-8"
        v-html="project.htmlDescription"
      />
    </v-card>

    <StoreProjectInstallVersionDialog
      v-model="installDialog"
      :versions="versions || []"
      :get-version-detail="getVersionDetail"
      @load="emit('load')"
      @install="onInstallVersion"
      @install-server="onInstallServerVersion"
    />
  </div>
</template>

<script lang="ts" setup>
import ErrorView from '@/components/ErrorView.vue'
import StoreProjectExternal from './StoreProjectExternal.vue'
import StoreProjectGallery from './StoreProjectGallery.vue'
import StoreProjectHeader from './StoreProjectHeader.vue'
import StoreProjectInstallVersionDialog, {
  StoreProjectVersion,
  StoreProjectVersionDetail,
} from './StoreProjectInstallVersionDialog.vue'
import StoreProjectMembers, { TeamMember } from './StoreProjectMembers.vue'
import StoreProjectTags from './StoreProjectTags.vue'
import { CategoryChipProps } from './CategoryChip.vue'
import { useGamepadAction } from '@/composables/gamepad'
import { injection } from '@/util/inject'
import { kTheme } from '@/composables/theme'

const { t } = useI18n()
const { cardColor, blurCard } = injection(kTheme)

export interface StoreProject {
  id: string
  title: string
  iconUrl: string | undefined
  url: string
  description: string
  categories: Array<CategoryChipProps>
  downloads: number
  /** curseforge favorite count */
  favorites?: number
  /** modrinth follower count */
  followers?: number
  createDate: string
  updateDate: string
  links: Array<{ url: string; name: string }>
  info: Array<{ name: string; value: string; url?: string; icon?: string }>
  htmlDescription?: string
  localizedTitle?: string
  localizedDescription?: string
  gallery: Array<{
    rawUrl?: string
    url: string
    description: string
  }>
}

const props = defineProps<{
  project?: StoreProject
  refreshing: boolean
  error: any

  members: TeamMember[]
  loadingMembers: boolean
  teamError: any

  versions: StoreProjectVersion[]

  installed?: boolean
  installing?: boolean

  getVersionDetail: (version: StoreProjectVersion) => Promise<StoreProjectVersionDetail>
}>()

const emit = defineEmits<{
  (event: 'install', version: StoreProjectVersion): void
  (event: 'install-server', version: StoreProjectVersion): void
  (event: 'open'): void
  (event: 'load'): void
}>()

const installDialog = ref(false)

const onInstall = () => {
  installDialog.value = true
}

const onOpen = () => {
  emit('open')
}

const onInstallVersion = (v: StoreProjectVersion) => {
  installDialog.value = false
  emit('install', v)
}

const onInstallServerVersion = (v: StoreProjectVersion) => {
  installDialog.value = false
  emit('install-server', v)
}

// Gamepad X installs the project (opens the version picker).
useGamepadAction('X', {
  label: () => t('shared.install'),
  handler: onInstall,
})
</script>

<style scoped>
.v-card {
  border: 1px solid var(--color-border, rgba(255, 255, 255, 0.08));
}

.project-sidebar {
  position: relative;
  min-width: 0;
  min-height: 0;
}

.project-sidebar-card {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.project-members {
  display: flex;
  flex: 1 1 0%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* Stacked layout */
@media (max-width: 1023.5px) {
  .project-sidebar {
    position: relative;
  }

  .project-sidebar-card {
    position: relative;
    inset: auto;
    height: auto;
    max-height: none;
    overflow: visible;
  }

  .project-members {
    flex: none;
    min-height: 0;
    max-height: 220px;
  }
}
</style>
