import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { useCompactScroll } from './scrollTop'

describe('instance header scrolling', () => {
  it('updates the compact state on scroll events at the threshold', () => {
    class ScrollContainer extends EventTarget {
      scrollTop = 0
    }

    const container = new ScrollContainer()
    const compact = ref(false)
    container.addEventListener('scroll', useCompactScroll(compact))

    container.scrollTop = 151
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(true)

    container.scrollTop = 150
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(false)

    container.scrollTop = 400
    container.dispatchEvent(new Event('scroll'))
    container.scrollTop = 0
    container.dispatchEvent(new Event('scroll'))
    expect(compact.value).toBe(false)
  })

  it('listens for scroll changes on the instance page', () => {
    const source = readFileSync(new URL('../views/HomeLayout.vue', import.meta.url), 'utf8')
    const template = parse(source).descriptor.template?.content
    expect(template).toMatch(/@scroll(?:\.passive)?="onScroll"/)
  })
})
