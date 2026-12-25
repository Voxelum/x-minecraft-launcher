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
      @click="showInstanceDirectory"
    >
      <v-icon>folder</v-icon>
    </v-btn>
  </div>
</template>
<script lang="ts" setup>
import { useService } from '@/composables/service'
import { kInstance } from '@/composables/instance'
import { useNotifier } from '@/composables/notifier'
import { getErrorMessage } from '@/util/error'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { BaseServiceKey } from '@xmcl/runtime-api'

const { openDirectory } = useService(BaseServiceKey)
const { path } = injection(kInstance)
const { notify } = useNotifier()
const { t } = useI18n()

async function showInstanceDirectory() {
  try {
    await openDirectory(path.value)
  } catch (error) {
    notify({ level: 'error', title: t('instance.showInstance'), body: getErrorMessage(error) })
  }
}
</script>
