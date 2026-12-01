<template>
  <div class="store-section">
    <div class="store-section__header">
      <v-icon size="16" class="opacity-70">groups</v-icon>
      <span>{{ t('modrinth.projectMembers') }}</span>
    </div>

    <ErrorView :error="error" />

    <v-skeleton-loader
      v-if="loading"
      type="list-item-avatar-two-line, list-item-avatar-two-line"
      class="!bg-transparent flex-shrink-0"
    />

    <div v-else-if="members && members.length" class="members-list">
      <div
        v-for="m of members"
        :key="m.id"
        class="member-item"
        :class="{ 'cursor-pointer': m.url }"
        @click="onClick(m)"
      >
        <v-avatar size="36">
          <UniversalIcon :icon="m.avatar || 'account_circle'" size="36" />
        </v-avatar>

        <div class="flex flex-col min-w-0 flex-1">
          <span class="text-sm font-medium truncate">{{ m.name }}</span>
          <span v-if="m.role" class="text-xs opacity-60 truncate">{{ m.role }}</span>
        </div>

        <v-icon v-if="m.url" size="14" class="opacity-40">open_in_new</v-icon>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import ErrorView from '@/components/ErrorView.vue'
import UniversalIcon from './UniversalIcon.vue'

export interface TeamMember {
  id: string
  avatar: string
  name: string
  role?: string
  url?: string
}

defineProps<{
  members?: TeamMember[]
  loading: boolean
  error: any
}>()

const { t } = useI18n()

const onClick = (u: TeamMember) => {
  if (u.url) {
    window.open(u.url, 'browser')
  }
}
</script>

<style scoped>
.store-section {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.store-section__header {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  opacity: 0.7;
  margin-bottom: 8px;
}

.members-list {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: auto;
}

.members-list::-webkit-scrollbar-track {
  margin-bottom: 8px;
}

.member-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 8px;
  transition: background-color 0.15s ease;
}

.member-item.cursor-pointer:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
}
</style>
