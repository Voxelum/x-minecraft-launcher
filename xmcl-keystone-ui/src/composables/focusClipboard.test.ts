import { describe, expect, it, vi } from 'vitest'
import {
  createFocusClipboardController,
  createSharedProfileClipboardHandler,
  hasInstanceForSharedProfile,
} from './focusClipboard'

describe('focusClipboard', () => {
  it('detects existing instances bound via xmcl-profile upstream or owner sharedProfile', () => {
    const instances = [
      {
        upstream: {
          type: 'xmcl-profile' as const,
          id: 'abc12345',
          url: 'https://api.xmcl.app/p/abc12345',
          revision: 1,
        },
      },
      {
        sharedProfile: {
          id: 'owner9876',
          url: 'https://api.xmcl.app/p/owner9876',
          revision: 2,
        },
      },
    ]

    expect(hasInstanceForSharedProfile(instances, 'abc12345')).toBe(true)
    expect(hasInstanceForSharedProfile(instances, 'owner9876')).toBe(true)
    expect(hasInstanceForSharedProfile(instances, 'other1111')).toBe(false)
  })

  it('opens AddInstanceDialog when clipboard contains a new shared profile URL and deduplicates repeat focuses', async () => {
    let clipboardText = 'https://api.xmcl.app/p/newPack123'
    const openAddInstance = vi.fn()
    const controller = createFocusClipboardController({
      readClipboard: async () => clipboardText,
      handlers: [
        createSharedProfileClipboardHandler({
          getInstances: () => [],
          openAddInstance,
        }),
      ],
    })

    expect(await controller.checkClipboard()).toBe(true)
    expect(openAddInstance).toHaveBeenCalledTimes(1)
    expect(openAddInstance).toHaveBeenCalledWith('https://api.xmcl.app/p/newPack123')

    // Refocusing with the same clipboard content must not re-open the dialog
    expect(await controller.checkClipboard()).toBe(false)
    expect(openAddInstance).toHaveBeenCalledTimes(1)

    // Copying a different shared profile URL triggers again
    clipboardText = 'https://api.xmcl.app/p/secondPack9'
    expect(await controller.checkClipboard()).toBe(true)
    expect(openAddInstance).toHaveBeenCalledTimes(2)
    expect(openAddInstance).toHaveBeenLastCalledWith('https://api.xmcl.app/p/secondPack9')
  })

  it('skips opening AddInstanceDialog when an instance already has the copied profile as upstream', async () => {
    const openAddInstance = vi.fn()
    const controller = createFocusClipboardController({
      readClipboard: async () => 'https://api.xmcl.app/p/alreadyBound1',
      handlers: [
        createSharedProfileClipboardHandler({
          getInstances: () => [
            {
              upstream: {
                type: 'xmcl-profile',
                id: 'alreadyBound1',
                url: 'https://api.xmcl.app/p/alreadyBound1',
                revision: 1,
              },
            },
          ],
          openAddInstance,
        }),
      ],
    })

    expect(await controller.checkClipboard()).toBe(true)
    expect(openAddInstance).not.toHaveBeenCalled()
  })

  it('ignores non-shared-profile clipboard content and respects isActive guard', async () => {
    let active = false
    const openAddInstance = vi.fn()
    const readClipboard = vi.fn(async () => 'https://api.xmcl.app/p/validId123')
    const controller = createFocusClipboardController({
      readClipboard,
      isActive: () => active,
      handlers: [
        createSharedProfileClipboardHandler({
          getInstances: () => [],
          openAddInstance,
        }),
      ],
    })

    // Inactive (e.g. another dialog open) -> does not even read clipboard
    expect(await controller.checkClipboard()).toBe(false)
    expect(readClipboard).not.toHaveBeenCalled()

    // Active with unrelated text -> does not open dialog
    active = true
    readClipboard.mockResolvedValueOnce('https://example.com/not-a-profile')
    expect(await controller.checkClipboard()).toBe(false)
    expect(openAddInstance).not.toHaveBeenCalled()
  })
})
