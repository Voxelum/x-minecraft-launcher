import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { useCompactScroll } from './scrollTop'

describe('instance header scrolling', () => {
  it('collapses past the upper threshold and expands below the lower threshold', async () => {
    class ScrollContainer extends EventTarget {
      scrollTop = 0
    }

    const container = new ScrollContainer()
    const compact = ref(false)
    const transitioning = ref(false)
    container.addEventListener('scroll', useCompactScroll(compact, transitioning))

    container.scrollTop = 151
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(true)

    // Inside the hysteresis band the current state is preserved.
    container.scrollTop = 120
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(true)

    container.scrollTop = 99
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(false)

    // Scroll changes are ignored while a transition is running.
    transitioning.value = true
    await nextTick()
    container.scrollTop = 400
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(false)

    transitioning.value = false
    await nextTick()
    expect(compact.value).toBe(true)
  })

  it('listens for scroll changes on the instance page', () => {
    const source = readFileSync(new URL('../views/HomeLayout.vue', import.meta.url), 'utf8')
    const template = parse(source).descriptor.template?.content
    expect(template).toMatch(/@scroll(?:\.passive)?="onScroll"/)
  })
})
