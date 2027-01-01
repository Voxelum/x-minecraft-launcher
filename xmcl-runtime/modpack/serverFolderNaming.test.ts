import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { createServerFolder, syncServerInstanceName } from './serverFolderNaming'

const roots: string[] = []
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-server-folder-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })))
})

describe('createServerFolder', () => {
  test('uses the filenamified name when the folder is free', async () => {
    const root = await fixture()
    const path = await createServerFolder(root, 'Break Out Server', 'Server')
    expect(path).toBe(join(root, 'Break Out Server'))
  })

  test('appends the shared " (n)" suffix on collisions', async () => {
    const root = await fixture()
    const first = await createServerFolder(root, 'Break Out Server', 'Server')
    const second = await createServerFolder(root, 'Break Out Server', 'Server')
    const third = await createServerFolder(root, 'Break Out Server', 'Server')
    expect(second).toBe(join(root, 'Break Out Server (2)'))
    expect(third).toBe(join(root, 'Break Out Server (3)'))
    expect(basename(first)).toBe('Break Out Server')
  })

  test('falls back to the fallback name when the name sanitizes to empty', async () => {
    const root = await fixture()
    const path = await createServerFolder(root, '', 'Server')
    expect(basename(path)).toBe('Server')
  })
})

describe('syncServerInstanceName', () => {
  test('keeps the raw name when the folder did not collide', () => {
    expect(syncServerInstanceName('Break Out Server', join('/r', 'Break Out Server'))).toBe('Break Out Server')
  })

  test('mirrors the collision suffix into the display name', () => {
    expect(syncServerInstanceName('Break Out Server', join('/r', 'Break Out Server (2)'))).toBe('Break Out Server (2)')
  })

  test('keeps special characters of the raw name when only the folder is sanitized', () => {
    // filenamify maps ":" to "_"; without a collision the display name keeps
    // the raw pre-sanitized form, like the client-side rule.
    expect(syncServerInstanceName('A:B', join('/r', 'A_B'))).toBe('A:B')
  })
})