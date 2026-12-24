import { beforeEach, expect, it, vi } from 'vitest'
import { createVNode, type DirectiveBinding, type ObjectDirective, type RendererNode, type VNode } from 'vue'

const mocks = vi.hoisted(() => ({ setValue: vi.fn(), hoverAllowed: { value: true } }))

vi.mock('@/composables/sharedTooltip', async () => {
  const { ref, shallowRef } = await import('vue')
  const stack = shallowRef([])
  const blocked = ref(false)
  return {
    useSharedTooltipData: () => ({ stack, blocked, setValue: mocks.setValue }),
    hoverShowAllowed: () => mocks.hoverAllowed.value,
    pruneTooltipStack: vi.fn(),
  }
})

import { useSharedTooltipData } from '@/composables/sharedTooltip'
import { vSharedTooltip } from './sharedTooltip'

class TooltipElement extends EventTarget {
  isConnected = true
  private attributes = new Map<string, string>()

  hasAttribute(name: string) { return this.attributes.has(name) }
  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  removeAttribute(name: string) { this.attributes.delete(name) }
  getBoundingClientRect(): DOMRect {
    return { x: 0, y: 0, width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10, toJSON: () => ({}) }
  }
}

const directive = vSharedTooltip as ObjectDirective<TooltipElement>
const binding = { value: 'Hint', modifiers: {} } as DirectiveBinding
const vnode = createVNode('div') as VNode<RendererNode, TooltipElement>

function mount() {
  const element = new TooltipElement()
  directive.mounted!(element, binding, vnode, null)
  return element
}

function unmount(element: TooltipElement) {
  directive.beforeUnmount!(element, binding, vnode, null)
}

beforeEach(() => {
  useSharedTooltipData().stack.value = []
  mocks.setValue.mockClear()
  mocks.hoverAllowed.value = true
})

it('does not reschedule an active tooltip when an unrelated row unmounts', () => {
  const active = mount()
  const unrelated = mount()
  active.dispatchEvent(new Event('mouseenter'))
  expect(mocks.setValue).toHaveBeenCalledExactlyOnceWith(true)

  unmount(unrelated)
  expect(mocks.setValue).toHaveBeenCalledTimes(1)
  expect(useSharedTooltipData().stack.value).toHaveLength(1)

  unmount(active)
  expect(mocks.setValue).toHaveBeenLastCalledWith(false)
  expect(useSharedTooltipData().stack.value).toHaveLength(0)
})

it('still hides a detached tooltip when another row unmounts', () => {
  const detached = mount()
  const unrelated = mount()
  detached.dispatchEvent(new Event('mouseenter'))
  detached.isConnected = false

  unmount(unrelated)
  expect(mocks.setValue).toHaveBeenLastCalledWith(false)
  expect(useSharedTooltipData().stack.value).toHaveLength(0)
  unmount(detached)
})

it('does not show on hover while the window is unfocused or reactivating', () => {
  mocks.hoverAllowed.value = false
  const element = mount()
  element.dispatchEvent(new Event('mouseenter'))
  expect(mocks.setValue).not.toHaveBeenCalled()
  expect(useSharedTooltipData().stack.value).toHaveLength(0)

  mocks.hoverAllowed.value = true
  element.dispatchEvent(new Event('mouseenter'))
  expect(mocks.setValue).toHaveBeenCalledExactlyOnceWith(true)
  expect(useSharedTooltipData().stack.value).toHaveLength(1)

  unmount(element)
})
