import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { fitCategoryExpansion } from './fitCategoryExpansion'

describe('fitCategoryExpansion', () => {
  it.each([
    [100, [false, false]],
    [110, [true, false]],
    [140, [true, true]],
  ])('expands only categories that fit in %i pixels', async (available, expected) => {
    const categories = [ref(false), ref(false)]
    await fitCategoryExpansion(categories, () =>
      100 + (categories[0].value ? 10 : 0) + (categories[1].value ? 30 : 0) <= available,
    )
    expect(categories.map(category => category.value)).toEqual(expected)
  })

  it('can expand a later category when an earlier one does not fit', async () => {
    const categories = [ref(false), ref(false)]
    await fitCategoryExpansion(categories, () =>
      100 + (categories[0].value ? 30 : 0) + (categories[1].value ? 10 : 0) <= 110,
    )
    expect(categories.map(category => category.value)).toEqual([false, true])
  })
})
