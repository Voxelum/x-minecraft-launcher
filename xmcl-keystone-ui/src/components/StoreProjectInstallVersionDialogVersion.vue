<template>
  <v-list-item
    :key="version.id"
    class="rounded-2xl p-4"
    :disabled="disabled"
    :title="version.name"
    v-on="!noClick ? { click: () => emit('click', version) } : {}"
  >
    <template #prepend>
      <v-avatar>
        <v-icon class="material-icons-outlined"> file_download </v-icon>
      </v-avatar>
    </template>

    <template #subtitle>
      <div class="flex items-center gap-2">
        <div>
          {{ version.loaders.join(' ') }}
          <template v-if="version.game_versions.length > 0">
            {{
              version.game_versions.length === 1
                ? version.game_versions[0]
                : version.game_versions[0] +
                  '-' +
                  version.game_versions[version.game_versions.length - 1]
            }}
          </template>
        </div>
        <span> • </span>
        <span :style="{ color: getColorCode(getColorForReleaseType(version.version_type)) }">
          {{ t(`versionType.${version.version_type}`) }}
        </span>
        <template v-if="version.date_published">
          <span> • </span>
          <span class="text-caption">
            {{ formatDate(version.date_published) }}
          </span>
        </template>
      </div>
    </template>

    <template #append>
      <slot />
    </template>
  </v-list-item>
</template>

<script lang="ts" setup>
import { useVuetifyColor } from '@/composables/vuetify'
import { getColorForReleaseType } from '@/util/color'
import { StoreProjectVersion } from './StoreProjectInstallVersionDialog.vue'
import { useDateString } from '@/composables/date'

defineProps<{
  version: StoreProjectVersion
  noClick?: boolean
  disabled?: boolean
}>()

const { t } = useI18n()
const emit = defineEmits(['click'])
const { getColorCode } = useVuetifyColor()
const { getDateString } = useDateString()

function formatDate(dateString: string) {
  return getDateString(dateString)
}
</script>
