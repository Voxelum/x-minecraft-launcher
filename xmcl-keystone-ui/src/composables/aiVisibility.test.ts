import { effectScope, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { useAiVisible } from './aiVisibility'
import { useOmniDialog } from './omniDialog'

const show = vi.hoisted(() => vi.fn())
vi.mock('./dialog', () => ({ useDialog: () => ({ isShown: ref(false), show, hide: vi.fn() }) }))

it('shares the AI preference across entry points without disabling command search', () => {
  const scope = effectScope()
  try {
    scope.run(() => {
      const visible = useAiVisible()
      const dialog = useOmniDialog()
      expect(visible.value).toBe(true)
      visible.value = false
      dialog.open('agent')
      dialog.toggle('agent')
      expect(show).not.toHaveBeenCalled()
      dialog.open('command')
      expect(show).toHaveBeenCalledWith('command')
      visible.value = true
      dialog.open('agent')
      expect(show).toHaveBeenLastCalledWith('agent')
    })
  } finally {
    scope.stop()
  }
})
