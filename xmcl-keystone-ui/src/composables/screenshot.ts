import {
  InstanceScreenshotServiceKey,
  InstanceThemeServiceKey,
  LaunchServiceKey,
  ScreenshotItem,
  ThemeServiceKey,
} from '@xmcl/runtime-api'
import { useService } from './service'
import { useRefreshable } from './refreshable'
import { computed, onUnmounted, reactive, shallowRef, watch, type Ref } from 'vue'

// Module-level mutation tokens: a screenshot changed inside one consumer
// (e.g. deleted from the manager dialog) must not leave other mounted
// consumers of the same instance showing a stale gallery.
const screenshotMutationTokens = reactive(new Map<string, number>())

function notifyScreenshotsMutated(path: string) {
  if (!path) return
  screenshotMutationTokens.set(path, (screenshotMutationTokens.get(path) ?? 0) + 1)
}

export function useInstanceScreenshots(path: Ref<string>) {
  const {
    getScreenshotItems,
    deleteScreenshot: deleteOne,
    deleteScreenshots: deleteMany,
    showScreenshot: showOne,
    importScreenshots: importMany,
    saveScreenshotAs: saveAs,
    setAsInstanceIcon: setIcon,
    saveEditedScreenshot: saveEditedMethod,
  } = useService(InstanceScreenshotServiceKey)
  const { on, removeListener } = useService(LaunchServiceKey)
  const { addMedia: addInstanceThemeMedia } = useService(InstanceThemeServiceKey)
  const { addMedia: addGlobalThemeMedia } = useService(ThemeServiceKey)

  const items = shallowRef<ScreenshotItem[]>([])
  const urls = computed(() => items.value.map((i) => i.url))

  let loadSeq = 0
  const { refresh, refreshing } = useRefreshable(async () => {
    const targetPath = path.value
    const seq = ++loadSeq
    if (!targetPath) {
      items.value = []
      return
    }
    const result = await getScreenshotItems(targetPath)
    if (seq !== loadSeq || path.value !== targetPath) return
    items.value = result || []
  })

  watch(
    path,
    () => {
      // Do not expose the previous instance's screenshots while this load is pending or fails.
      items.value = []
      void refresh()
    },
    { immediate: true },
  )
  watch(
    () => screenshotMutationTokens.get(path.value),
    () => {
      // Reload whenever any consumer mutates this instance's screenshots.
      void refresh()
    },
  )
  const onExit = () => {
    refresh()
  }
  on('minecraft-exit', onExit)
  onUnmounted(() => {
    removeListener('minecraft-exit', onExit)
  })

  async function remove(url: string) {
    const success = await deleteOne(url)
    if (success) {
      items.value = items.value.filter((i) => i.url !== url)
      notifyScreenshotsMutated(path.value)
    }
    return success
  }

  async function removeMany(urlsToDelete: string[]) {
    const set = new Set(urlsToDelete)
    const count = await deleteMany(urlsToDelete)
    if (count > 0) {
      items.value = items.value.filter((i) => !set.has(i.url))
      notifyScreenshotsMutated(path.value)
    }
    return count
  }

  async function show(url: string) {
    await showOne(url)
  }

  async function importFiles(filePaths: string[]) {
    const added = await importMany(path.value, filePaths)
    if (added.length > 0) {
      await refresh()
      notifyScreenshotsMutated(path.value)
    }
    return added
  }

  async function saveAsFile(url: string, targetPath: string, overwrite = false) {
    return saveAs(url, targetPath, overwrite)
  }

  async function setAsIcon(url: string) {
    await setIcon(path.value, url)
  }

  function copyImage(url: string) {
    windowController.writeClipboardImage(url)
  }

  async function setAsWallpaper(url: string, isInstance = true) {
    const parsed = new URL(url)
    const filePath = parsed.searchParams.get('path')
    if (!filePath) return
    if (isInstance && path.value) {
      await addInstanceThemeMedia(path.value, filePath)
    } else {
      await addGlobalThemeMedia(filePath)
    }
  }

  async function saveEdited(dataUrl: string, originalUrl?: string, saveAsCopy = false) {
    const saved = await saveEditedMethod({
      instancePath: path.value,
      dataUrl,
      originalUrl,
      saveAsCopy,
    })
    await refresh()
    notifyScreenshotsMutated(path.value)
    return saved
  }

  return {
    items,
    urls,
    refresh,
    refreshing,
    remove,
    removeMany,
    show,
    importFiles,
    saveAsFile,
    setAsIcon,
    copyImage,
    setAsWallpaper,
    saveEdited,
  }
}
