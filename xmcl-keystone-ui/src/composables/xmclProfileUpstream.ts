import { useDialog } from '@/composables/dialog'
import { kInstance } from '@/composables/instance'
import { InstanceInstallDialog } from '@/composables/instanceUpdate'
import { useService } from '@/composables/service'
import { injection } from '@/util/inject'
import type { XmclProfileUpstream } from '@xmcl/instance'
import { SharedProfileServiceKey, type SharedProfilePayload } from '@xmcl/runtime-api'
import { computed, ref, watch } from 'vue'

/**
 * Upstream helper for `type: 'xmcl-profile'` instances.
 * Fetches the plain-text JSON profile from `upstream.url`, detects newer
 * revisions, and triggers the existing `HomeInstanceInstallDialog` pipeline
 * (`previewInstanceFiles` -> `installInstanceFiles` + `instance-lock.json`).
 */
export function useXmclProfileUpstream() {
  const { instance } = injection(kInstance)
  const { fetchSharedProfile, resolveSharedProfile } = useService(SharedProfileServiceKey)
  const { show: showInstallDialog } = useDialog(InstanceInstallDialog)

  const upstream = computed<XmclProfileUpstream | undefined>(() => {
    const u = instance.value?.upstream
    return u?.type === 'xmcl-profile' ? u : undefined
  })

  const isBound = computed(() => !!upstream.value)
  const remoteProfile = ref<SharedProfilePayload | undefined>(undefined)
  const loading = ref(false)
  const applying = ref(false)
  const error = ref<string | undefined>(undefined)

  const hasUpdate = computed(() => {
    if (!upstream.value || !remoteProfile.value) return false
    return remoteProfile.value.revision > upstream.value.revision
  })

  async function refresh() {
    const u = upstream.value
    if (!u) {
      remoteProfile.value = undefined
      return
    }
    loading.value = true
    error.value = undefined
    try {
      remoteProfile.value = await fetchSharedProfile(u.url)
    } catch (e: any) {
      error.value = e?.message || 'Failed to check shared profile updates'
    } finally {
      loading.value = false
    }
  }

  async function applyUpdate() {
    const u = upstream.value
    const inst = instance.value
    if (!u || !inst) return
    applying.value = true
    error.value = undefined
    try {
      const resolved = await resolveSharedProfile(u.url)
      remoteProfile.value = resolved.profile
      showInstallDialog({
        type: 'xmcl-profile',
        instancePath: inst.path,
        files: resolved.files,
        runtime: resolved.profile.runtime,
        upstream: {
          type: 'xmcl-profile',
          id: resolved.profile.id,
          url: resolved.profile.url || u.url,
          revision: resolved.profile.revision,
        },
      })
    } catch (e: any) {
      error.value = e?.message || 'Failed to load shared profile update'
    } finally {
      applying.value = false
    }
  }

  watch(
    () => upstream.value?.url,
    (url) => {
      remoteProfile.value = undefined
      error.value = undefined
      if (url) {
        void refresh()
      }
    },
    { immediate: true },
  )

  return {
    isBound,
    upstream,
    remoteProfile,
    hasUpdate,
    loading,
    applying,
    error,
    refresh,
    applyUpdate,
  }
}
