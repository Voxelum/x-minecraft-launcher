<template>
  <div
    class="z-5 flex flex-shrink flex-grow-0 items-center gap-2"
    outlined
    elevation="1"
    :class="{
      'mb-3': !compact,
      'mb-2': compact,
    }"
  >
    <div class="flex flex-grow-0 flex-row items-center justify-center gap-1">
      <Teleport defer to="#modrinth-header-meta-slot" :disabled="!modrinthLayout"><AvatarItemList :items="items" /></Teleport>
    </div>
    <v-spacer />
    <Teleport defer to="#modrinth-header-search-slot" :disabled="!modrinthLayout"><MarketTextField
      :clearable="!!curseforgeCategory || !!keyword"
      :value="keyword"
      :placeholder="t('save.search')"
      :game-version="gameVersion !== version.minecraft ? gameVersion : undefined"
      :category="!!curseforgeCategory"
      :icon="source === 'remote' ? 'storefront' : source === 'local' ? 'inventory_2' : 'favorite'"
      @clear="curseforgeCategory = undefined"
      @clear-version="gameVersion = version.minecraft"
      @input="keyword = $event ?? ''"
      @clear-category="curseforgeCategory = undefined"
      @blur="focused = false"
    /></Teleport>
  </div>
</template>

<script lang="ts" setup>
import AvatarItemList from '@/components/AvatarItemList.vue'
import MarketTextField from '@/components/MarketTextField.vue'
import { kInstance } from '@/composables/instance'
import { kInstanceSave } from '@/composables/instanceSave'
import { kCompact } from '@/composables/scrollTop'
import { kSearchModel } from '@/composables/search'
import { getExtensionItemsFromRuntime } from '@/util/extensionItems'
import { injection } from '@/util/inject'
import { useActiveModrinthInstanceLayout } from '@/composables/uiLayout'
import { useQuery } from '@/composables/query'

const { keyword, source, gameVersion, curseforgeCategory, isCurseforgeActive, sort } = injection(kSearchModel)
const focused = ref(false)
provide('focused', focused)
const selectedId = useQuery('id')
watch(focused, (v) => { if (v) selectedId.value = '' })

const { runtime: version } = injection(kInstance)
const { isInstanceLinked } = injection(kInstanceSave)
const { t } = useI18n()
const modrinthLayout = useActiveModrinthInstanceLayout()

const items = computed(() => {
  return [
    ...getExtensionItemsFromRuntime({ minecraft: version.value.minecraft }),
    {
      icon: isInstanceLinked.value ? 'account_tree' : 'looks_one',
      title: t('save.name', 2),
      text: isInstanceLinked.value ? t('save.shared') : t('save.independent'),
    },
  ]
})
const compact = injection(kCompact)
</script>
