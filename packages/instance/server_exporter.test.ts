import { mkdtemp, readFile, rm, writeFile, mkdir } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { ServerFSExporter } from './server_exporter'

describe('ServerFSExporter', () => {
  const dirs: string[] = []

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true })))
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
