import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import * as resource from '@xmcl/resource'
import { sql } from 'kysely'
import { expect, test, vi } from 'vitest'
import { type LauncherApp, kGameDataPath } from '~/app'
import { ServiceStateManager } from '~/service'
import { kSettings } from '~/settings'
import { kResourceContext, kResourceDatabaseTelemetry } from './index'
import { pluginResourceWorker } from './pluginResourceWorker'

vi.mock('./resource.worker?worker', () => ({ default: vi.fn() }))
vi.mock('@xmcl/worker', () => ({ createLazyWorker: () => [{}, vi.fn()] }))
vi.mock('~/app', () => ({ kGameDataPath: Symbol('game') }))
vi.mock('~/infra', () => ({ ImageStorage: class {}, ZipManager: class {} }))
vi.mock('~/service', () => ({ ServiceStateManager: class {} }))

async function start(dir: string, onError = vi.fn()) {
  const databaseReadySet = vi.fn()
  const values = new Map<unknown, unknown>([
    [kGameDataPath, () => dir],
    [ServiceStateManager, { get: () => undefined }],
    [kSettings, { databaseReadySet }],
  ])
  const disposers: Array<() => void | Promise<void>> = []
  const app = {
    appDataPath: dir,
    registry: {
      get: async (key: unknown) => values.get(key),
      getIfPresent: async (key: unknown) => values.get(key),
      register: (key: unknown, value: unknown) => values.set(key, value),
    },
    registryDisposer: (dispose: () => void) => disposers.push(dispose),
    getLogger: () => ({ warn: vi.fn(), error: onError }),
  } as unknown as LauncherApp
  await pluginResourceWorker(app, {} as never)
  return {
    databaseReadySet,
    telemetry: await app.registry.get(kResourceDatabaseTelemetry),
    db: (await app.registry.get(kResourceContext)).db,
    dispose: async () => { for (const dispose of disposers) await dispose() },
  }
}

for (const transient of [true, false]) {
  test(`preserves the original resource database through a ${transient ? 'short' : 'persistent'} startup lock`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-resource-lock-'))
    const owner = new DatabaseSync(join(dir, 'resources.sqlite'))
    let app: Awaited<ReturnType<typeof start>> | undefined
    try {
      owner.exec(`PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL;
        CREATE TABLE sentinel (id INTEGER); INSERT INTO sentinel VALUES (42)`)
      const error = vi.fn().mockImplementationOnce(() => {
        if (transient) setImmediate(() => owner.close())
      })
      app = await start(dir, error)
      expect(error.mock.calls[0][0].message).toBe('database is locked')
      expect((await readdir(dir)).filter(name => name.endsWith('.bk'))).toEqual([])
      expect(app.telemetry).toMatchObject({ ready: transient, recovered: transient })
      expect(app.databaseReadySet).toHaveBeenLastCalledWith(transient)
      if (!transient) {
        await app.dispose()
        owner.close()
        app = await start(dir)
        expect(app.telemetry.ready).toBe(true)
      }
      expect((await sql`select id from sentinel`.execute(app.db)).rows).toEqual([{ id: 42 }])
    } finally {
      if (owner.isOpen) owner.close()
      await app?.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })
}

for (const transient of [true, false]) {
  test(`reports only the final status when migration errors ${transient ? 'recover' : 'exhaust retries'}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-resource-retry-'))
    // Use a real SQLite error that reaches the dialect's onError callback (unlike a lock).
    const migrate = vi.spyOn(resource, 'migrate')
    const fail: typeof resource.migrate = async (db) => {
      await sql`select * from missing_table`.execute(db)
      return []
    }
    if (transient) migrate.mockImplementationOnce(fail)
    else migrate.mockImplementation(fail)
    let app: Awaited<ReturnType<typeof start>> | undefined
    try {
      app = await start(dir)
      expect(app.telemetry).toMatchObject({ attempts: transient ? 2 : 3, ready: transient, recovered: transient })
      expect(app.databaseReadySet.mock.calls).toEqual([[transient]])
      if (transient) {
        // The same error after startup must still surface the warning.
        await expect(sql`select * from missing_table`.execute(app.db)).rejects.toThrow('no such table')
        expect(app.databaseReadySet.mock.calls).toEqual([[true], [false]])
      }
    } finally {
      migrate.mockRestore()
      await app?.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })
}
