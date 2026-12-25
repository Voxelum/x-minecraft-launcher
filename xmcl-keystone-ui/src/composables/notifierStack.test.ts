import { describe, expect, it } from 'vitest'
import type { LocalNotification } from './notifier'
import { NOTIFIER_STACK_CAP, visibleSlice } from './notifierStack'

const n = (i: number): LocalNotification => ({ title: `n${i}` })

describe('visibleSlice', () => {
  it('returns an empty window for an empty queue', () => {
    expect(visibleSlice([])).toEqual({ visible: [], hiddenCount: 0 })
  })

  it('shows every entry newest-first while the queue fits the cap', () => {
    const slice = visibleSlice([n(1), n(2)])
    expect(slice.visible.map((v) => v.title)).toEqual(['n2', 'n1'])
    expect(slice.hiddenCount).toBe(0)
  })

  it('collapses older entries behind the overflow count', () => {
    const slice = visibleSlice([n(1), n(2), n(3), n(4), n(5)])
    expect(slice.visible.map((v) => v.title)).toEqual(['n5', 'n4', 'n3'])
    expect(slice.hiddenCount).toBe(2)
  })

  it('honors a custom cap (the expanded stack)', () => {
    const queue = [n(1), n(2), n(3), n(4)]
    const slice = visibleSlice(queue, queue.length)
    expect(slice.visible.map((v) => v.title)).toEqual(['n4', 'n3', 'n2', 'n1'])
    expect(slice.hiddenCount).toBe(0)
  })

  it('exposes the cap constant', () => {
    expect(NOTIFIER_STACK_CAP).toBe(3)
  })
})