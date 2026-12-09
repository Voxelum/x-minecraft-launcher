import { createRenderer, defineComponent, effectScope, h, nextTick, provide, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { kDialogModel, useDialog, useDialogModel, useRetainedDialogs, type DialogModelData } from './dialog'

class MemoryDialogChannel {
  static channels: MemoryDialogChannel[] = []
  static messages = 0

  private listener: ((event: MessageEvent) => void) | undefined

  constructor() {
    MemoryDialogChannel.channels.push(this)
  }

  addEventListener(_type: 'message', listener: (event: MessageEvent) => void) {
    this.listener = listener
  }

  postMessage(message: DialogModelData<unknown>) {
    MemoryDialogChannel.messages += 1
    for (const channel of MemoryDialogChannel.channels) {
      if (channel !== this) channel.listener?.({ data: structuredClone(message) } as MessageEvent)
    }
  }
}

describe('dialog model', () => {
  it('does not echo a dialog update received from another window', async () => {
    MemoryDialogChannel.channels = []
    MemoryDialogChannel.messages = 0
    const first = useDialogModel(new MemoryDialogChannel())
    const second = useDialogModel(new MemoryDialogChannel())

    first.current.value = { dialog: 'multiplayer-login', parameter: undefined }
    await nextTick()
    await nextTick()

    expect(second.current.value.dialog).toBe('multiplayer-login')
    expect(MemoryDialogChannel.messages).toBe(1)
  })

  describe('lazy dialog lifecycle', () => {
    it('retains a closing dialog until its leave transition finishes, even when another opens', () => {
      const scope = effectScope()
      scope.run(() => {
        const current = ref('friends')
        const lifecycle = useRetainedDialogs(current, { friends: {}, feedback: {} })
        lifecycle.onMounted('friends')

        current.value = 'feedback'
        lifecycle.onMounted('feedback')
        expect(lifecycle.dialogs.value).toEqual(['friends', 'feedback'])

        lifecycle.onAfterLeave('friends')
        expect(lifecycle.dialogs.value).toEqual(['feedback'])
        current.value = ''
        expect(lifecycle.dialogs.value).toEqual(['feedback'])
        lifecycle.onAfterLeave('feedback')
        expect(lifecycle.dialogs.value).toEqual([])
      })
      scope.stop()
    })

    it('keeps a reopened dialog and removes one closed before it mounted', () => {
      const scope = effectScope()
      scope.run(() => {
        const current = ref('friends')
        const lifecycle = useRetainedDialogs(current, { friends: {}, feedback: {} })
        lifecycle.onMounted('friends')
        current.value = ''
        current.value = 'friends'
        lifecycle.onAfterLeave('friends')
        expect(lifecycle.dialogs.value).toEqual(['friends'])

        current.value = 'feedback'
        current.value = ''
        expect(lifecycle.dialogs.value).toEqual(['friends'])
        lifecycle.onAfterLeave('friends')
        expect(lifecycle.dialogs.value).toEqual([])
      })
      scope.stop()
    })
  })

  it('runs onShown when a dialog mounts after it was opened', () => {
    MemoryDialogChannel.channels = []
    const model = useDialogModel(new MemoryDialogChannel())
    const parameter = { source: 'lazy-dialog' }
    model.current.value = { dialog: 'lazy', parameter }
    const shown: unknown[] = []
    const renderer = createRenderer<Record<string, never>, Record<string, never>>({
      patchProp() {},
      insert() {},
      remove() {},
      createElement: () => ({}),
      createText: () => ({}),
      createComment: () => ({}),
      setText() {},
      setElementText() {},
      parentNode: () => null,
      nextSibling: () => null,
    })
    const Dialog = defineComponent({
      setup() {
        useDialog('lazy', value => shown.push(value))
        return () => null
      },
    })
    const Root = defineComponent({
      setup() {
        provide(kDialogModel, model)
        return () => h(Dialog)
      },
    })

    const app = renderer.createApp(Root)
    app.mount({})

    expect(shown).toEqual([parameter])
    app.unmount()
  })
})