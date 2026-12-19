import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  cleanGamepadName,
  detectGamepadType,
  getGamepadLabels,
  isNonGamepadDevice,
  isRealGamepad,
  isVirtualGamepad,
  vibrateGamepad,
  useGamepad, useSharedGamepads,
} from './gamepad'

function createMockGamepad(overrides: Partial<Gamepad> = {}): Gamepad {
  const buttons = Array.from({ length: 16 }, () => ({
    pressed: false,
    touched: false,
    value: 0,
  }))
  return {
    axes: [0, 0, 0, 0],
    buttons,
    connected: true,
    hapticActuators: [],
    id: 'Xbox Wireless Controller (Standard Gamepad)',
    index: 0,
    mapping: 'standard',
    timestamp: 100,
    vibrationActuator: null,
    ...overrides,
  } as Gamepad
}

describe('gamepad helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('detectGamepadType identifies major controller families', () => {
    expect(detectGamepadType('Valve Steam Deck Controller')).toBe('steamdeck')
    expect(detectGamepadType('Nintendo Switch Pro Controller (Vendor: 057e Product: 2009)')).toBe('switch')
    expect(detectGamepadType('DualSense Wireless Controller (054c:0ce6)')).toBe('ps5')
    expect(detectGamepadType('DualShock 4 Wireless Controller (054c:09cc)')).toBe('ps4')
    expect(detectGamepadType('Sony PlayStation 3 Controller')).toBe('ps3')
    expect(detectGamepadType('Twin USB Joystick')).toBe('ps2')
    expect(detectGamepadType('Dolphin Wiimote')).toBe('wii')
    expect(detectGamepadType('Xbox 360 Controller')).toBe('xbox')
  })

  test('getGamepadLabels uses distinct Switch X/Y labels and correct confirm/cancel mapping', () => {
    const switchLabels = getGamepadLabels('switch')
    expect(switchLabels.confirm).toBe('B')
    expect(switchLabels.cancel).toBe('A')
    expect(switchLabels.keyboard).toBe('X')
    expect(switchLabels.backspace).toBe('Y')
    expect(switchLabels.keyboard).not.toBe(switchLabels.backspace)

    const xboxLabels = getGamepadLabels('xbox')
    expect(xboxLabels.confirm).toBe('A')
    expect(xboxLabels.cancel).toBe('B')
    expect(xboxLabels.keyboard).toBe('Y')
    expect(xboxLabels.backspace).toBe('X')
  })

  test('cleanGamepadName strips vendor/standard suffixes and normalizes Nintendo names', () => {
    expect(cleanGamepadName('Xbox Wireless Controller (Vendor: 045e Product: 02ea) (Standard Gamepad)')).toBe(
      'Xbox Wireless Controller',
    )
    expect(cleanGamepadName('Nintendo Switch Pro Controller')).toBe('Nintendo Switch Pro Controller')
    expect(cleanGamepadName('Joy-Con (L+R)')).toBe('Nintendo Joy-Con')
  })

  test('isRealGamepad filters virtual, non-gamepad, disconnected, and low-button devices', () => {
    expect(isNonGamepadDevice('Logitech Gaming Mouse')).toBe(true)
    expect(isVirtualGamepad('vJoy Virtual Joystick')).toBe(true)

    expect(isRealGamepad(createMockGamepad())).toBe(true)
    expect(isRealGamepad(createMockGamepad({ connected: false }))).toBe(false)
    expect(isRealGamepad(createMockGamepad({ id: 'vJoy Device' }))).toBe(false)
    expect(isRealGamepad(createMockGamepad({ id: 'USB Headset Audio' }))).toBe(false)
    expect(
      isRealGamepad(
        createMockGamepad({
          id: 'Unknown Generic HID',
          mapping: '',
          buttons: Array.from({ length: 12 }, () => ({ pressed: false, touched: false, value: 0 })),
        }),
      ),
    ).toBe(false)
    expect(
      isRealGamepad(
        createMockGamepad({
          id: '8BitDo Pro 2',
          mapping: '',
          buttons: Array.from({ length: 4 }, () => ({ pressed: false, touched: false, value: 0 })),
        }),
      ),
    ).toBe(true)
  })

  describe('vibrateGamepad', () => {
    beforeEach(() => {
      vi.resetAllMocks()
    })

    test('targets only the specified gamepadIndex', async () => {
      const playFirst = vi.fn().mockResolvedValue('complete')
      const playSecond = vi.fn().mockResolvedValue('complete')
      const pad0 = createMockGamepad({
        index: 0,
        vibrationActuator: { playEffect: playFirst } as unknown as GamepadHapticActuator,
      })
      const pad2 = createMockGamepad({
        index: 2,
        vibrationActuator: { playEffect: playSecond } as unknown as GamepadHapticActuator,
      })
      vi.stubGlobal('navigator', {
        getGamepads: () => [pad0, null, pad2],
      })

      const ok = await vibrateGamepad({ gamepadIndex: 2, duration: 150, strongMagnitude: 0.5, weakMagnitude: 0.25 })
      expect(ok).toBe(true)
      expect(playSecond).toHaveBeenCalledWith('dual-rumble', {
        duration: 150,
        strongMagnitude: 0.5,
        weakMagnitude: 0.25,
      })
      expect(playFirst).not.toHaveBeenCalled()
    })

    test('returns false when navigator.getGamepads is unavailable', async () => {
      vi.stubGlobal('navigator', {})
      expect(await vibrateGamepad()).toBe(false)
    })
  })
})

test('missing or unsupported target never rumbles another controller', async () => {
  const playEffect = vi.fn()
  const other = createMockGamepad({ vibrationActuator: { playEffect } as unknown as GamepadHapticActuator })
  vi.stubGlobal('navigator', { getGamepads: () => [other, createMockGamepad({ index: 1 })] })
  expect(await vibrateGamepad({ gamepadIndex: 1 })).toBe(false)
  expect(await vibrateGamepad({ gamepadIndex: 2 })).toBe(false)
  expect(playEffect).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

test('selection during confirm survives held input without reentry and routes triggers', () => {
  const core = useGamepad()
  const { gamepads } = useSharedGamepads()
  vi.stubGlobal('document', { querySelectorAll: () => [], activeElement: null })
  const onConfirm = vi.fn(() => core.selectGamepad(1))
  const onInnerTab = vi.fn()
  core.registerContext('picker', { onConfirm, onInnerTab })
  function frame(key: number) {
    const first = createMockGamepad()
    const second = createMockGamepad({ index: 1 })
    Object.assign(first.buttons[0], { pressed: true })
    Object.assign(second.buttons[key], { pressed: true })
    gamepads.value = [first, second, createMockGamepad({ index: 2, buttons: [] })]
  }
  frame(0)
  const list = core.connectedGamepads.value
  expect(list).toHaveLength(2)
  expect(core.selectGamepad(2)).toBe(false)
  frame(0)
  expect(core.connectedGamepads.value).toBe(list)
  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(core.activeIndex.value).toBe(1)
  frame(6)
  frame(6)
  frame(7)
  expect(onInnerTab.mock.calls).toEqual([['prev'], ['next']])
  core.unregisterContext('picker')
  gamepads.value = [createMockGamepad()]
  expect(core.activeIndex.value).toBe(0)
  vi.unstubAllGlobals()
})
