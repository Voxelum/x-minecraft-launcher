<template>
  <div
    v-roving-tabindex
    role="toolbar"
    aria-orientation="horizontal"
    :aria-label="t('instance.showInstance')"
    class="flex items-center justify-end gap-3"
  >
    <v-btn
      v-shared-tooltip="() => t('instance.showInstance')"
      icon
      variant="text"
      @click="showInstanceFolder"
    >
      <v-icon>folder</v-icon>
    </v-btn>
  </div>
</template>
<script lang="ts" setup>
import { useShowInstanceFolder } from '@/composables/instanceFolder'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'

const { showInstanceFolder } = useShowInstanceFolder()
const { t } = useI18n()
</script>
