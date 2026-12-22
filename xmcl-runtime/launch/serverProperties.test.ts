import { createServer, type Server } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SERVER_PORT, getServerPort, isPortFree, parseServerProperties, setServerPropertyInContent } from './serverProperties'

describe('parseServerProperties', () => {
  it('parses keys, skipping comments and blank lines', () => {
    const result = parseServerProperties([
      '# comment',
      'server-port=25565',
      '',
      '! alternate comment',
      '  motd = A Minecraft Server  ',
      'max-players=20',
    ].join('\n'))
    expect(result).toEqual({
      'server-port': '25565',
      motd: 'A Minecraft Server',
      'max-players': '20',
    })
  })

  it('keeps further = characters inside the value', () => {
    expect(parseServerProperties('motd=a=b=c')).toEqual({ motd: 'a=b=c' })
  })

  it('handles CRLF line endings and an empty document', () => {
    expect(parseServerProperties('online-mode=true\r\nlevel-seed=x\r\n')).toEqual({
      'online-mode': 'true',
      'level-seed': 'x',
    })
    expect(parseServerProperties('')).toEqual({})
    expect(parseServerProperties('\n# only a comment\n')).toEqual({})
  })

  it('ignores lines without a usable key', () => {
    expect(parseServerProperties('=orphan\nno-separator\n=')).toEqual({})
  })
})

describe('setServerPropertyInContent', () => {
  it('replaces an existing value in place, preserving comments and order', () => {
    const content = ['# header', 'server-port=25565', 'motd=old', 'online-mode=true', ''].join('\n')
    expect(setServerPropertyInContent(content, 'server-port', '25570')).toBe(
      ['# header', 'server-port=25570', 'motd=old', 'online-mode=true', ''].join('\n'),
    )
  })

  it('replaces the first occurrence of a repeated key only', () => {
    const content = 'motd=one\nmotd=two\n'
    expect(setServerPropertyInContent(content, 'motd', 'new')).toBe('motd=new\nmotd=two\n')
  })

  it('appends a missing key and normalizes the trailing newline', () => {
    expect(setServerPropertyInContent('a=1', 'b', '2')).toBe('a=1\nb=2\n')
    expect(setServerPropertyInContent('', 'server-port', '25565')).toBe('server-port=25565\n')
    expect(setServerPropertyInContent('# c\n', 'motd', 'hi')).toBe('# c\nmotd=hi\n')
  })

  it('does not touch comment lines that look like assignments', () => {
    const content = '#motd=commented\nmotd=real\n'
    expect(setServerPropertyInContent(content, 'motd', 'new')).toBe('#motd=commented\nmotd=new\n')
  })

  it('rejects invalid keys and multi-line values', () => {
    expect(() => setServerPropertyInContent('', '../etc', 'x')).toThrow(TypeError)
    expect(() => setServerPropertyInContent('', 'a b', 'x')).toThrow(TypeError)
    expect(() => setServerPropertyInContent('', 'motd', 'a\nb')).toThrow(TypeError)
    expect(() => setServerPropertyInContent('', 'motd', 'a\r\nb')).toThrow(TypeError)
  })

  it('round-trips through the parser', () => {
    const content = setServerPropertyInContent('server-port=25565\nmotd=a=b\n', 'max-players', '20')
    expect(parseServerProperties(content)).toEqual({ 'server-port': '25565', motd: 'a=b', 'max-players': '20' })
  })
})

describe('getServerPort', () => {
  it('falls back to the default for missing or invalid values', () => {
    expect(getServerPort({})).toBe(DEFAULT_SERVER_PORT)
    expect(getServerPort({ 'server-port': '' })).toBe(DEFAULT_SERVER_PORT)
    expect(getServerPort({ 'server-port': 'abc' })).toBe(DEFAULT_SERVER_PORT)
  })

  it('clamps out-of-range ports', () => {
    expect(getServerPort({ 'server-port': '0' })).toBe(1)
    expect(getServerPort({ 'server-port': '99999' })).toBe(65535)
    expect(getServerPort({ 'server-port': '25577' })).toBe(25577)
  })
})

describe('isPortFree', () => {
  let holder: Server | undefined
  afterEach(async () => {
    const server = holder
    holder = undefined
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  function occupy(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = createServer()
      server.once('error', reject)
      server.listen(port, () => {
        holder = server
        const address = server.address()
        resolve(typeof address === 'object' && address ? address.port : port)
      })
    })
  }

  it('reports a bound port as unavailable', async () => {
    const port = await occupy(0)
    expect(await isPortFree(port)).toBe(false)
  })

  it('reports a released ephemeral port as available', async () => {
    const port = await occupy(0)
    const server = holder!
    holder = undefined
    await new Promise<void>((resolve) => server.close(() => resolve()))
    expect(await isPortFree(port)).toBe(true)
  })
})
