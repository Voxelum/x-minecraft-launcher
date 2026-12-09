import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { ZipFile } from 'yazl'
import { includeAs, writeZipFile } from './zip'

describe('zip includeAs', () => {
  const dirs: string[] = []

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true })))
  })

  test('packs directory contents at archive root when zipPath is empty without leading slash', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-zip-test-'))
    dirs.push(dir)
    const src = join(dir, 'world')
    await mkdir(join(src, 'region'), { recursive: true })
    await writeFile(join(src, 'level.dat'), 'nbt')
    await writeFile(join(src, 'region', 'r.0.0.mca'), 'chunk')

    const dest = join(dir, 'out.zip')
    const zip = new ZipFile()
    await includeAs(zip, src, '')
    await writeZipFile(zip, dest)

    // Verify no error was thrown and archive contains relative paths without leading slash
    const { open } = await import('@xmcl/unzip')
    const opened = await open(dest)
    const names: string[] = []
    await new Promise<void>((resolve, reject) => {
      opened.on('entry', (entry) => {
        names.push(entry.fileName)
        opened.readEntry()
      })
      opened.on('end', () => resolve())
      opened.on('error', reject)
      opened.readEntry()
    })
    opened.close()
    expect(names.sort()).toEqual(['level.dat', 'region/', 'region/r.0.0.mca'])
  })
})
