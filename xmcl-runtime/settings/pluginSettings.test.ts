import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { AppManifest, SettingSchema, Settings, SharedState } from '@xmcl/runtime-api'
import { join } from 'path'
import * as fsExtra from 'fs-extra'
import { writeFile as writeFileAtomically } from 'atomically'

vi.mock('atomically', () => ({ writeFile: vi.fn() }))

vi.mock('~/infra/recoverRestore', () => ({ recoverRestore: vi.fn().mockResolvedValue(undefined) }))

vi.mock('fs-extra', () => ({
  readJson: vi.fn(),
  writeJson: vi.fn(),
}))

vi.mock('~/service', () => ({
  ServiceStateManager: class MockServiceStateManager {
    registerStatic<T>(state: T, key: string) {
      return state
    }
  },
}))

describe('pluginSettings', () => {
  let mockApp: any
  let mockManifest: AppManifest
  let mockState: SharedState<Settings>
  let mockLogger: any
  let subscribeCallback: (() => void) | null = null
  let registeredDisposer: (() => Promise<void>) | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    subscribeCallback = null
    registeredDisposer = null

    mockLogger = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    }

    const settings = new Settings()
    mockState = Object.assign(settings, {
      id: 'settings',
      subscribeAll: vi.fn((cb: () => void) => {
        subscribeCallback = cb
      }),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      unsubscribeAll: vi.fn(),
      revalidate: vi.fn(),
    }) as unknown as SharedState<Settings>

    mockManifest = {} as AppManifest

    mockApp = {
      appDataPath: '/mock/app/data',
      registry: {
        get: vi.fn().mockResolvedValue({
          registerStatic: vi.fn().mockReturnValue(mockState),
        }),
        register: vi.fn(),
      },
      getLogger: vi.fn().mockReturnValue(mockLogger),
      registryDisposer: vi.fn((disposer: () => Promise<void>) => {
        registeredDisposer = disposer
      }),
      host: {
        getLocale: vi.fn().mockReturnValue('en-US'),
      },
    }
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('migrates only to the previously selected Java and preserves explicit profile values', async () => {
    const other = { path: '/java/17', version: '17', majorVersion: 17 }
    const selected = { path: '/java/21', version: '21', majorVersion: 21, prependCommand: '' }
    vi.mocked(fsExtra.readJson)
      .mockResolvedValueOnce({ globalJava: selected.path, globalVmOptions: ['-Dexample=a b'], globalPrependCommand: 'legacy' })
      .mockResolvedValueOnce({ all: [other, selected] })
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)
    expect(writeFileAtomically).toHaveBeenCalledWith(join(mockApp.appDataPath, 'java.json'), expect.any(String))
    const written = vi.mocked(writeFileAtomically).mock.calls[0][1] as string
    expect(JSON.parse(written)).toEqual({ all: [other, { ...selected, vmOptions: ['-Dexample=a b'] }] })
    await registeredDisposer!()
    const saved = vi.mocked(fsExtra.writeJson).mock.calls[0][1]
    expect(saved).not.toHaveProperty('globalVmOptions')
    expect(saved).not.toHaveProperty('globalPrependCommand')
  })

  test('does not touch the Java cache when the legacy fields are already gone', async () => {
    vi.mocked(fsExtra.readJson).mockResolvedValue({ globalJava: '/java/21' })
    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)
    expect(fsExtra.readJson).toHaveBeenCalledTimes(1)
    expect(writeFileAtomically).not.toHaveBeenCalled()
    expect(fsExtra.writeJson).not.toHaveBeenCalled()
  })

  test('retains the original target and arguments if the Java profile is missing', async () => {
    vi.mocked(fsExtra.readJson)
      .mockResolvedValueOnce({ globalJava: '/java/old', globalVmOptions: ['-Dold=true'] })
      .mockResolvedValueOnce({ all: [] })
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)
    expect(writeFileAtomically).not.toHaveBeenCalled()
    mockState.globalJavaSet('/java/new')
    subscribeCallback!()
    await registeredDisposer!()
    expect(vi.mocked(fsExtra.writeJson).mock.calls[0][1]).toMatchObject({
      globalJava: '/java/new',
      legacyJavaMigrationPath: '/java/old',
      globalVmOptions: ['-Dold=true'],
    })
  })

  test('maintenance rejects direct persistent config and retains saver errors for explicit drain', async () => {
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({})
    vi.mocked(fsExtra.writeJson).mockRejectedValue(new Error('disk busy'))
    const { pluginSettings } = await import('./pluginSettings')
    const { getRestoreGate } = await import('~/infra/restoreGate')
    await pluginSettings(mockApp, mockManifest)
    subscribeCallback!()
    await vi.advanceTimersByTimeAsync(1000)
    const gate = getRestoreGate(mockApp)
    await expect(gate.enter(() => {})).rejects.toThrow('disk busy')
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)
    subscribeCallback!()
    await gate.enter(() => {})
    expect(() => mockState.localeSet('de')).toThrow('maintenance')
    expect(() => mockState.onlineSet(true)).not.toThrow()
    expect(mockState.online).toBe(true)
    const before = vi.mocked(fsExtra.writeJson).mock.calls.length
    gate.publish(() => mockState.config(SettingSchema.parse({ locale: 'zh-CN' })))
    await registeredDisposer!()
    expect(fsExtra.writeJson).toHaveBeenCalledTimes(before)
    gate.release(true)
    expect(() => mockState.localeSet('de')).toThrow('maintenance')
  })

  test('Java update flush persists global settings and propagates save errors', async () => {
    vi.mocked(fsExtra.readJson).mockResolvedValue({})
    vi.mocked(fsExtra.writeJson).mockRejectedValue(new Error('settings save failed'))
    const { pluginSettings } = await import('./pluginSettings')
    const { getRestoreGate } = await import('~/infra/restoreGate')
    await pluginSettings(mockApp, mockManifest)
    subscribeCallback!()
    await expect(getRestoreGate(mockApp).flushWriters('java-update')).rejects.toThrow('settings save failed')
    expect(fsExtra.writeJson).toHaveBeenCalledOnce()
  })

  test('loads and persists explicit AppImage ownership through the settings saver', async () => {
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({ appImageUpdateMode: 'self-managed' })
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)
    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)
    expect(mockState.appImageUpdateMode).toBe('self-managed')
    mockState.appImageUpdateModeSet('external')
    subscribeCallback!()
    await vi.advanceTimersByTimeAsync(1100)
    expect(fsExtra.writeJson).toHaveBeenLastCalledWith(
      join('/mock/app/data', 'setting.json'),
      expect.objectContaining({ appImageUpdateMode: 'external' }),
      { spaces: 2 },
    )
  })

  test('should load settings from setting.json', async () => {
    const mockSettings: SettingSchema = SettingSchema.parse({
      locale: 'zh-CN',
      autoDownload: true,
      theme: 'light',
      maxSockets: 32,
    })

    vi.mocked(fsExtra.readJson).mockResolvedValue(mockSettings)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    // Wait for the async readJson to complete
    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    expect(fsExtra.readJson).toHaveBeenCalledWith(join('/mock/app/data', 'setting.json'))
  })

  test('should use host locale when no locale is set', async () => {
    vi.mocked(fsExtra.readJson).mockResolvedValue({})

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    expect(mockApp.host.getLocale).toHaveBeenCalled()
  })

  test('should normalize English locale to "en"', async () => {
    vi.mocked(fsExtra.readJson).mockResolvedValue({ locale: 'en-GB' })

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    // The state.config should be called with locale normalized to 'en'
    expect(mockState.locale).toBe('en')
  })

  test('should handle missing setting.json gracefully', async () => {
    vi.mocked(fsExtra.readJson).mockRejectedValue(new Error('File not found'))

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    // Verify settings are initialized with defaults (locale normalized to 'en' from 'en-US')
    expect(mockState.locale).toBe('en')
    expect(mockState.theme).toBe('dark')
    expect(mockState.developerMode).toBe(false)
    expect(mockState.autoDownload).toBe(false)
    expect(mockState.httpProxy).toBe('')
    expect(mockState.httpProxyEnabled).toBe(false)
    expect(mockState.globalHideLauncher).toBe(true)
    expect(mockState.discordPresence).toBe(true)
    expect(mockState.enableDedicatedGPUOptimization).toBe(true)
  })

  test('should save settings when state changes', async () => {
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({})
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(subscribeCallback).not.toBeNull()
    })

    // Trigger a state change
    subscribeCallback!()

    // Fast-forward past the debounce time (1000ms)
    await vi.advanceTimersByTimeAsync(1100)

    expect(fsExtra.writeJson).toHaveBeenCalledWith(
      join('/mock/app/data', 'setting.json'),
      expect.any(Object),
      { spaces: 2 },
    )
  })

  test('should flush pending saves on dispose', async () => {
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({})
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(subscribeCallback).not.toBeNull()
    })

    // Trigger a state change
    subscribeCallback!()

    // Call the disposer before the debounce time
    expect(registeredDisposer).not.toBeNull()
    await registeredDisposer!()

    // Should have flushed the save
    expect(fsExtra.writeJson).toHaveBeenCalled()
  })

  test('should not propagate writeJson failure as unhandled rejection', async () => {
    // Regression: 0.56.7 telemetry showed `Error: EPERM ... open setting.json`
    // hitting 153 users (1.48%→2.44%). The saver previously let writeJson
    // errors bubble up as unhandled rejections that landed in trackException.
    // The fix logs the error and swallows it so the next state change retries.
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({})
    const epermErr: any = new Error("EPERM: operation not permitted, open 'setting.json'")
    epermErr.code = 'EPERM'
    vi.mocked(fsExtra.writeJson).mockRejectedValue(epermErr)

    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const { pluginSettings } = await import('./pluginSettings')
      await pluginSettings(mockApp, mockManifest)
      await vi.waitFor(() => {
        expect(subscribeCallback).not.toBeNull()
      })

      subscribeCallback!()
      await vi.advanceTimersByTimeAsync(1100)

      expect(fsExtra.writeJson).toHaveBeenCalled()
      expect(mockLogger.warn).toHaveBeenCalled()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  test('should log error when settings parsing fails', async () => {
    vi.mocked(fsExtra.readJson).mockResolvedValue({ invalidField: 'invalid' })

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    // Settings should still be registered even if parsing has issues
    expect(mockApp.registry.register).toHaveBeenCalled()
  })

  test('should re-normalize malformed setting json to valid settings object', async () => {
    // Malformed settings with wrong types - zod will coerce or use defaults
    vi.mocked(fsExtra.readJson).mockResolvedValue({
      locale: '', // empty locale will use host locale
      autoDownload: false,
      theme: 'dark',
      maxSockets: 32,
      unknownField: 'should be ignored', // extra fields are stripped
    })

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    // Verify settings are normalized - locale normalized from host locale
    expect(mockState.locale).toBe('en') // normalized from host locale 'en-US'
    expect(mockState.theme).toBe('dark')
    expect(mockState.autoDownload).toBe(false)
    expect(mockState.maxSockets).toBe(32) // value from file
    expect(mockState.developerMode).toBe(false) // default value
    expect(mockState.discordPresence).toBe(true) // default from Settings class
  })

  test('should salvage valid fields and use defaults for invalid fields', async () => {
    // Malformed settings with some valid and some invalid fields
    vi.mocked(fsExtra.readJson).mockResolvedValue({
      locale: 12345, // invalid - should be string, will use default
      theme: 'light', // valid - should be preserved
      maxSockets: 128, // valid - should be preserved
      developerMode: 'yes', // invalid - should be boolean, will use default
      httpProxy: 'http://proxy.example.com', // valid - should be preserved
    })

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    // Valid fields should be preserved
    expect(mockState.theme).toBe('light') // valid value from file
    expect(mockState.maxSockets).toBe(128) // valid value from file
    expect(mockState.httpProxy).toBe('http://proxy.example.com') // valid value from file

    // Invalid fields should use defaults (locale normalized from host)
    expect(mockState.locale).toBe('en') // default normalized from host locale
    expect(mockState.developerMode).toBe(false) // default value
  })

  test('should use default settings when json has invalid types and parsing throws', async () => {
    // Malformed settings with types that cause zod parsing to fail
    vi.mocked(fsExtra.readJson).mockResolvedValue({
      locale: 12345, // should be string - causes parse error
      theme: { invalid: 'object' }, // should be enum string
    })

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(mockApp.registry.register).toHaveBeenCalled()
    })

    // Invalid fields use defaults, but settings are still normalized
    // Settings are initialized with normalized defaults
    expect(mockState.locale).toBe('en') // normalized from host locale
    expect(mockState.theme).toBe('dark') // default value (invalid value was rejected)
    expect(mockState.developerMode).toBe(false)
  })

  test('should save correct content when developerMode changes from false to true', async () => {
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({ developerMode: false })
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(subscribeCallback).not.toBeNull()
    })

    // Simulate user changing developerMode from false to true
    mockState.developerMode = true

    // Trigger the subscription callback (simulating state change notification)
    subscribeCallback!()

    // Fast-forward past the debounce time (1000ms)
    await vi.advanceTimersByTimeAsync(1100)

    expect(fsExtra.writeJson).toHaveBeenCalledWith(
      join('/mock/app/data', 'setting.json'),
      {
        locale: 'en',
        appImageUpdateMode: 'external',
        autoDownload: false,
        autoInstallOnAppQuit: false,
        allowPrerelease: false,
        apiSetsPreference: '',
        apiSets: [{ name: 'bmcl', url: 'https://bmclapi2.bangbang93.com' }],
        httpProxy: '',
        httpProxyEnabled: false,
        theme: 'dark',
        maxSockets: 8,
        maxAPISockets: 16,
        replaceNatives: 'legacy-only',
        globalMinMemory: 0,
        globalMaxMemory: 0,
        globalAssignMemory: false,
        globalJava: '',
        globalPreferredJavaVendor: 'default',
        globalMcOptions: [],
        globalFastLaunch: false,
        globalHideLauncher: true,
        globalShowLog: false,
        globalSyncGameLanguage: false,
        globalDisableAuthlibInjector: false,
        globalDisableElyByAuthlib: false,
        globalPreExecuteCommand: '',
        globalEnv: {},
        discordPresence: true,
        developerMode: true,
        disableTelemetry: false,
        multiplayerTransport: 'webrtc',
        agentEndpoint: '',
        agentModel: '',
        linuxTitlebar: false,
        enableDedicatedGPUOptimization: true,
        windowTranslucent: false,
        quickActionShortcut: '',
        globalResolution: {},
        agentControlEnabled: true,
        agentControlPort: 0,
        agentControlAllowNewInstances: true,
        agentControlWritableRoots: ['config', 'kubejs', 'defaultconfigs', 'scripts'],
        agentControlInstanceIds: [],
      },
      { spaces: 2 },
    )
  })

  test('should persist default value instead of malformed value when saving', async () => {
    vi.useFakeTimers()
    vi.mocked(fsExtra.readJson).mockResolvedValue({})
    vi.mocked(fsExtra.writeJson).mockResolvedValue(undefined)

    const { pluginSettings } = await import('./pluginSettings')
    await pluginSettings(mockApp, mockManifest)

    await vi.waitFor(() => {
      expect(subscribeCallback).not.toBeNull()
    })

    // Simulate user setting malformed values directly to the state object
    // These would be invalid according to the schema
    ;(mockState as any).theme = 'invalid-theme' // should be 'dark' | 'light' | 'system'
    ;(mockState as any).maxSockets = 'not-a-number' // should be number

    // Trigger the subscription callback
    subscribeCallback!()

    // Fast-forward past the debounce time
    await vi.advanceTimersByTimeAsync(1100)

    // The saved data should have default values for malformed fields
    // and preserve valid values for other fields
    expect(fsExtra.writeJson).toHaveBeenCalledWith(
      join('/mock/app/data', 'setting.json'),
      {
        locale: 'en',
        appImageUpdateMode: 'external',
        autoDownload: false,
        autoInstallOnAppQuit: false,
        allowPrerelease: false,
        apiSetsPreference: '',
        apiSets: [{ name: 'bmcl', url: 'https://bmclapi2.bangbang93.com' }],
        httpProxy: '',
        httpProxyEnabled: false,
        theme: 'dark', // default value, not 'invalid-theme'
        maxSockets: 8, // default value, not 'not-a-number'
        maxAPISockets: 16,
        replaceNatives: 'legacy-only',
        globalMinMemory: 0,
        globalMaxMemory: 0,
        globalAssignMemory: false,
        globalJava: '',
        globalPreferredJavaVendor: 'default',
        globalMcOptions: [],
        globalFastLaunch: false,
        globalHideLauncher: true,
        globalShowLog: false,
        globalSyncGameLanguage: false,
        globalDisableAuthlibInjector: false,
        globalDisableElyByAuthlib: false,
        globalPreExecuteCommand: '',
        globalEnv: {},
        discordPresence: true,
        developerMode: false,
        disableTelemetry: false,
        multiplayerTransport: 'webrtc',
        agentEndpoint: '',
        agentModel: '',
        linuxTitlebar: false,
        enableDedicatedGPUOptimization: true,
        windowTranslucent: false,
        quickActionShortcut: '',
        globalResolution: {},
        agentControlEnabled: true,
        agentControlPort: 0,
        agentControlAllowNewInstances: true,
        agentControlWritableRoots: ['config', 'kubejs', 'defaultconfigs', 'scripts'],
        agentControlInstanceIds: [],
      },
      { spaces: 2 },
    )
  })
})
