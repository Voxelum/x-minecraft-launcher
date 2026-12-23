import { describe, expect, it } from 'vitest'

import { createServerLogStore } from './serverLogStore'

describe('createServerLogStore', () => {
  it('splits chunks into lines and buffers partial lines', () => {
    const store = createServerLogStore()
    store.appendChunk('first\nsecond\npar')
    // The partial line is not committed until its newline arrives...
    expect(store.lineCount).toBe(2)
    // ...but still renders as the newest (transient) line.
    const window = store.getRenderWindow(10)
    expect(window.map((l) => l.text)).toEqual(['par', 'second', 'first'])

    store.appendChunk('tial\n')
    expect(store.lineCount).toBe(3)
    expect(store.getRenderWindow(10).map((l) => l.text)).toEqual(['partial', 'second', 'first'])
  })

  it('strips trailing carriage returns (CRLF consoles)', () => {
    const store = createServerLogStore()
    store.appendChunk('a\r\nb\r\n')
    expect(store.getRenderWindow(10).map((l) => l.text)).toEqual(['b', 'a'])
  })

  it('classifies log4j levels once per line', () => {
    const store = createServerLogStore()
    store.appendChunk(
      [
        '[22:04:29] [Server thread/INFO] [FML]: hello',
        '[22:04:30] [Server thread/WARN] [FML]: careful',
        '[22:04:31] [Server thread/ERROR] [FML]: boom',
        '[22:04:32] [Netty Epoll Server IO #8/FATAL] [FML]: fatal',
        '[22:04:33] [Server thread/DEBUG] [FML]: chatty',
        '[22:04:34] [Server thread/TRACE] [FML]: chattier',
        'plain line',
      ].join('\n') + '\n',
    )
    const byText = new Map(store.getRenderWindow(10).map((l) => [l.text, l]))
    expect(byText.get('[22:04:29] [Server thread/INFO] [FML]: hello')?.level).toBe('info')
    expect(byText.get('[22:04:30] [Server thread/WARN] [FML]: careful')?.level).toBe('warn')
    expect(byText.get('[22:04:31] [Server thread/ERROR] [FML]: boom')?.level).toBe('error')
    expect(byText.get('[22:04:32] [Netty Epoll Server IO #8/FATAL] [FML]: fatal')?.level).toBe(
      'error',
    )
    expect(byText.get('[22:04:33] [Server thread/DEBUG] [FML]: chatty')?.level).toBe('debug')
    expect(byText.get('[22:04:34] [Server thread/TRACE] [FML]: chattier')?.level).toBe('debug')
    expect(byText.get('plain line')?.level).toBe('plain')
  })

  it('colors exception headers and dims inherited stack frames', () => {
    const store = createServerLogStore()
    store.appendChunk(
      [
        '[22:04:29] [Server thread/ERROR] [FML]: Exception caught',
        'java.lang.RuntimeException: bad',
        '\tat com.example.Mod.crash(Mod.java:1)',
        '\t... 3 more',
        'Caused by: java.io.IOException: nope',
      ].join('\n') + '\n',
    )
    const lines = store.getRenderWindow(10).slice().reverse()
    expect(lines[1].level).toBe('error') // unformatted exception header
    expect(lines[2]).toMatchObject({ level: 'error', dim: true }) // stack frame
    expect(lines[3]).toMatchObject({ level: 'error', dim: true }) // "... N more"
    expect(lines[4]).toMatchObject({ level: 'error', dim: true }) // Caused by
  })

  it('marks launcher lines as system and accepts an explicit command kind', () => {
    const store = createServerLogStore()
    store.appendChunk('[XMCL] Server exited with code 0\n')
    store.appendChunk('> stop\n', 'command')
    const lines = store.getRenderWindow(10)
    expect(lines[0]).toMatchObject({ kind: 'command', text: '> stop' })
    expect(lines[1]).toMatchObject({ kind: 'system', text: '[XMCL] Server exited with code 0' })
  })

  it('caps the store, drops oldest lines first and counts them', () => {
    const store = createServerLogStore({ maxLines: 5 })
    store.appendChunk('1\n2\n3\n4\n5\n6\n7\n8\n')
    expect(store.lineCount).toBe(5)
    expect(store.droppedLineCount).toBe(3)
    expect(store.getRenderWindow(10).map((l) => l.text)).toEqual(['8', '7', '6', '5', '4'])
  })

  it('setContent replaces everything and clear resets the counters', () => {
    const store = createServerLogStore()
    store.appendChunk('old\n')
    store.setContent('new\n')
    expect(store.getRenderWindow(10).map((l) => l.text)).toEqual(['new'])
    expect(store.getTailText()).toBe('new\n')
    store.clear()
    expect(store.lineCount).toBe(0)
    expect(store.droppedLineCount).toBe(0)
    expect(store.getTailText()).toBe('')
    expect(store.getRenderWindow(10)).toEqual([])
  })

  it('keeps a recent tail text for pattern scans', () => {
    const store = createServerLogStore()
    store.appendChunk('Done (1.2s)!\nStopping the server\n')
    expect(store.getTailText()).toContain('Done (1.2s)!')
    expect(store.getTailText()).toContain('Stopping the server')
  })

  it('findLastLineIndexMatching scans from the end', () => {
    const store = createServerLogStore()
    store.appendChunk('a\nb\nc\n')
    expect(store.findLastLineIndexMatching((l) => l.text === 'c')).toBe(2)
    expect(store.findLastLineIndexMatching((l) => l.text === 'a')).toBe(0)
    expect(store.findLastLineIndexMatching((l) => l.text === 'z')).toBe(-1)
  })

  it('searches case-insensitively, newest-first, with a capped match list', () => {
    const store = createServerLogStore()
    store.appendChunk('alpha\nBETA\ngamma\nbeta\n')
    const outcome = store.search('beta', 10)
    expect(outcome.total).toBe(2)
    // Newest-first: line 4 ("beta") before line 2 ("BETA").
    expect(outcome.matches.map((m) => m.line.text)).toEqual(['beta', 'BETA'])
    expect(outcome.matches.map((m) => m.lineNumber)).toEqual([4, 2])

    const capped = store.search('beta', 1)
    expect(capped.total).toBe(2)
    expect(capped.matches.map((m) => m.line.text)).toEqual(['beta'])
  })

  it('search does not match dropped lines', () => {
    const store = createServerLogStore({ maxLines: 2 })
    store.appendChunk('needle\nx\ny\n')
    expect(store.search('needle', 10).total).toBe(0)
  })
})