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
