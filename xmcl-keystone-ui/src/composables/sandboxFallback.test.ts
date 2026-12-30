import { describe, expect, test, vi } from 'vitest'
import { promptSandboxFallback, resolveSandboxFallbackPrompt } from './sandboxFallback'

describe('sandbox fallback prompt', () => {
  test('resolves the user decision', async () => {
    const show = vi.fn()
    const hide = vi.fn()
    const promise = promptSandboxFallback(show, hide, 'module-missing', new AbortController().signal)
    expect(show).toHaveBeenCalledWith({ id: expect.any(Number), reason: 'module-missing' })
    const id = show.mock.calls[0]![0].id as number
    resolveSandboxFallbackPrompt(id, true)
    await expect(promise).resolves.toBe(true)
  })

  test('resolves false and hides the dialog when the launch is aborted', async () => {
    const show = vi.fn()
    const hide = vi.fn()
    const controller = new AbortController()
    const promise = promptSandboxFallback(show, hide, 'init-failed', controller.signal)
    controller.abort()
    await expect(promise).resolves.toBe(false)
    expect(hide).toHaveBeenCalled()
  })

  test('resolves false immediately when already aborted', async () => {
    const show = vi.fn()
    const hide = vi.fn()
    const controller = new AbortController()
    controller.abort()
    await expect(promptSandboxFallback(show, hide, undefined, controller.signal)).resolves.toBe(false)
    expect(show).not.toHaveBeenCalled()
  })
})
