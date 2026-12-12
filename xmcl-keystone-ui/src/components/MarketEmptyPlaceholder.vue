<template>
  <Hint
    :icon="currentView === 'local' ? 'inventory_2' : 'search_off'"
    :text="currentView === 'local' ? t('search.emptyInstalled') : t('search.noResults')"
    class="h-full"
  >
    <div v-if="currentView === 'local'" class="mt-2 flex flex-wrap items-center justify-center gap-2">
      <v-btn
        color="primary"
        variant="flat"
        prepend-icon="storefront"
        @click="browseMarket"
      >
        {{ t('search.browseMarket') }}
      </v-btn>
      <slot name="local-action" />
    </div>
  </Hint>
</template>

<script lang="ts" setup>
import Hint from '@/components/Hint.vue'
import { kSearchModel } from '@/composables/search'
import { injection } from '@/util/inject'

const { currentView, source } = injection(kSearchModel)
const { t } = useI18n()

function browseMarket() {
  source.value = 'remote'
}
</script>
