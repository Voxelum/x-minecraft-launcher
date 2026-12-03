import { JavasSchema, SettingSchema, Settings } from '@xmcl/runtime-api'
import { writeFile as writeFileAtomically } from 'atomically'
import { readJson, writeJson } from 'fs-extra'
import { join } from 'path'
import { LauncherAppPlugin } from '~/app'
import { ServiceStateManager } from '~/service'
import { kSettings } from './settings'
import { getRestoreGate } from '~/infra/restoreGate'
import { recoverRestore } from '~/infra/recoverRestore'
import { getJavaReferenceGate } from '~/java/javaReferenceGate'

export const pluginSettings: LauncherAppPlugin = async (app) => {
  const stateManager = await app.registry.get(ServiceStateManager)
  const state = stateManager.registerStatic(new Settings(), 'settings')
  const logger = app.getLogger('Settings')
  const settingJsonPath = join(app.appDataPath, 'setting.json')

  let pendingJavaSettings: { legacyJavaMigrationPath: string; globalVmOptions?: string[]; globalPrependCommand?: string } | undefined
  let migratedJavaSettings = false
  const gate = getRestoreGate(app)
  const saver = gate.writer(async () => {
    try {
      await writeJson(settingJsonPath, { ...SettingSchema.parse(state), ...pendingJavaSettings }, { spaces: 2 })
    } catch (e) {
      logger.warn(`Fail to save ${settingJsonPath}`)
      logger.warn(e as Error)
      throw e
    }
  }, 1000, 'java-update')
  app.registryDisposer(() => saver.flush())
  // Runtime status updates are not configuration and must remain usable by
  // network/update/background callbacks while persistent config is frozen.
  const runtimeMutations = ['localesSet', 'updateCapabilitySet', 'updateStatusSet', 'updateInfoSet', 'onlineSet', 'diskFullErrorSet', 'databaseReadySet', 'corruptedResourceCountSet', 'invalidGameDataPathSet']
  gate.guardState(state, runtimeMutations)
  const javaGate = getJavaReferenceGate(app)
  javaGate.guardReferenceMutation<{ globalJava: string }>(state, 'config', settings => [settings.globalJava])
  javaGate.guardReferenceMutation<{ globalJava: string }>(state, 'globalJavaSetting', settings => [settings.globalJava])
  javaGate.guardReferenceMutation<string>(state, 'globalJavaSet', java => [java])

  const normalizeLocale = (locale: string) => {
    locale = locale || app.host.getLocale()
    if (locale.startsWith('en')) {
      locale = 'en'
    }
    return locale
  }

  await recoverRestore(app)
  await readJson(settingJsonPath).catch(() => ({})).then(async (rawData) => {
    // SettingSchema uses .catch() for each field, so invalid fields fallback to defaults automatically
    const data = SettingSchema.parse(rawData)
    data.locale = normalizeLocale(data.locale)
    state.config(data)
    const { globalVmOptions, globalPrependCommand, legacyJavaMigrationPath } = rawData
    const vmOptions = Array.isArray(globalVmOptions) && globalVmOptions.length > 0 && globalVmOptions.every(v => typeof v === 'string') ? globalVmOptions as string[] : undefined
    const prependCommand = typeof globalPrependCommand === 'string' && globalPrependCommand ? globalPrependCommand : undefined
    const javaPath = typeof legacyJavaMigrationPath === 'string' ? legacyJavaMigrationPath : data.globalJava
    if (!javaPath || (!vmOptions && !prependCommand)) return

    // Keep the old fields (and their original target) until the profile is durable.
    pendingJavaSettings = { legacyJavaMigrationPath: javaPath, globalVmOptions: vmOptions, globalPrependCommand: prependCommand }
    try {
      const javaJsonPath = join(app.appDataPath, 'java.json')
      const cache = await readJson(javaJsonPath)
      const { all } = JavasSchema.parse(cache)
      const index = all.findIndex(java => java.path === javaPath)
      if (index === -1) return
      const profile = all[index]
      const updates = {
        vmOptions: profile.vmOptions ?? vmOptions,
        prependCommand: profile.prependCommand ?? prependCommand,
      }
      if (updates.vmOptions !== profile.vmOptions || updates.prependCommand !== profile.prependCommand) {
        cache.all[index] = { ...cache.all[index], ...updates }
        await writeFileAtomically(javaJsonPath, JSON.stringify(cache, null, 2))
      }
      pendingJavaSettings = undefined
      migratedJavaSettings = true
    } catch (e) {
      logger.warn('Could not migrate legacy Java settings; keeping them for a later startup.')
      logger.warn(e as Error)
    }
  }).catch((e) => {
    logger.error(e)
    // Still normalize locale with defaults when everything fails
    const data = SettingSchema.parse({})
    data.locale = normalizeLocale(data.locale)
    state.config(data)
  }).finally(async () => {
    if (migratedJavaSettings) {
      saver.schedule()
      // A failed cleanup is safe: the next startup will not overwrite the profile.
      await saver.flush().catch(() => {})
    }
    app.registry.register(kSettings, state)
    state.subscribeAll((mutation: string) => {
      if (runtimeMutations.includes(mutation)) return
      saver.schedule()
    })
  })
}
