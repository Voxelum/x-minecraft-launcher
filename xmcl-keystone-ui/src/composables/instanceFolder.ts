import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { kInstance } from './instance'
import { useNotifier } from './notifier'
import { useService } from './service'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { BaseServiceKey, BedrockServiceKey, type BedrockStoragePaths } from '@xmcl/runtime-api'
import { isBedrockInstance } from '@xmcl/instance'

/**
 * The "Show game folder" quick action shared by every surface exposing it:
 * the Modrinth-layout overview header, the base-setting actions toolbar, the
 * default-layout header actions, the launch-button menu and the dedicated
 * server actions.
 *
 * Bedrock instances open their platform data directory instead of the
 * instance folder; the storage paths are resolved lazily once the instance
 * turns out to be Bedrock. Failures are reported as a notification.
 */
export function useShowInstanceFolder() {
  const { path, instance } = injection(kInstance)
  const isBedrock = computed(() => isBedrockInstance(instance.value))
  const { openDirectory } = useService(BaseServiceKey)
  const { getStoragePaths } = useService(BedrockServiceKey)
  const { notify } = useNotifier()
  const { t } = useI18n()

  const bedrockStorage = ref<BedrockStoragePaths>()
  const loadingBedrockStorage = ref(false)
  watch(
    isBedrock,
    async (bedrock) => {
      bedrockStorage.value = undefined
      if (!bedrock) return
      loadingBedrockStorage.value = true
      try {
        bedrockStorage.value = await getStoragePaths()
      } finally {
        loadingBedrockStorage.value = false
      }
    },
    { immediate: true },
  )

  async function showInstanceFolder() {
    try {
      await openDirectory(isBedrock.value ? bedrockStorage.value!.dataPath : path.value)
    } catch (error) {
      notify({ level: 'error', title: t('instance.showInstance'), body: getErrorMessage(error) })
    }
  }

  return { isBedrock, bedrockStorage, loadingBedrockStorage, showInstanceFolder }
}
