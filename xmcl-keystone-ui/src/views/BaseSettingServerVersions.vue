<template>
  <SettingCard class="base-setting-col-right" :title="t('version.name', 2)" icon="layers">
    <template v-if="setup === 'missingLoader' || setup === 'missingFiles'">
      <div class="text-caption opacity-70">
        {{ setup === 'missingLoader' ? t('server.packLoaderHint') : t('server.packBundledHint') }}
      </div>
      <ModloaderSelector :data="data" :versions="[]" :show-local="false" server-only />
    </template>
    <template v-else-if="setup">
      <div class="d-flex flex-column gap-1">
        <div class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:minecraft</v-icon>
          <span>Minecraft {{ instance.runtime.minecraft }}</span>
        </div>
        <div v-if="instance.runtime.forge" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:forge</v-icon>
          <span>Forge {{ instance.runtime.forge }}</span>
        </div>
        <div v-if="instance.runtime.neoForged" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:neoForged</v-icon>
          <span>NeoForge {{ instance.runtime.neoForged }}</span>
        </div>
        <div v-if="instance.runtime.fabricLoader" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:fabric</v-icon>
          <span>Fabric {{ instance.runtime.fabricLoader }}</span>
        </div>
        <div v-if="instance.runtime.quiltLoader" class="d-flex flex-row items-center gap-2">
          <v-icon size="small">xmcl:quilt</v-icon>
          <span>Quilt {{ instance.runtime.quiltLoader }}</span>
        </div>
      </div>
      <div class="text-caption opacity-70 mt-4">
        {{ setupHint }}
      </div>
    </template>
  </SettingCard>
</template>

<script setup lang="ts">
import SettingCard from '@/components/SettingCard.vue'
import ModloaderSelector from '@/components/ModloaderSelector.vue'
import { kInstance } from '@/composables/instance'
import { InstanceEditInjectionKey } from '@/composables/instanceEdit'
import { useNotifier } from '@/composables/notifier'
import { useService } from '@/composables/service'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { LaunchServiceKey } from '@xmcl/runtime-api'

const { t } = useI18n()
const { instance, path } = injection(kInstance)
const { data } = injection(InstanceEditInjectionKey)
const { notify } = useNotifier()
const { getServerPackSetup } = useService(LaunchServiceKey)

const setup = ref<'ready' | 'bundled' | 'missingLoader' | 'missingFiles' | 'incomplete'>()
// 'ready' means the launcher already exists in the server folder; 'bundled'
// means the pack only ships the installer (or ServerStarterJar) which is
// provisioned on first start. Keep the hint accurate for both states.
const setupHint = computed(() => {
  switch (setup.value) {
    case 'incomplete': return t('server.packLoaderIncomplete')
    case 'bundled': return t('server.packBundledHint')
    default: return t('server.packVersionsHint')
  }
})

watch(
  path,
  async (value, _old, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    setup.value = undefined
    try {
      const result = await getServerPackSetup(value)
      if (active) setup.value = result
    } catch (error) {
      if (active)
        notify({ level: 'error', title: t('version.name', 2), body: getErrorMessage(error) })
    }
  },
  { immediate: true },
)
</script>
