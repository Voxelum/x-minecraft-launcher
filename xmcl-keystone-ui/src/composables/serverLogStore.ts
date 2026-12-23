/**
 * Session log store for the dedicated-server console pane.
 *
 * Server consoles emit thousands of small chunks while starting, and a
 * modded session easily produces tens of thousands of lines. The store keeps
 * the whole session as immutable, classified lines (capped, oldest dropped
 * first) outside Vue, so:
 *
 * - the component can render only a bounded newest window (cheap DOM that
 *   stays flat no matter how long the session runs),
 * - search can scan the entire retained session, not just the rendered tail,
 * - readiness/stopping/fatal log patterns get a recent tail text to test.
 *
 * Line classification (level, kind) happens once per line at creation; the
 * render path never re-analyzes anything.
 */

export type ServerLogLineLevel = 'error' | 'warn' | 'info' | 'debug' | 'plain'
export type ServerLogLineKind = 'log' | 'command' | 'system'

export interface ServerLogLine {
  /** Stable id for keyed rendering; unique within one store lifetime. */
  id: number
  text: string
  level: ServerLogLineLevel
  kind: ServerLogLineKind
  /** Stack-trace/continuation lines inherit the previous line's level, dimmed. */
  dim: boolean
}

export interface ServerLogSearchResult {
  line: ServerLogLine
  /** 1-based position of the line within the retained store. */
  lineNumber: number
}

export interface ServerLogSearchOutcome {
  /** Newest-first matches, capped at the requested limit. */
  matches: ServerLogSearchResult[]
  /** Total matches in the store, including ones beyond the cap. */
  total: number
}

export const DEFAULT_SERVER_LOG_MAX_LINES = 100_000

/**
 * Recent raw text kept for the readiness/stopping/fatal pattern scans. The
 * patterns look at a tail window (a marker can be split across chunks), not
 * at whole lines, so the store tracks the raw text independently of the
 * parsed line list.
 */
const TAIL_TEXT_LIMIT = 4096

/** [22:04:29] [Netty Epoll Server IO #8/INFO] [FML]: message */
const LOG_LEVEL_PATTERN =
  /^\[\d{2}:\d{2}:\d{2}(?:\.\d+)?\]\s+\[[^\]]*\/(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\]/
/**
 * Unformatted failure lines: exception headers, "Failed to start", SEVERE…
 * No leading `\b` so class names like `java.lang.RuntimeException` match;
 * case-sensitive keeps plain prose ("terrors", "error codes") unaffected.
 */
const EXCEPTION_PATTERN = /(?:Exception|Error|FATAL|SEVERE)\b|Failed to start/
/** Stack-trace frames and their continuations. */
const STACK_CONTINUATION_PATTERN = /^\s*(?:at\s+[\w$.<]|Caused by:|\.\.\.\s+\d+\s+more)/
/** Launcher-injected lines (process-exited marker, echoed system events). */
const SYSTEM_LINE_PATTERN = /^\[XMCL\]/

