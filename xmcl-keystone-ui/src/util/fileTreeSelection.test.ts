import { describe, expect, it } from 'vitest'
import { toggleFolderSelection } from './fileTreeSelection'

describe('fileTreeSelection', () => {
  const fullTree = [
    {
      path: 'mods',
      children: [
        { path: 'mods/sodium.jar' },
        { path: 'mods/lithium.jar' },
        { path: 'mods/create.jar' },
      ],
    },
    {
      path: 'config',
      children: [{ path: 'config/sodium.json' }],
    },
  ]

  it('only unchecks visible filtered files when unchecking a folder while filtered', () => {
    const filteredTree = [
      {
        path: 'mods',
        children: [{ path: 'mods/sodium.jar' }],
      },
    ]
    const current = ['mods/sodium.jar', 'mods/lithium.jar', 'mods/create.jar', 'config/sodium.json']

    const next = toggleFolderSelection(current, filteredTree, 'mods', true)
    expect(next).toEqual(['mods/lithium.jar', 'mods/create.jar', 'config/sodium.json'])
  })

  it('only checks visible filtered files when checking a folder while filtered', () => {
    const filteredTree = [
      {
        path: 'mods',
        children: [{ path: 'mods/sodium.jar' }],
      },
    ]
    const current = ['config/sodium.json']

    const next = toggleFolderSelection(current, filteredTree, 'mods', false)
    expect(next).toEqual(['config/sodium.json', 'mods/sodium.jar'])
  })

  it('toggles all files under folder when unfiltered', () => {
    const nextChecked = toggleFolderSelection([], fullTree, 'mods', false)
    expect(nextChecked).toEqual(['mods/sodium.jar', 'mods/lithium.jar', 'mods/create.jar'])

    const nextUnchecked = toggleFolderSelection(nextChecked, fullTree, 'mods', true)
    expect(nextUnchecked).toEqual([])
  })
})
