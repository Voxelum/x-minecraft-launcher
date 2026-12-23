import { afterEach, expect, it, vi } from 'vitest'
import { ElectronSecretStorage } from './ElectronSecretStorage'
import { StagingStorage } from './stagingStorage'

vi.mock('electron', () => ({ safeStorage: {} }))

afterEach(() => vi.restoreAllMocks())

it('waits for Electron readiness and the same-instance probe before allowing storage access', async () => {
  let start!: () => void
  const ready = new Promise<void>((resolve) => { start = resolve })
  const check = vi.spyOn(ElectronSecretStorage.prototype, 'checkAvailability').mockResolvedValue(undefined)
  const read = vi.spyOn(ElectronSecretStorage.prototype, 'get').mockResolvedValue(undefined)
  const storage = new StagingStorage('unused', ready)
  const pending = storage.get('sample', 'sample')
  expect(check).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
  start()
  await pending
  expect(check.mock.contexts).toEqual([storage])
  expect(read).toHaveBeenCalledTimes(1)
})

it('does not touch existing data when the QA round trip fails', async () => {
  vi.spyOn(ElectronSecretStorage.prototype, 'checkAvailability').mockRejectedValue(new Error('secure_storage_unavailable'))
  const read = vi.spyOn(ElectronSecretStorage.prototype, 'get').mockResolvedValue(undefined)
  const write = vi.spyOn(ElectronSecretStorage.prototype, 'put').mockResolvedValue(undefined)
  const storage = new StagingStorage('unused', Promise.resolve())
  const results = await Promise.allSettled([storage.ready, storage.get('sample', 'sample'), storage.put('sample', 'sample', '')])
  expect(results.map(r => r.status)).toEqual(['rejected', 'rejected', 'rejected'])
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
})
