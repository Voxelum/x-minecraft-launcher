import { SettingSchema, Settings } from '@xmcl/runtime-api'
import { writeFile } from 'atomically'
import { access, readJson } from 'fs-extra'
import { constants } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import locales from '../../assets/locales.json'
import { join } from 'path'
import { LauncherAppPlugin } from '~/app'
import { ServiceStateManager } from '~/service'
import { kSettings } from './settings'
import { getRestoreGate } from '~/infra/restoreGate'
import { recoverRestore } from '~/infra/recoverRestore'
import { getJavaReferenceGate } from '~/java/javaReferenceGate'

async function readSettings(path: string): Promise<object | undefined> {
  try {
    const raw: unknown = await readJson(path)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid setting.json')
    return raw
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    // JSON syntax errors can include excerpts of private settings in their message.
    if (e instanceof SyntaxError) throw new Error('Invalid setting.json')
    throw e
  }
}

export const pluginSettings: LauncherAppPlugin = async (app) => {
  const stateManager = await app.registry.get(ServiceStateManager)
  const state = stateManager.registerStatic(new Settings(), 'settings')
  const logger = app.getLogger('Settings')
  const settingJsonPath = join(app.appDataPath, 'setting.json')

  const gate = getRestoreGate(app)
  let previous: SettingSchema
  const saver = gate.writer(async () => {
    try {
      const snapshot = SettingSchema.parse(state)
      const output = { ...snapshot }
      // A stale session (including one that started on fallback defaults) must
      // not undo preferences written since it loaded. Only merge at field level.
      const raw = await readSettings(settingJsonPath)
      if (raw !== undefined) {
        // Atomic rename requires directory access but can otherwise bypass a read-only file.
        await access(settingJsonPath, constants.W_OK)
        const disk = SettingSchema.parse(raw)
        for (const key of Object.keys(disk) as (keyof SettingSchema)[]) {
          if (Object.hasOwn(raw, key) && isDeepStrictEqual(snapshot[key], previous[key])) {
            Object.assign(output, { [key]: disk[key] })
          }
        }
      }
      await writeFile(settingJsonPath, JSON.stringify(output, null, 2) + '\n')
      previous = snapshot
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
    if (locale.startsWith('en') && !Object.hasOwn(locales, locale)) {
      locale = 'en'
    }
    return locale
  }

  await recoverRestore(app)
  let data: SettingSchema
  try {
    data = SettingSchema.parse((await readSettings(settingJsonPath)) ?? {})
  } catch (e) {
    logger.warn(`Fail to load ${settingJsonPath}: ${(e as NodeJS.ErrnoException).code ?? 'invalid settings'}`)
    data = SettingSchema.parse({})
  }
  data.locale = normalizeLocale(data.locale)
  state.config(data)
  previous = SettingSchema.parse(state)
  app.registry.register(kSettings, state)
  state.subscribeAll((mutation: string) => {
    if (runtimeMutations.includes(mutation)) return
    saver.schedule()
  })
}
