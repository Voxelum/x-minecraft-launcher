import { describe, expect, it } from 'vitest'
import { getModProvides, mergeModProvides } from './mod_dependencies'

describe('mergeModProvides', () => {
  it('should register constructor as a mod id before comparing its versions', () => {
    const runtime: Record<string, string> = {}
    mergeModProvides(runtime, { constructor: '1.0.0' })
    expect(runtime).toEqual({ constructor: '1.0.0' })
    mergeModProvides(runtime, { constructor: '0.9.0' })
    expect(runtime).toEqual({ constructor: '1.0.0' })
  })

  it('should keep the newest version if several files provide the same mod', () => {
    const files = [
      { 'fabric-api': '0.92.2+1.20.1', mixinextras: '0.5.4' },
      { create: '6.0.8', flywheel: '1.0.10' },
      { mixinextras: '0.5.10' },
      { flywheel: '1.0.9', mixinextras: '0.5.5' },
    ]
    for (const provides of [files, [...files].reverse()]) {
      const runtime: Record<string, string> = { minecraft: '1.20.1', forge: '' }
      for (const provided of provides) mergeModProvides(runtime, provided)

      expect(runtime).toEqual({
        minecraft: '1.20.1',
        forge: '',
        'fabric-api': '0.92.2+1.20.1',
        mixinextras: '0.5.10',
        create: '6.0.8',
        flywheel: '1.0.10',
      })
    }
  })
})

describe('getModProvides', () => {
  it('should only return the mods of the file itself if nested mods are excluded', () => {
    const fabric = [
      { schemaVersion: 1, id: 'outer', version: '1.0.0', provides: ['outer-alias'] },
      { schemaVersion: 1, id: 'library', version: '2.0.0' },
    ]
    const neoforge: any = {
      modid: 'outer',
      version: '1.0.0',
      children: [],
      nested: [{ modid: 'library', version: '2.0.0', provides: [] }],
    }

    expect(getModProvides({ metadata: { fabric } })).toHaveProperty('library', '2.0.0')
    expect(getModProvides({ metadata: { neoforge } })).toHaveProperty('library', '2.0.0')
    expect(getModProvides({ metadata: { fabric } }, false)).toEqual({
      outer: '1.0.0',
      'outer-alias': '1.0.0',
    })
    expect(getModProvides({ metadata: { neoforge } }, false)).toEqual({ outer: '1.0.0' })
  })
})