export function createServerLogStore(options: { maxLines?: number } = {}) {
  const maxLines = options.maxLines ?? DEFAULT_SERVER_LOG_MAX_LINES
  let lines: ServerLogLine[] = []
  let nextId = 1
  /** Partial line assembled from chunks that split it; committed on newline. */
  let pending = ''
  let rawTail = ''
  let droppedLineCount = 0

  function classify(
    text: string,
    previous: ServerLogLine | undefined,
  ): { level: ServerLogLineLevel; dim: boolean } {
    const levelMatch = LOG_LEVEL_PATTERN.exec(text)
    if (levelMatch) {
      switch (levelMatch[1]) {
        case 'FATAL':
        case 'ERROR':
          return { level: 'error', dim: false }
        case 'WARN':
          return { level: 'warn', dim: false }
        case 'DEBUG':
        case 'TRACE':
          return { level: 'debug', dim: false }
        default:
          return { level: 'info', dim: false }
      }
    }
    if (STACK_CONTINUATION_PATTERN.test(text)) {
      // Frames inherit the failing line's color, dimmed, so a stack trace
      // reads as one block instead of uncolored noise.
      return { level: previous?.level ?? 'plain', dim: true }
    }
    if (EXCEPTION_PATTERN.test(text)) {
      return { level: 'error', dim: false }
    }
    return { level: 'plain', dim: false }
  }

  function createLine(text: string, kind: ServerLogLineKind | undefined): ServerLogLine {
    const resolvedKind: ServerLogLineKind =
      kind ?? (SYSTEM_LINE_PATTERN.test(text) ? 'system' : 'log')
    return { id: nextId++, text, kind: resolvedKind, ...classify(text, lines.at(-1)) }
  }

  function trimToCap() {
    const excess = lines.length - maxLines
    if (excess > 0) {
      lines.splice(0, excess)
      droppedLineCount += excess
    }
  }

  /**
   * Ingest raw console text: complete lines become store entries, a trailing
   * partial line stays `pending` until its newline arrives. Trailing `\r`
   * (CRLF consoles) is stripped per line.
   */
  function ingest(text: string, kind?: ServerLogLineKind) {
    if (!text) return
    rawTail = (rawTail + text).slice(-TAIL_TEXT_LIMIT)
    const parts = (pending + text).split('\n')
    pending = parts.pop() ?? ''
    for (const part of parts) {
      lines.push(createLine(part.endsWith('\r') ? part.slice(0, -1) : part, kind))
    }
    trimToCap()
  }

  return {
    /** Retained line count (lines dropped by the cap are not included). */
    get lineCount() {
      return lines.length
    },
    /** Lines dropped oldest-first by the cap since the last reset. */
    get droppedLineCount() {
      return droppedLineCount
    },

    /** Append a raw console chunk (may contain multiple or partial lines). */
    appendChunk(text: string, kind?: ServerLogLineKind) {
      ingest(text, kind)
    },

    /** Replace the whole store content (console-history / setup-log seeding). */
    setContent(text: string) {
      lines = []
      nextId = 1
      pending = ''
      rawTail = ''
      droppedLineCount = 0
      ingest(text)
    },

    clear() {
      lines = []
      nextId = 1
      pending = ''
      rawTail = ''
      droppedLineCount = 0
    },

    /** Recent raw text for the readiness/stopping/fatal pattern scans. */
    getTailText() {
      return rawTail
    },

    /**
     * Newest-first render window: the last `count` committed lines, with the
     * partial line (if any) prepended as the newest entry so in-progress
     * output stays visible while it streams.
     */
    getRenderWindow(count: number): ServerLogLine[] {
      const window: ServerLogLine[] = []
      for (let i = lines.length - 1; i >= 0 && window.length < count; i--) {
        window.push(lines[i])
      }
      if (pending) {
        window.unshift({ id: 0, text: pending, kind: 'log', ...classify(pending, lines.at(-1)) })
      }
      return window
    },

    /** Index of the last line matching `predicate` (scans from the end), or -1. */
    findLastLineIndexMatching(predicate: (line: ServerLogLine) => boolean): number {
      for (let i = lines.length - 1; i >= 0; i--) {
        if (predicate(lines[i])) return i
      }
      return -1
    },

    /**
     * Case-insensitive substring search over the whole retained store.
     * Scans newest-first: `matches` keeps the latest `limit` hits and `total`
     * counts every hit. Line numbers are positions within the retained
     * store (they shift once the cap drops older lines).
     */
    search(query: string, limit: number): ServerLogSearchOutcome {
      const q = query.toLowerCase()
      const matches: ServerLogSearchResult[] = []
      let total = 0
      for (let i = lines.length - 1; i >= 0; i--) {
        if (lines[i].text.toLowerCase().includes(q)) {
          total++
          if (matches.length < limit) matches.push({ line: lines[i], lineNumber: i + 1 })
        }
      }
      return { matches, total }
    },
  }
}

export type ServerLogStore = ReturnType<typeof createServerLogStore>