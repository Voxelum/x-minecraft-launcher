import { describe, expect, it } from 'vitest'
import { parseServerWhitelist, serializeServerWhitelist } from './serverWhitelist'

describe('parseServerWhitelist', () => {
  it('reads entries with name and uuid', () => {
    const content = JSON.stringify({ entries: [{ uuid: 'abc', name: 'Steve' }], version: 1 })
    expect(parseServerWhitelist(content)).toEqual([{ name: 'Steve', uuid: 'abc' }])
  })

  it('tolerates missing uuids and junk entries', () => {
    const content = '{"entries":[{"name":"Steve"},{"nope":1},null],"version":1}'
    expect(parseServerWhitelist(content)).toEqual([{ name: 'Steve', uuid: '' }])
  })

  it('returns an empty list when entries are absent', () => {
    expect(parseServerWhitelist('{"version":1}')).toEqual([])
  })

  it('throws on malformed JSON so callers can surface it', () => {
    expect(() => parseServerWhitelist('{not json')).toThrow()
  })
})

describe('serializeServerWhitelist', () => {
  it('writes the vanilla document shape', () => {
    const content = serializeServerWhitelist([{ name: 'Steve', uuid: 'abc' }])
    expect(JSON.parse(content)).toEqual({ entries: [{ uuid: 'abc', name: 'Steve' }], version: 1 })
  })

  it('round-trips through the parser', () => {
    const players = [{ name: 'Steve', uuid: 'abc' }, { name: 'Alex', uuid: '' }]
    expect(parseServerWhitelist(serializeServerWhitelist(players))).toEqual(players)
  })
})
