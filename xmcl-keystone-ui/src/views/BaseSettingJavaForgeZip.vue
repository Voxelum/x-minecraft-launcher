<template>
  <div class="java-panel mt-4">
    <div class="java-panel__header">
      <v-avatar
        size="36"
        rounded="lg"
        :color="enabled ? 'primary' : 'secondary'"
        variant="tonal"
        class="java-panel__avatar"
      >
        <v-icon size="20">folder_zip</v-icon>
      </v-avatar>
      <div class="min-w-0 flex-1">
        <div class="text-subtitle-2 font-weight-medium select-none">
          {{ t('forgeZip.enable') }}
        </div>
        <div class="text-caption mt-0.5 text-medium-emphasis">
          {{ supported ? t('forgeZip.description') : t('forgeZip.unsupported', { loader, versions }) }}
        </div>
        <div v-if="failed" role="alert" class="text-caption text-error">
          {{ t('shared.failed') }}
        </div>
      </div>
      <v-switch
        class="java-panel__switch flex-shrink-0"
        :model-value="enabled"
        :aria-label="t('forgeZip.enable')"
        :disabled="saving || (!supported && !enabled)"
        :loading="saving"
        color="primary"
        hide-details
        density="compact"
        @update:model-value="save(!!$event)"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { injection } from '@/util/inject'
import { forgeZipVersions, neoForgeZipVersions, supportsForgeZipIndex } from '@xmcl/instance'
import { InstanceServiceKey } from '@xmcl/runtime-api'

const { t } = useI18n()
const { instance } = injection(kInstance)
const { editInstance } = useService(InstanceServiceKey)
const loader = computed(() => instance.value.runtime.neoForged ? 'NeoForge' : 'Forge')
const versions = computed(() => [...(instance.value.runtime.neoForged ? neoForgeZipVersions : forgeZipVersions).keys()].join(', '))
const supported = computed(() => supportsForgeZipIndex(instance.value.runtime))
const enabled = computed(() => !!instance.value.forgeZipIndex)
const saving = ref(false)
const failed = ref(false)

async function save(value: boolean) {
  if (saving.value || (value && !supported.value)) return
  saving.value = true
  failed.value = false
  try {
    await editInstance({ instancePath: instance.value.path, forgeZipIndex: value })
  } catch {
    failed.value = true
  } finally {
    saving.value = false
  }
}
</script>

<style scoped src="./javaSettingPanel.css"></style>
