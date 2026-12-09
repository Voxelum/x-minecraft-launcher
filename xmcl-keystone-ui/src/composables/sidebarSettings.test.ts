import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { useClassicSidebarTooltipDirection, type SidebarPosition } from './sidebarSettings'

describe('classic sidebar tooltip direction', () => {
  it('points inward when the sidebar changes sides', () => {
    const position = ref<SidebarPosition>('left')
    const direction = useClassicSidebarTooltipDirection(position)
    expect(direction.value).toBe('right')
    position.value = 'right'
    expect(direction.value).toBe('left')
    position.value = 'left'
    expect(direction.value).toBe('right')
  })
})
