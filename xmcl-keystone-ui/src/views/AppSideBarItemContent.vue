<template>
  <PlayerAvatar
    v-if="item.id === 'myStuff'"
    class="overflow-hidden rounded-full"
    :src="avatarUrl || ''"
    :dimension="avatarDimension"
  />
  <template v-else-if="item.id === 'agent'">
    <v-badge
      v-if="agentConfirmationPending"
      data-testid="nav-agent-confirmation"
      color="warning"
      dot
      location="top end"
    >
      <AgentAvatar
        :class="[iconClass, 'text-warning']"
        variant="mono"
        state="confirm"
        :size="resolvedIconSize"
      />
    </v-badge>
    <AgentAvatar
      v-else-if="agentRunningInBackground"
      data-testid="nav-agent-running"
      :class="[iconClass, 'text-primary']"
      variant="mono"
      state="working"
      :size="resolvedIconSize"
    />
    <AgentAvatar
      v-else
      :class="iconClass"
      variant="mono"
      state="static"
      :size="resolvedIconSize"
    />
  </template>
  <v-badge
    v-else-if="item.id === 'settings'"
    color="primary"
    location="top end"
    :model-value="hasUpdateBadge"
  >
    <template #badge>
      <span aria-hidden="true">1</span>
    </template>
    <v-icon :class="iconClass" :size="resolvedIconSize">settings</v-icon>
  </v-badge>
  <v-badge
    v-else-if="item.id === 'tasks'"
    color="primary"
    location="top end"
    :model-value="activeTaskCount > 0"
    :content="activeTaskCount"
  >
    <v-icon :class="iconClass" :size="resolvedIconSize">assignment</v-icon>
  </v-badge>
  <template v-else-if="item.id === 'quickLaunch'">
    <v-progress-circular
      v-if="isActiveInstanceLaunching"
      :class="iconClass"
      color="success"
      indeterminate
      :size="resolvedIconSize"
      :width="2"
    />
    <v-icon
      v-else
      :class="iconClass"
      :color="isActiveInstanceRunning ? 'success' : undefined"
      :size="resolvedIconSize"
    >
      {{ isActiveInstanceRunning ? 'sports_esports' : 'play_arrow' }}
    </v-icon>
  </template>
  <v-icon v-else :class="iconClass" :size="resolvedIconSize">
    {{ item.icon }}
  </v-icon>
</template>

<script lang="ts" setup>
import AgentAvatar from '@/components/AgentAvatar.vue'
import PlayerAvatar from '@/components/PlayerAvatar.vue'
import { type SidebarItemMeta } from '@/composables/sidebarItems'
import { computed } from 'vue'

const props = defineProps<{
  item: SidebarItemMeta
  avatarUrl?: string
  avatarDimension: number
  iconSize?: number
  iconClass?: string
  agentConfirmationPending?: boolean
  agentRunningInBackground?: boolean
  hasUpdateBadge?: boolean
  activeTaskCount: number
  isActiveInstanceLaunching?: boolean
  isActiveInstanceRunning?: boolean
}>()

const resolvedIconSize = computed(() => {
  if (props.iconSize !== undefined) return props.iconSize
  if (props.item.id === 'store') return 26
  if (props.item.id === 'agent') return 23
  return 22
})
</script>
