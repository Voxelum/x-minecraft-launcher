<script setup lang="ts">
import { PartialRuntimeVersions, RuntimeVersions } from '@xmcl/instance'
import { BuiltinImages } from '../constant'

defineProps<{
  icon?: string
  name: string
  runtime: RuntimeVersions | PartialRuntimeVersions
  value?: boolean
  description?: string
}>()

defineEmits(['select'])
</script>

<template>
  <v-list-item ripple :title="name" class="py-2" @click="$emit('select')">
    <template #prepend>
      <v-avatar>
        <v-img :src="icon ? icon : BuiltinImages.minecraft" />
      </v-avatar>
    </template>

    <template #subtitle>
      <div class="d-flex flex-wrap align-center ga-1 mt-1">
        <v-chip v-if="runtime.minecraft" variant="tonal" size="x-small" label>
          <v-avatar start size="14">
            <v-img :src="BuiltinImages.minecraft" />
          </v-avatar>
          {{ runtime.minecraft }}
        </v-chip>

        <v-chip v-if="runtime.forge" variant="tonal" size="x-small" label>
          <v-avatar start size="14">
            <v-img :src="BuiltinImages.forge" />
          </v-avatar>
          {{ runtime.forge }}
        </v-chip>

        <v-chip v-if="runtime.fabricLoader" variant="tonal" size="x-small" label>
          <v-avatar start size="14">
            <v-img :src="BuiltinImages.fabric" />
          </v-avatar>
          {{ runtime.fabricLoader }}
        </v-chip>

        <v-chip v-if="runtime.neoForged" variant="tonal" size="x-small" label>
          <v-avatar start size="14">
            <v-img :src="BuiltinImages.neoForged" />
          </v-avatar>
          {{ runtime.neoForged }}
        </v-chip>

        <v-chip v-if="runtime.quiltLoader" variant="tonal" size="x-small" label>
          <v-avatar start size="14">
            <v-img :src="BuiltinImages.quilt" />
          </v-avatar>
          {{ runtime.quiltLoader }}
        </v-chip>
      </div>
    </template>

    <template #append>
      <div class="d-flex align-center ga-2">
        <span class="text-caption text-medium-emphasis">
          {{ description }}
        </span>

        <v-checkbox :model-value="value" hide-details readonly class="no-checkbox-hover" />
      </div>
    </template>
  </v-list-item>
</template>

<style scoped>
.no-checkbox-hover :deep(.v-selection-control__input::before) {
  opacity: 0 !important;
}
</style>
