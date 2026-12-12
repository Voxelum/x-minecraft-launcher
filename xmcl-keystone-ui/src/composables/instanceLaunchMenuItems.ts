import { injection } from '@/util/inject'
import { getCurrentInstanceState } from '@/util/instanceLaunchState'
import { getExpectVersion } from '@xmcl/runtime-api'
import { useDialog } from './dialog'
import { kInstance } from './instance'
import { kInstanceFiles } from './instanceFiles'
import { UnresolvedFilesDialogKey } from './instanceUpdate'
import { LaunchMenuItem } from './launchButton'
import { kInstanceVersionInstall, type InstallStepResult } from './instanceVersionInstall'
import { classifyRendererErrorReason } from '@/funnelTelemetry'
import type { RendererActionScope } from '@/rendererAction'

export const enum LaunchMenuItemIssue {
  None = 0,
  MissingVersion = 1 << 0,
  MissingJava = 1 << 1,
  BadProfile = 1 << 2,
  CorruptedJar = 1 << 3,
  CorruptedLibraries = 1 << 4,
  MissingLibraries = 1 << 5,
  CorruptedAssets = 1 << 6,
  CorruptedAssetsIndex = 1 << 7,
  BadForge = 1 << 8,
  BadOptifine = 1 << 9,
  UnzipFileNotFound = 1 << 10,
  PendingFiles = 1 << 11,
  UnresolvedFiles = 1 << 12,
}

