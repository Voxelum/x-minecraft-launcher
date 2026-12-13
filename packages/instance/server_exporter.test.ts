import { describe, it, expect, vi, afterEach } from 'vitest'
import { ServerFSExporter, ServerExporter } from './server_exporter'
import { ServerSSHExporter } from './server_exporter_ssh'
import { ServerOptions } from '@xmcl/core'
import { EventEmitter } from 'events'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

class DummyExporter extends ServerExporter {
  copied: Array<{ from: string; to: string }> = []
  emitted: Array<{ path: string; content: string }> = []

  constructor(minecraftPath: string) {
    super(minecraftPath)
  }

  copyFile(from: string, to: string) {
    this.copied.push({ from, to })
  }
  emitFile(path: string, content: string) {
    this.emitted.push({ path, content })
  }
  async end(): Promise<void> {}
}

describe('server_exporter', () => {
  const dirs: string[] = []

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
  })

  it('ServerFSExporter basic behavior', async () => {
    const exporter = new DummyExporter('/fake')

    const ops: ServerOptions = {
      classPath: ['libs/a.jar', 'libs/b.jar'],
      extraJVMArgs: [],
      serverExectuableJarPath: undefined,
      mainClass: 'net.minecraft.server.Main',
    } as any

    // create some files list
    const files = ['plugins/mod.jar', 'config/settings.conf']

    // call exportInstance
    await exporter.exportInstance('/server', ops as any, files)

    // it should have emitted server.bat and server.sh
    const emittedPaths = exporter.emitted.map((e) => e.path).sort()
    expect(emittedPaths).toContain('server.bat')
    expect(emittedPaths).toContain('server.sh')
  })

  it('waits for remote directories before writing files', async () => {
    const channel = Object.assign(new EventEmitter(), {
      resume: vi.fn(),
      stderr: { resume: vi.fn() },
    })
    const writeFile = vi.fn((_path, _content, callback) => callback())
    const ssh = {
      exec: vi.fn((_command, callback) => callback(undefined, channel)),
    }
    const sftp = {
      stat: vi.fn((_path, callback) => callback(new Error('missing'))),
      writeFile,
    }
    const exporter = new ServerSSHExporter('/data', '/remote', ssh as any, sftp as any)
    exporter.emitFile('nested/server.sh', '#!/bin/sh')

    const completed = exporter.end()
    await vi.waitFor(() => expect(ssh.exec).toHaveBeenCalledOnce())

    expect(channel.resume).toHaveBeenCalledOnce()
    expect(channel.stderr.resume).toHaveBeenCalledOnce()
    expect(writeFile).not.toHaveBeenCalled()
    channel.emit('close', 0)
    await completed
    expect(writeFile).toHaveBeenCalledOnce()
  })

  it('copies files from explicit source paths (server override vs client shared) without ENOENT', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-server-exporter-'))
    dirs.push(root)
    const instanceDir = join(root, 'instance')
    const serverDir = join(instanceDir, 'server')
    const outDir = join(root, 'out')
    await mkdir(join(instanceDir, 'mods'), { recursive: true })
    await mkdir(join(serverDir, 'config'), { recursive: true })
    await mkdir(outDir, { recursive: true })

    await writeFile(join(instanceDir, 'mods', 'shared.jar'), 'shared-mod')
    await writeFile(join(serverDir, 'config', 'server.toml'), 'server-only')

    const exporter = new ServerFSExporter(root, outDir)
    await exporter.exportInstance(
      instanceDir,
      {
        javaPath: 'java',
        mainClass: 'net.minecraft.server.Main',
        classPath: [],
      },
      [
        { path: 'mods/shared.jar', source: join(instanceDir, 'mods', 'shared.jar') },
        { path: 'config/server.toml', source: join(serverDir, 'config', 'server.toml') },
      ],
    )

    await expect(readFile(join(outDir, 'mods', 'shared.jar'), 'utf8')).resolves.toBe('shared-mod')
    await expect(readFile(join(outDir, 'config', 'server.toml'), 'utf8')).resolves.toBe('server-only')
    await expect(readFile(join(outDir, 'server.sh'), 'utf8')).resolves.toContain('#!/bin/sh')
    await expect(readFile(join(outDir, 'server.bat'), 'utf8')).resolves.toContain('@echo off')
  })
})
