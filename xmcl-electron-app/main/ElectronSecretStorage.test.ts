import { expect, it, vi } from 'vitest'
import { ElectronSecretStorage } from './ElectronSecretStorage'

const mocks = vi.hoisted(() => ({
  writeFile: vi.fn(), readFile: vi.fn(async () => Buffer.from('ENC1opaque')),
  encryptStringAsync: vi.fn(), decryptStringAsync: vi.fn(), isAsyncEncryptionAvailable: vi.fn(async () => true),
}))
vi.mock('fs-extra', () => ({ ensureDir: vi.fn(), readFile: mocks.readFile, writeFile: mocks.writeFile }))
vi.mock('electron', () => ({ safeStorage: mocks }))

it.skipIf(process.platform !== 'darwin')('uses async Keychain and never falls back to RAW1 on cancellation', async () => {
  const storage = new ElectronSecretStorage('mock')
  mocks.decryptStringAsync.mockResolvedValue({ result: 'sample' })
  expect(await storage.get('s', 'a')).toBe('sample')
  expect(mocks.decryptStringAsync).toHaveBeenCalledWith(Buffer.from('opaque'))
  mocks.readFile.mockResolvedValueOnce(Buffer.from('legacy'))
  expect(await storage.get('s', 'a')).toBe('sample')
  expect(mocks.decryptStringAsync).toHaveBeenLastCalledWith(Buffer.from('legacy'))
  mocks.readFile.mockResolvedValueOnce(Buffer.from('RAW1old'))
  expect(await storage.get('s', 'a')).toBe('old')
  expect(mocks.decryptStringAsync).toHaveBeenCalledTimes(2)
  storage.setEncryptionDisabledProvider(() => true)
  mocks.isAsyncEncryptionAvailable.mockResolvedValueOnce(false)
  await expect(storage.put('s', 'a', 'replacement')).rejects.toThrow('unavailable')
  expect(mocks.writeFile).not.toHaveBeenCalled()
  expect(mocks.encryptStringAsync).not.toHaveBeenCalled()
  mocks.encryptStringAsync.mockRejectedValueOnce(new Error('cancelled'))
  await expect(storage.put('s', 'a', 'sample')).rejects.toThrow('cancelled')
  expect(mocks.writeFile).not.toHaveBeenCalled()
  mocks.encryptStringAsync.mockResolvedValue(Buffer.from('opaque'))
  await storage.put('s', 'a', 'sample')
  expect(mocks.writeFile).toHaveBeenCalledWith('mock/s@a', Buffer.from('ENC1opaque'))
})
