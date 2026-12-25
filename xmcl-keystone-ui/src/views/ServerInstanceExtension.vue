<template>
  <div class="server-instance-extension">
    <!-- Modrinth layout: the version meta renders in the header meta slot,
         matching the items the default header meta shows for client instances. -->
    <Teleport v-if="modrinthLayout" defer to="#modrinth-header-meta-slot">
      <AvatarItemList :items="versionItems" />
    </Teleport>
    <!-- Classic layout: icon + version chips below the title. -->
    <div v-if="!modrinthLayout" class="flex flex-row flex-wrap items-center gap-2">
      <div
        class="server-instance-extension__icon flex shrink-0 items-center justify-center overflow-hidden"
      >
        <img
          v-if="instance.icon"
          :src="instance.icon"
          alt=""
          class="h-full w-full object-cover"
        >
        <v-icon v-else size="24">
          deployed_code
        </v-icon>
      </div>
      <v-chip
        v-for="item in runtimeChips"
        :key="item"
        size="small"
        variant="tonal"
        label
      >
        {{ item }}
      </v-chip>
    </div>
  </div>
</template>

<script lang="ts" setup>
import AvatarItemList from '@/components/AvatarItemList.vue'
import { useExtensionItemsVersion } from '@/composables/extensionItems'
import { kInstance } from '@/composables/instance'
import { kInstanceVersion } from '@/composables/instanceVersion'
import { useActiveModrinthInstanceLayout } from '@/composables/uiLayout'
import { injection } from '@/util/inject'

const { instance } = injection(kInstance)
const { versionHeader } = injection(kInstanceVersion)
const modrinthLayout = useActiveModrinthInstanceLayout()

// Version meta for the Modrinth header slot.
const versionItems = useExtensionItemsVersion(instance, versionHeader)

// Chip content for the classic layout (Minecraft version + loaders).
const runtimeChips = computed(() => {
  const r = instance.value.runtime
  return [
    r.minecraft && `Minecraft ${r.minecraft}`,
    r.forge && `Forge ${r.forge}`,
    r.neoForged && `NeoForge ${r.neoForged}`,
    r.fabricLoader && `Fabric ${r.fabricLoader}`,
    r.quiltLoader && `Quilt ${r.quiltLoader}`,
  ].filter((v): v is string => !!v)
})
</script>

<style scoped>
.server-instance-extension__icon {
  width: 40px;
  height: 40px;
  border-radius: 0.75rem;
  background: rgba(var(--v-theme-on-surface), 0.08);
}
</style>
