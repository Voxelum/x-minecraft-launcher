<template>
  <SettingItem :description="description">
    <template #title>
      <slot v-if="slots.title" name="title" />
      <template v-else>
        <v-icon v-if="icon" start size="small" color="primary">{{ icon }}</v-icon>
        {{ title }}
      </template>
    </template>
    <template #action="{ titleId, descriptionId }">
      <v-select
        v-model="model"
        v-bind="$attrs"
        variant="outlined"
        density="compact"
        item-title="text"
        item-value="value"
        class="setting-item-select font-weight-medium"
        hide-details
        :items="items"
        :aria-labelledby="titleId"
        :aria-describedby="description ? descriptionId : undefined"
        :menu-props="{
          offset: 8,
          contentClass: menuContentClass ? `v-select__content ${menuContentClass}` : 'v-select__content',
        }"
      >
        <!-- Dropdown items -->
        <template #item="{ props, item, index }">
          <v-list-item
            v-bind="props"
            prepend-gap="0"
            class="select-none"
            :class="{ 'mb-1': index < items.length - 1 }"
          >
            <template v-if="item.icon" #prepend>
              <UniversalIcon :icon="item.icon" :size="24" class="mr-4" />
            </template>
          </v-list-item>
        </template>

        <!-- Selected item -->
        <template #selection="{ item }">
          <UniversalIcon :icon="item.icon" :size="24" class="mr-4" />
          {{ item.text }}
        </template>
      </v-select>
    </template>
  </SettingItem>
</template>

<script setup lang="ts">
import UniversalIcon from './UniversalIcon.vue'
import SettingItem from './SettingItem.vue'

const { t } = useI18n()
const slots = useSlots()

defineOptions({ inheritAttrs: false })

const model = defineModel<string>({ required: true })

const props = defineProps<{
  title: string
  description?: string
  icon?: string
  /** new item will be added automatically with value set as 'default' */
  defaultItem?: string
  menuContentClass?: string
  items: Array<{ text: string; value: string; icon?: string }>
}>()

const items = computed(() => {
  const result = [...props.items]

  if (props.defaultItem) {
    const item = result.find((v) => v.value === props.defaultItem)

    if (item) {
      result.unshift({
        text: `${item.text} (${t('shared.defaultOption')})`,
        value: 'default',
        icon: item.icon,
      })
    }
  }

  return result
})
</script>

<style scoped>
:global(.v-select__content .v-list) {
  padding: 0 !important;
  background: transparent !important;
}

.setting-item-select {
  min-width: 200px;
  max-width: 300px;
}
</style>
