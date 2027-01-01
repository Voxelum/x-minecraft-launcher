import { appendFile, mkdtemp, readFile, readdir, rm } from 'fs-extra'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, test } from 'vitest'
import { AgentHistoryStore } from './history'

const roots: string[] = []

async function tempRoot() {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-agent-history-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('AgentHistoryStore', () => {
  test('imports, appends, updates context and resets a conversation', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const key = { agentId: 'launcher' as const, scope: '/instance' }

    expect(await store.importLegacy({
      key,
      messages: [{ role: 'user', content: 'hello' }],
      context: { locale: 'en' },
    })).toBe('imported')
    expect(await store.importLegacy({ key, messages: [] })).toBe('exists')

    await store.appendMessage(key, { role: 'assistant', content: 'hi' })
    await store.updateContext(key, { locale: 'zh', systemPrompt: 'frozen prompt' })
    await store.updateContext(key, { page: '/mods' })
    expect(await store.load(key)).toMatchObject({
      messages: [
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' },
      ],
      context: { locale: 'zh', systemPrompt: 'frozen prompt', page: '/mods' },
    })

    await store.reset(key)
    expect((await store.load(key)).messages).toEqual([])
  })

  test('creates a session when context arrives before the first message', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const key = { agentId: 'launcher' as const, scope: '/instance' }

    await store.updateContext(key, { systemPrompt: 'first prompt' })

    expect(await store.load(key)).toMatchObject({
      messages: [],
      context: { systemPrompt: 'first prompt' },
    })
  })

  test('isolates conversations and metadata by instance scope', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const first = { agentId: 'launcher' as const, scope: '/instances/first' }
    const second = { agentId: 'launcher' as const, scope: '/instances/second' }

    await store.updateContext(first, { systemPrompt: 'first prompt' })
    await store.appendMessage(first, { role: 'user', content: 'first message' })
    await store.updateContext(second, { systemPrompt: 'second prompt' })
    await store.appendMessage(second, { role: 'user', content: 'second message' })

    expect(await store.load(first)).toMatchObject({
      context: { systemPrompt: 'first prompt' },
      messages: [{ content: 'first message' }],
    })
    expect(await store.load(second)).toMatchObject({
      context: { systemPrompt: 'second prompt' },
      messages: [{ content: 'second message' }],
    })
  })

  test('ignores a malformed trailing line', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const key = { agentId: 'css' as const, scope: 'global' }
    await store.importLegacy({ key, messages: [{ role: 'user', content: 'keep me' }] })
    const [dir] = await readdir(join(root, 'css'))
    await appendFile(join(root, 'css', dir), '{"broken":')
    expect((await store.load(key)).messages).toEqual([{ role: 'user', content: 'keep me' }])
  })

  test('archives the old conversation while starting with an empty active history', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const key = { agentId: 'launcher' as const, scope: '/instance' }
    await store.appendMessage(key, { role: 'user', content: 'keep me' })

    expect(await store.archive(key, 'archive-id')).toBe(true)
    expect((await store.load(key)).messages).toEqual([])
    const archived = (await readdir(join(root, 'launcher', 'archive'), { recursive: true }))
      .find(path => String(path).endsWith('.jsonl'))
    expect(await readFile(join(root, 'launcher', 'archive', String(archived)), 'utf8')).toContain('keep me')

    expect(await store.restoreArchive(key, 'archive-id')).toBe(true)
    expect((await store.load(key)).messages).toEqual([{ role: 'user', content: 'keep me' }])
  })

  test('replaces messages while preserving the session context', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const key = { agentId: 'launcher' as const, scope: '/instance' }
    await store.importLegacy({
      key,
      messages: [{ role: 'user', content: 'old history' }],
      context: { locale: 'zh' },
    })

    await store.replaceMessages(key, [
      { role: 'system', name: 'compaction', content: 'checkpoint', compaction: { tokensBefore: 256_000 } },
      { role: 'user', content: 'recent turn' },
    ])

    expect(await store.load(key)).toMatchObject({
      context: { locale: 'zh' },
      messages: [
        { role: 'system', name: 'compaction', content: 'checkpoint', compaction: { tokensBefore: 256_000 } },
        { role: 'user', content: 'recent turn' },
      ],
    })
  })

  test('preserves a compaction checkpoint when trimming imported history', async () => {
    const root = await tempRoot()
    const store = new AgentHistoryStore(root, () => undefined)
    const key = { agentId: 'launcher' as const, scope: '/instance' }
    const checkpoint = { role: 'system' as const, name: 'compaction', content: 'checkpoint', compaction: { tokensBefore: 256_001 } }
    const messages = [
      checkpoint,
      ...Array.from({ length: 130 }, (_, index) => ({ role: 'user' as const, content: `message-${index}` })),
    ]

    await store.importLegacy({ key, messages })

    const loaded = await store.load(key)
    expect(loaded.messages).toHaveLength(120)
    expect(loaded.messages[0]).toEqual(checkpoint)
    expect(loaded.messages.at(-1)).toEqual({ role: 'user', content: 'message-129' })
  })

  // Inject faults before fs-extra and atomically capture Node's fs functions,
  // without changing the filesystem used by Vitest or mocking the rollback.
  async function runWithFaults(scenario: string) {
    const root = await tempRoot()
    const script = `
      const assert = require('node:assert/strict')
      const fs = require('node:fs')
      const failure = code => Object.assign(new Error(code), { code })
      let renameError = 'EXDEV'
      fs.rename = (source, destination, callback) => callback(failure(renameError))
      const copy = fs.promises.copyFile
      let copies = 0
      let failCopy = false
      let failRestore = false
      let concurrentLoad
      fs.promises.copyFile = async (source, destination) => {
        if (destination.endsWith('.jsonl')) {
          copies++
          if (failCopy) {
            failCopy = false
            await fs.promises.writeFile(destination, 'partial')
            concurrentLoad = store.load(key)
            throw failure('ENOSPC')
          }
          if (failRestore) throw failure('EACCES')
        }
        await copy(source, destination)
      }
      const { AgentHistoryStore } = require(process.argv[1])
      const key = { agentId: 'launcher', scope: '/instance' }
      const warnings = []
      const store = new AgentHistoryStore(process.argv[2], warning => warnings.push(warning))
      const messages = Array.from({ length: 200 }, (_, i) => ({ role: 'user', content: 'message-' + i }))
      ;(async () => { ${scenario} })().catch(error => { console.error(error); process.exitCode = 1 })
    `
    const history = fileURLToPath(new URL('./history.ts', import.meta.url))
    await promisify(execFile)(process.execPath, ['--import', 'tsx', '-e', script, history, root])
    return readdir(join(root, 'launcher'))
  }

  test('publishes history, compaction and archives on EXDEV (#1964)', async () => {
    const files = await runWithFaults(`
      await store.updateContext(key, { systemPrompt: 'first prompt' })
      await store.replaceMessages(key, messages.slice(0, 1))
      await store.appendMessages(key, messages.slice(1))
      assert.equal(await store.archive(key, 'archive-id'), true)
      assert.deepEqual((await store.load(key)).messages, [])
      assert.equal(await store.restoreArchive(key, 'archive-id'), true)
      const loaded = await store.load(key)
      assert.deepEqual(loaded.context, { systemPrompt: 'first prompt' })
      assert.deepEqual(loaded.messages, messages.slice(-120))
      assert.equal(copies, 5)
    `)
    expect(files.filter(file => file !== 'archive')).toEqual([expect.stringMatching(/\.jsonl$/)])
  })

  test('rolls back a partial EXDEV copy and keeps all appended messages if compaction fails', async () => {
    const files = await runWithFaults(`
      failCopy = true
      await store.appendMessages(key, messages)
      assert.equal(warnings.length, 1)
      assert.match(warnings[0], /ENOSPC/)
      assert.deepEqual((await concurrentLoad).messages, messages)
      assert.deepEqual((await store.load(key)).messages, messages)
      failCopy = true
      await assert.rejects(store.updateContext(key, { locale: 'en' }), { code: 'ENOSPC' })
      assert.deepEqual((await store.load(key)).messages, messages)
      failCopy = true
      await assert.rejects(store.archive(key, 'archive-id'), { code: 'ENOSPC' })
      assert.deepEqual((await store.load(key)).messages, messages)
      assert.equal(await store.restoreArchive(key, 'archive-id'), false)
    `)
    expect(files.filter(file => file !== 'archive')).toEqual([expect.stringMatching(/\.jsonl$/)])
  })

  test('surfaces failed compaction rollback and retains both complete recovery files', async () => {
    await runWithFaults(`
      failCopy = failRestore = true
      await assert.rejects(store.appendMessages(key, messages), error => {
        assert.deepEqual(error.errors.map(e => e.code), ['ENOSPC', 'EACCES'])
        const read = path => fs.readFileSync(path, 'utf8').trim().split('\\n').slice(1).map(line => JSON.parse(line).message)
        assert.deepEqual(read(error.backupPath), messages)
        assert.deepEqual(read(error.temporaryPath), messages.slice(-120))
        return true
      })
    `)
  })

  test('rethrows non-EXDEV rename errors without copying', async () => {
    await runWithFaults(`
      renameError = 'EINVAL'
      await assert.rejects(store.updateContext(key, { systemPrompt: 'first prompt' }), { code: 'EINVAL' })
      await store.appendMessage(key, messages[0])
      await assert.rejects(store.archive(key, 'archive-id'), { code: 'EINVAL' })
      assert.equal(copies, 0)
    `)
  })
})