export function useInstanceLaunchMenuItems() {
  const { t } = useI18n()
  const { path } = injection(kInstance)
  const { instruction } = injection(kInstanceVersionInstall)
  const { show: showUnresolvedFilesDialog } = useDialog(UnresolvedFilesDialogKey)
  const {
    instanceInstallStatus,
    resumeInstall,
    isResumingInstall,
    isValidating,
    unzipFileNotFound,
  } = injection(kInstanceFiles)

  const currentInstruction = computed(() => getCurrentInstanceState(instruction.value, path.value))
  const currentInstallStatus = computed(() => {
    const status = getCurrentInstanceState(instanceInstallStatus.value, path.value)
    // Shared state mutates in place. Returning it directly would let computed
    // stability hide count changes from the launch button after a resume.
    return status && {
      instance: status.instance,
      pendingFileCount: status.pendingFileCount,
      unresolvedFiles: [...status.unresolvedFiles],
    }
  })
  const currentUnresolvedFiles = computed(() => currentInstallStatus.value?.unresolvedFiles ?? [])
  const hasUnresolvedFiles = computed(() => currentUnresolvedFiles.value.length > 0)

  const issues = computed(() => {
    let flags = LaunchMenuItemIssue.None
    const installInstruction = currentInstruction.value

    if (unzipFileNotFound.value) {
      flags |= LaunchMenuItemIssue.UnzipFileNotFound
    } else if ((currentInstallStatus.value?.pendingFileCount || 0) > 0) {
      flags |= LaunchMenuItemIssue.PendingFiles
    }

    if (hasUnresolvedFiles.value) {
      flags |= LaunchMenuItemIssue.UnresolvedFiles
    }

    if (!installInstruction) return flags

    if (!installInstruction.resolvedVersion) {
      flags |= LaunchMenuItemIssue.MissingVersion
    }
    if (installInstruction.java) {
      flags |= LaunchMenuItemIssue.MissingJava
    }
    if (installInstruction.profile) {
      flags |= LaunchMenuItemIssue.BadProfile
    }
    if (installInstruction.jar) {
      flags |= LaunchMenuItemIssue.CorruptedJar
    }
    if (installInstruction.libraries) {
      const libs = installInstruction.libraries
      if (libs.some((lib) => lib.type === 'corrupted')) {
        flags |= LaunchMenuItemIssue.CorruptedLibraries
      } else {
        flags |= LaunchMenuItemIssue.MissingLibraries
      }
    }
    if (installInstruction.assets) {
      flags |= LaunchMenuItemIssue.CorruptedAssets
    }
    if (installInstruction.assetsIndex) {
      flags |= LaunchMenuItemIssue.CorruptedAssetsIndex
    }
    if (installInstruction.forge) {
      flags |= LaunchMenuItemIssue.BadForge
    }
    if (installInstruction.optifine) {
      flags |= LaunchMenuItemIssue.BadOptifine
    }

    return flags
  })

  const fixInstanceFileIssue = async (
    instancePath = path.value,
    action?: RendererActionScope,
  ): Promise<InstallStepResult> => {
    const status = getCurrentInstanceState(instanceInstallStatus.value, instancePath)
    if (status && status.pendingFileCount > 0) {
      let failedError: unknown
      let hadFailure = false
      const resumeOutcome = await resumeInstall(status.instance, undefined, action).catch((e) => {
        hadFailure = true
        failedError = e
        if (e?.name === '') {
          throw e
        }
        return undefined
      })
      if (hadFailure) {
        const reason = classifyRendererErrorReason(failedError)
        return { outcome: reason === 'cancelled' ? 'cancelled' : 'failed', reason }
      }
      if (!resumeOutcome) {
        return { outcome: 'skipped', reason: 'not-ready' }
      }
      if (resumeOutcome.outcome !== 'succeeded') {
        return resumeOutcome
      }
      return { outcome: 'succeeded' }
    }
    if ((status?.unresolvedFiles.length ?? 0) > 0 && path.value === instancePath) {
      showUnresolvedFilesDialog()
      return { outcome: 'needs-user-input', reason: 'unresolved-files' }
    }
    return { outcome: 'skipped' }
  }

  const loadingInstanceFiles = computed(
    () =>
      isValidating.value ||
      (currentInstallStatus.value?.instance
        ? (isResumingInstall(currentInstallStatus.value.instance) ?? false)
        : false),
  )

  const launchMenuItems = computed(() => {
    const items: LaunchMenuItem[] = []
    const flags = issues.value
    const installInstruction = currentInstruction.value

    if (flags & LaunchMenuItemIssue.UnzipFileNotFound) {
      items.push({
        title: t('diagnosis.unzipFileNotFound.title'),
        description: t('diagnosis.unzipFileNotFound.description', {
          file: unzipFileNotFound.value,
        }),
      })
    } else if (flags & LaunchMenuItemIssue.PendingFiles) {
      items.push({
        title: t('diagnosis.instanceFiles.title'),
        description: t('diagnosis.instanceFiles.description', {
          counts: currentInstallStatus.value?.pendingFileCount,
        }),
      })
    }

    if (flags & LaunchMenuItemIssue.UnresolvedFiles) {
      items.push({
        title: t('diagnosis.unresolvedFiles.title'),
        description: t(
          'diagnosis.unresolvedFiles.description',
          {
            count: currentUnresolvedFiles.value.length,
          },
          currentUnresolvedFiles.value.length,
        ),
        icon: 'help_outline',
        onClick: () => showUnresolvedFilesDialog(),
      })
    }

    if (!installInstruction) return items

    if (flags & LaunchMenuItemIssue.MissingVersion) {
      items.push({
        title: t('diagnosis.missingVersion.name', {
          version: getExpectVersion(installInstruction.runtime),
        }),
        description: t('diagnosis.missingVersion.message'),
        noDisplay: true,
      })
    }
    if (flags & LaunchMenuItemIssue.MissingJava) {
      items.push({
        title: t('diagnosis.missingJava.name'),
        description: t('diagnosis.missingJava.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.BadProfile) {
      items.push({
        title: t('diagnosis.badInstall.name', { version: installInstruction.resolvedVersion }),
        description: t('diagnosis.badInstall.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.CorruptedJar) {
      items.push({
        title: t('diagnosis.corruptedVersionJar.name', { version: installInstruction.jar }),
        description: t('diagnosis.corruptedVersionJar.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.CorruptedLibraries) {
      const libs = installInstruction.libraries!
      const options = { count: libs.length, name: libs[0].path }
      items.push({
        title: t('diagnosis.corruptedLibraries.name', options, libs.length),
        description: t('diagnosis.corruptedLibraries.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.MissingLibraries) {
      const libs = installInstruction.libraries!
      const options = { count: libs.length, name: libs[0].path }
      items.push({
        title: t('diagnosis.missingLibraries.name', options, libs.length),
        description: t('diagnosis.missingLibraries.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.CorruptedAssets) {
      const assets = installInstruction.assets!
      const count = assets.length
      const name = assets[0]?.name ?? ''
      items.push({
        title: t('diagnosis.corruptedAssets.name', { count, name }),
        description: t('diagnosis.corruptedAssets.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.CorruptedAssetsIndex) {
      items.push({
        title: t('diagnosis.corruptedAssetsIndex.name', {
          version: installInstruction.assetsIndex!.id,
        }),
        description: t('diagnosis.corruptedAssetsIndex.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.BadForge) {
      items.push({
        title: t('diagnosis.badInstall.name'),
        description: t('diagnosis.badInstall.message'),
      })
    }
    if (flags & LaunchMenuItemIssue.BadOptifine) {
      items.push({
        title: t('diagnosis.badInstall.name'),
        description: t('diagnosis.badInstall.message'),
      })
    }

    return items
  })

  return {
    issues,
    fixInstanceFileIssue,
    hasUnresolvedFiles,
    showUnresolvedFilesDialog,
    loadingInstanceFiles,
    launchMenuItems,
  }
}
