<template>
  <div
    v-roving-tabindex
    role="toolbar"
    aria-orientation="horizontal"
    :aria-label="t('mod.name', 2)"
    class="flex items-center justify-end gap-3"
  >
    <v-btn
      v-if="i18nEnabled"
      v-shared-tooltip="() => 'Alt'"
      icon
      variant="text"
      :aria-pressed="isEnabledState"
      :class="{ 'v-btn--active': isEnabledState }"
      @click="isEnabledState = !isEnabledState"
    >
      <v-icon>translate</v-icon>
    </v-btn>
    <v-btn
      v-shared-tooltip="() => t('mod.showDirectory')"
      icon
      variant="outlined"
      class="directory-button"
      @click="showDirectory(path)"
    >
      <v-icon>folder</v-icon>
    </v-btn>
  </div>
</template>

<script lang="ts" setup>
import { useAutoI18nEnabled, useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { kLocalizedContent } from '@/composables/localizedContent'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { InstanceModsServiceKey } from '@xmcl/runtime-api'

const i18nEnabled = useAutoI18nEnabled()
const { showDirectory } = useService(InstanceModsServiceKey)
const { path } = injection(kInstance)
const { isEnabledState } = injection(kLocalizedContent)
const { t } = useI18n()
</script>

<style scoped>
.sun {
  opacity: 1;
}

.moon {
  opacity: 0;
}

.dark .sun {
  opacity: 0;
}

.dark .moon {
  opacity: 1;
}

.dark .VPSwitchAppearance :deep(.check) {
  /*rtl:ignore*/
  transform: translateX(28px);
}

.directory-button {
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
}
</style>
