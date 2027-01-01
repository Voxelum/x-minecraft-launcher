import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { LauncherApp } from './LauncherApp'

it.each(['unsupported', 'failed', 'settings error', 'trash', 'permanent'])('deletion policy: %s', async (mode) => {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-trash-'))
  try {
    const source = join(root, 'world')
    const target = join(root, 'trash')
    await writeFile(source, 'save')
    const remove = vi.fn(() => rm(source))
    const trash = vi.fn(async (path: string) => {
      if (mode === 'failed') throw new Error('Cross-volume move failed')
      await rename(path, target)
    })
    const app = {
      registry: { get: async () => {
        if (mode === 'settings error') throw new Error('Settings unavailable')
        return { moveToTrash: mode !== 'permanent' }
      } },
      shell: { trash: mode === 'unsupported' ? undefined : trash },
      getLogger: () => ({ log: vi.fn() }),
    } as unknown as LauncherApp
    const result = LauncherApp.prototype.deletePathToTrashOrRemove.call(app, source, remove)
    if (mode === 'permanent') {
      await result
      expect(remove).toHaveBeenCalledOnce()
      expect(trash).not.toHaveBeenCalled()
      await expect(readFile(source)).rejects.toMatchObject({ code: 'ENOENT' })
    } else if (mode === 'trash') {
      await result
      expect(remove).not.toHaveBeenCalled()
      expect(await readFile(target, 'utf8')).toBe('save')
    } else {
      await expect(result).rejects.toThrow()
      expect(remove).not.toHaveBeenCalled()
      expect(await readFile(source, 'utf8')).toBe('save')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
