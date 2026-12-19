import { expect, it, vi } from 'vitest'
import { createPackWriter } from './bigPicturePackOrder'

it('serializes edits against disk and preserves raw IDs and hidden slots after a failed write', async () => {
  const files = ['a.zip', 'folder', 'b.zip'].map(fileName => ({ fileName }))
  let disk = ['vanilla', 'a.zip', 'fabric', 'mod_resources', 'file/folder', 'mod:unknown']
  const report = vi.fn()
  const write = createPackWriter({
    async getGameOptions() { return { resourcePacks: disk } },
    async editGameSetting({ resourcePacks }) {
      if (resourcePacks.length < 6) throw new Error('failed')
      disk = resourcePacks
    },
  }, report)
  write('instance', files, 'folder', 'disable')
  write('instance', files, 'a.zip', -1)
  await write('instance', files, 'b.zip', 'enable')
  expect(report).toHaveBeenCalledTimes(1)
  expect(disk).toEqual(['vanilla', 'file/folder', 'fabric', 'mod_resources', 'a.zip', 'mod:unknown', 'file/b.zip'])
})

it('orders writes across drawer remounts without blocking other instances', async () => {
  const files = [{ fileName: 'a' }, { fileName: 'b' }]
  const disk = new Map<string, string[]>()
  const gate = Promise.withResolvers<void>()
  const service = {
    async getGameOptions(path: string) { return { resourcePacks: disk.get(path) } },
    async editGameSetting({ instancePath, resourcePacks }: { instancePath: string; resourcePacks: string[] }) {
      if (instancePath === 'first') await gate.promise
      disk.set(instancePath, resourcePacks)
    },
  }
  const first = createPackWriter(service, vi.fn())
  const reopened = createPackWriter(service, vi.fn())
  const a = first('first', files, 'a', 'enable')
  const b = reopened('first', files, 'b', 'enable')
  await reopened('other', files, 'a', 'enable')
  expect(disk.get('other')).toEqual(['file/a'])
  gate.resolve()
  await Promise.all([a, b])
  expect(disk.get('first')).toEqual(['file/a', 'file/b'])
})
