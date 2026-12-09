import { describe, expect, it, vi } from 'vitest'
import { scrollHorizontallyOnWheel } from './scrollHorizontallyOnWheel'

describe('scrollHorizontallyOnWheel', () => {
  function setup(overrides: Partial<WheelEvent> = {}, scrollLeft = 100) {
    const element = { scrollLeft, scrollWidth: 1000, clientWidth: 400, scrollBy: vi.fn() }
    const event = { deltaX: 0, deltaY: 40, deltaMode: 0, ctrlKey: false, shiftKey: false, preventDefault: vi.fn(), ...overrides }
    scrollHorizontallyOnWheel(element, event)
    return { element, event }
  }

  it('moves in both directions and converts line and page deltas', () => {
    for (const [deltaY, deltaMode, expected] of [[40, 0, 40], [-3, 1, -48], [1, 2, 400]]) {
      const { element, event } = setup({ deltaY, deltaMode })
      expect(event.preventDefault).toHaveBeenCalledOnce()
      expect(element.scrollBy).toHaveBeenCalledWith({ left: expected, behavior: 'instant' })
    }
  })

  it('leaves vertical scrolling available at either edge', () => {
    for (const [deltaY, scrollLeft] of [[-40, 0], [40, 600], [40, 599.6]]) {
      const { element, event } = setup({ deltaY }, scrollLeft)
      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(element.scrollBy).not.toHaveBeenCalled()
    }
  })

  it('leaves zoom and native horizontal scrolling alone', () => {
    for (const overrides of [{ ctrlKey: true }, { shiftKey: true }, { deltaX: 50 }, { deltaY: 0 }]) {
      const { element, event } = setup(overrides)
      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(element.scrollBy).not.toHaveBeenCalled()
    }
  })
})
