import { MinecraftFolder, Version, createMinecraftProcessWatcher } from '@xmcl/core'
import { EventEmitter } from 'events'
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { diagnoseServerInstallation } from './installer'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function put(path: string, content: string | Buffer) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

describe('Local Server installer & process watcher regressions', () => {
  it('P1-5: diagnoseServerInstallation does not validate Forge shim jar against vanilla server.jar sha1', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-server-diag-'))
    roots.push(root)
    const minecraft = MinecraftFolder.from(root)
    const shimRel = 'net/minecraftforge/forge/1.20.4-49.0.1/forge-1.20.4-49.0.1-shim.jar'
    await put(minecraft.getLibraryByPath(shimRel), 'shim-jar-bytes')

    const serverVersion = {
      id: '1.20.4-forge-49.0.1',
      minecraftVersion: '1.20.4',
      jar: shimRel,
      libraries: [],
      arguments: { jvm: [], game: [] },
    }
    const baseVersion = {
      id: '1.20.4',
      minecraftVersion: '1.20.4',
      downloads: {
        server: {
          sha1: '0000000000000000000000000000000000000000',
          size: 100,
          url: 'https://example.com/vanilla-server.jar',
        },
      },
      libraries: [],
      arguments: { jvm: [], game: [] },
    } as any

    const issue = await diagnoseServerInstallation(serverVersion, minecraft, baseVersion, {
      checksum: vi.fn(async () => '1111111111111111111111111111111111111111'),
    })

    expect(issue?.jar).toBeUndefined()
  })

  it('P1-7: createMinecraftProcessWatcher emits minecraft-window-ready on server "Done (" output even across chunks', () => {
    const proc = new EventEmitter() as any
    proc.stdout = new EventEmitter()
    proc.stderr = new EventEmitter()

    const watcher = createMinecraftProcessWatcher(proc)
    let ready = false
    watcher.on('minecraft-window-ready', () => {
      ready = true
    })

    proc.stdout.emit('data', Buffer.from('[12:00:01] [Server thread/INFO]: Do'))
    proc.stdout.emit('data', Buffer.from('ne (3.421s)! For help, type "help"\n'))

    expect(ready).toBe(true)
  })
})
