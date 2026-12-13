import { describe, expect, it } from 'vitest'
import { sort } from './sortBy'
import { ProjectEntry } from '@/util/search'

function makeEntry(title: string, mtime?: number): ProjectEntry {
  return {
    id: title,
    title,
    description: '',
    author: '',
    icon: '',
    installed: mtime !== undefined ? [{ path: `/mods/${title}.jar`, version: '1.0', mtime }] : [],
  } as unknown as ProjectEntry
}

describe('sortBy.sort', () => {
  it('sorts by time_asc with missing/zero mtime at the end and alpha tie-breaker', () => {
    const items = [
      makeEntry('NoMtimeB'),
      makeEntry('Beta', 2000),
      makeEntry('ZeroMtime', 0),
      makeEntry('Alpha', 2000),
      makeEntry('Oldest', 1000),
      makeEntry('NoMtimeA'),
      makeEntry('Newest', 3000),
    ]

    sort('time_asc', items)

    expect(items.map((i) => i.title)).toEqual([
      'Oldest',
      'Alpha',
      'Beta',
      'Newest',
      'NoMtimeA',
      'NoMtimeB',
      'ZeroMtime',
    ])
  })

  it('sorts by time_desc with missing/zero mtime at the end and alpha tie-breaker', () => {
    const items = [
      makeEntry('NoMtimeB'),
      makeEntry('Beta', 2000),
      makeEntry('ZeroMtime', 0),
      makeEntry('Alpha', 2000),
      makeEntry('Oldest', 1000),
      makeEntry('NoMtimeA'),
      makeEntry('Newest', 3000),
    ]

    sort('time_desc', items)

    expect(items.map((i) => i.title)).toEqual([
      'Newest',
      'Alpha',
      'Beta',
      'Oldest',
      'NoMtimeA',
      'NoMtimeB',
      'ZeroMtime',
    ])
  })

  it('sorts group-like objects with direct mtime and name', () => {
    const groups = [
      { name: 'Group B', mtime: 0 },
      { name: 'Group C', mtime: 1000 },
      { name: 'Group A', mtime: 3000 },
    ]

    sort('time_desc', groups)
    expect(groups.map((g) => g.name)).toEqual(['Group A', 'Group C', 'Group B'])

    sort('time_asc', groups)
    expect(groups.map((g) => g.name)).toEqual(['Group C', 'Group A', 'Group B'])
  })

  it('sorts by alpha_asc and alpha_desc with numeric ordering', () => {
    const items = [
      makeEntry('Mod 10', 100),
      makeEntry('Mod 2', 200),
      makeEntry('Mod 1', 300),
    ]

    sort('alpha_asc', items)
    expect(items.map((i) => i.title)).toEqual(['Mod 1', 'Mod 2', 'Mod 10'])

    sort('alpha_desc', items)
    expect(items.map((i) => i.title)).toEqual(['Mod 10', 'Mod 2', 'Mod 1'])
  })

  it('leaves order unchanged when sort is empty', () => {
    const items = [makeEntry('B', 200), makeEntry('A', 100)]
    sort('', items)
    expect(items.map((i) => i.title)).toEqual(['B', 'A'])
  })
})
