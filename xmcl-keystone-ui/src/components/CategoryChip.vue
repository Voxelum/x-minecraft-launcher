<template>
  <v-chip
    label
    :size="small ? 'small' : undefined"
    :variant="outlined ? 'outlined' : undefined"
    @click="$emit('click')"
  >
    <template #prepend>
      <v-avatar
        v-if="item.icon?.startsWith('http')"
        variant="plain"
        start
      >
        <v-img
          :src="item.icon"
        />
      </v-avatar>
      <span v-else-if="item.icon" class="category-chip-icon" v-html="item.icon" />
    </template>
    {{ item.text }}
  </v-chip>
</template>
<script setup lang="ts">

export interface CategoryChipProps {
  text: string
  id: string
  icon?: string
}

defineProps<{
  item: CategoryChipProps
  small?: boolean
  outlined?: boolean
}>()

</script>

<style scoped>
.category-chip-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
}
.category-chip-icon :deep(svg) {
  display: block;
  width: 16px;
  height: 16px;
}
</style>
