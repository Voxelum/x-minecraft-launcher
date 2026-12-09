import { readFileSync } from 'node:fs'
import { compileStyle, parse } from '@vue/compiler-sfc'
import { expect, it } from 'vitest'

it('applies scrollbar styles to the scroll containers rather than their descendants', () => {
  const source = readFileSync(new URL('../components/MarketBase.vue', import.meta.url), 'utf8')
  const style = parse(source).descriptor.styles.find((s) => s.content.includes('::-webkit-scrollbar'))
  expect(style).toBeDefined()
  const result = compileStyle({ source: style!.content, filename: 'MarketBase.vue', id: 'data-v-test', scoped: style!.scoped })
  expect(result.errors).toEqual([])

  for (const container of [
    '#left-pane',
    '.market-right',
    '.market-filter-cache',
    '.market-filter-card > .overflow-y-auto',
    '.market-filter-card .tab',
    '.mod-detail',
  ]) {
    for (const pseudo of ['::-webkit-scrollbar', '::-webkit-scrollbar-thumb:vertical', '::-webkit-scrollbar-track:vertical']) {
      expect(result.code).toContain(`${container}${pseudo}`)
    }
  }
})
