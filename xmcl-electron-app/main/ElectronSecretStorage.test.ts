import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { join } from 'path'
import { ElectronSecretStorage } from './ElectronSecretStorage'

const fs = vi.hoisted(() => ({ ensureDir: vi.fn(), writeFile: vi.fn(), readFile: vi.fn(), rename: vi.fn(), unlink: vi.fn() }))
const safe = vi.hoisted(() => ({
  encryptStringAsync: vi.fn(), decryptStringAsync: vi.fn(), isAsyncEncryptionAvailable: vi.fn(),
  encryptString: vi.fn(), decryptString: vi.fn(), isEncryptionAvailable: vi.fn(), getSelectedStorageBackend: vi.fn(),
}))
vi.mock('fs-extra', () => fs)
vi.mock('electron', () => ({ safeStorage: safe }))

const unavailable = 'secure_storage_unavailable'
const native = new Error('private details')
let storage: ElectronSecretStorage
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'darwin' } }))
  safe.isAsyncEncryptionAvailable.mockResolvedValue(true)
  safe.encryptStringAsync.mockResolvedValue(Buffer.from('opaque'))
  safe.decryptStringAsync.mockResolvedValue({ result: 'sample' })
  fs.unlink.mockResolvedValue(undefined)
  storage = new ElectronSecretStorage('mock')
})
afterEach(() => { vi.unstubAllGlobals() })

async function rejects(promise: Promise<unknown>, code = unavailable) {
  await expect(promise).rejects.toMatchObject({ code, message: code })
  await expect(promise).rejects.not.toHaveProperty('cause')
}

it('reads marked and legacy data and distinguishes absence from errors', async () => {
  for (const blob of ['ENC1opaque', 'legacy', 'RAW1old']) {
    fs.readFile.mockResolvedValueOnce(Buffer.from(blob))
    expect(await storage.get('s', 'a')).toBe(blob === 'RAW1old' ? 'old' : 'sample')
  }
  expect(safe.decryptStringAsync.mock.calls).toEqual([[Buffer.from('opaque')], [Buffer.from('legacy')]])
  fs.readFile.mockRejectedValueOnce({ code: 'ENOENT' }).mockRejectedValueOnce(native)
  expect(await storage.get('s', 'a')).toBeUndefined()
  await rejects(storage.get('s', 'a'), 'secure_storage_read_failed')
  fs.readFile.mockResolvedValue(Buffer.from('ENC1opaque'))
  safe.decryptStringAsync.mockRejectedValueOnce(native)
  await rejects(storage.get('s', 'a'))
  expect(fs.writeFile).not.toHaveBeenCalled()
})

it('never downgrades Mac writes and replaces via private sibling', async () => {
  storage.setEncryptionDisabledProvider(() => true)
  safe.isAsyncEncryptionAvailable.mockResolvedValueOnce(false)
  await rejects(storage.put('s', 'a', 'sample'))
  safe.encryptStringAsync.mockRejectedValueOnce(native)
  await rejects(storage.put('s', 'a', 'sample'))
  expect(fs.writeFile).not.toHaveBeenCalled()
  await storage.put('s', 'a', 'sample')
  const temp = fs.writeFile.mock.calls[0][0]
  expect(temp).toMatch(/^mock[/\\]\.[a-f0-9]+\.tmp$/)
  expect(fs.writeFile).toHaveBeenCalledWith(temp, Buffer.from('ENC1opaque'), { flag: 'wx', mode: 0o600 })
  expect(fs.rename).toHaveBeenCalledWith(temp, join('mock', 's@a'))
  expect(safe.encryptString).not.toHaveBeenCalled()
})

it.each(['writeFile', 'rename'] as const)('cleans only the temporary file on %s failure', async (op) => {
  fs[op].mockRejectedValueOnce(native)
  await rejects(storage.put('s', 'a', 'sample'), 'secure_storage_write_failed')
  const temp = fs.writeFile.mock.calls[0][0]
  expect(temp).not.toBe(join('mock', 's@a'))
  expect(fs.unlink.mock.calls).toEqual([[temp]])
  if (op === 'writeFile') expect(fs.rename).not.toHaveBeenCalled()
})

it('shares only in-flight probes and retries with fresh samples without IO', async () => {
  const first = storage.checkAvailability()
  expect(storage.checkAvailability()).toBe(first)
  await rejects(first)
  safe.decryptStringAsync.mockImplementation(async () => ({ result: safe.encryptStringAsync.mock.calls[1][0] }))
  await storage.checkAvailability()
  expect(safe.encryptStringAsync).toHaveBeenCalledTimes(2)
  expect(safe.encryptStringAsync.mock.calls[0]).not.toEqual(safe.encryptStringAsync.mock.calls[1])
  for (const fn of Object.values(fs)) expect(fn).not.toHaveBeenCalled()
})

it('rejects basic_text and disabled encryption for required Linux writes', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }))
  safe.isEncryptionAvailable.mockReturnValue(true)
  safe.getSelectedStorageBackend.mockReturnValue('basic_text')
  const put = () => storage.put('s', 'a', 'sample', { requireEncryption: true })
  await rejects(put())
  safe.getSelectedStorageBackend.mockReturnValue('kwallet6')
  storage.setEncryptionDisabledProvider(() => true)
  await rejects(put())
  expect(fs.writeFile).not.toHaveBeenCalled()
  storage.setEncryptionDisabledProvider(() => false)
  safe.encryptString.mockReturnValue(Buffer.from('opaque'))
  safe.decryptString.mockReturnValue('sample')
  await put()
  expect(fs.writeFile.mock.calls[0][1]).toEqual(Buffer.from('ENC1opaque'))
})
