import { describe, expect, it, vi } from 'vitest'
import { commandByName, type ControlDeps } from './registry'
import type { LauncherPort } from './port'
import { TaskBook } from './tasks'

function makeDeps(portOverrides: Partial<LauncherPort> = {}): ControlDeps {
  const port = {
    listInstances: vi.fn().mockResolvedValue([]),
    instanceRoot: vi.fn(),
    createInstance: vi.fn(),
    deleteInstance: vi.fn(),
    listAccounts: vi.fn().mockResolvedValue([]),
    ...portOverrides,
  } as unknown as LauncherPort
  return {
    port,
    changesRoot: '/tmp/xmcl-server-parity-test-changes',
    tasks: new TaskBook(),
    signal: new AbortController().signal,
  }
}

describe('agentControl local & remote server parity commands', () => {
  it('registers and executes server_console_command and all 6 new remote_* commands', async () => {
    const deps = makeDeps({
      sendServerConsoleCommand: vi.fn().mockResolvedValue({ ok: true, pid: 4321, command: 'list' }),
      getRemoteServerStatus: vi.fn().mockResolvedValue({ connected: true, checkedAt: 1, serviceActive: true, pid: 9001 }),
      readRemoteServerLogs: vi.fn().mockResolvedValue({ lines: 50, content: '[INFO] Done!' }),
      sendRemoteServerConsoleCommand: vi.fn().mockResolvedValue({ ok: true, command: 'list' }),
      readRemoteServerFile: vi.fn().mockResolvedValue({ file: 'server.properties', content: 'motd=Hello\n' }),
      writeRemoteServerFile: vi.fn().mockResolvedValue({ ok: true, file: 'server.properties' }),
      deployRemoteServer: vi.fn().mockResolvedValue({
        ok: true,
        previewOnly: true,
        preview: { add: 2, update: 1, delete: 0, skip: 5, uploadBytes: 1024 },
      }),
    })

    const cases: Array<[string, Record<string, unknown>]> = [
      ['server_console_command', { instanceId: 'inst-1', command: 'list', pid: 4321 }],
      ['remote_status', { instanceId: 'inst-1' }],
      ['remote_logs_read', { instanceId: 'inst-1', lines: 50 }],
      ['remote_console_command', { instanceId: 'inst-1', command: 'list' }],
      ['remote_file_read', { instanceId: 'inst-1', file: 'server.properties' }],
      ['remote_file_write', { instanceId: 'inst-1', file: 'server.properties', content: 'motd=Updated\n' }],
      ['remote_deploy', { instanceId: 'inst-1', previewOnly: true, policies: { mods: 'overlay' } }],
    ]

    for (const [name, args] of cases) {
      const cmd = commandByName(name)
      expect(cmd, `command ${name} should be registered`).toBeDefined()
      const res = await cmd!.run(args, deps)
      expect(res.ok, `${name} should succeed`).toBe(true)
    }
  })

  it('rejects multiline console commands and non-allowlisted remote files at validation time', async () => {
    const deps = makeDeps({
      sendServerConsoleCommand: vi.fn(),
      sendRemoteServerConsoleCommand: vi.fn(),
      readRemoteServerFile: vi.fn(),
      writeRemoteServerFile: vi.fn(),
    })

    const localMultiline = await commandByName('server_console_command')!.run({ command: 'say hi\nstop' }, deps)
    expect(localMultiline.ok).toBe(false)
    if (!localMultiline.ok) expect(localMultiline.error.code).toBe('validation')

    const remoteMultiline = await commandByName('remote_console_command')!.run({ command: 'say hi\r\nstop' }, deps)
    expect(remoteMultiline.ok).toBe(false)
    if (!remoteMultiline.ok) expect(remoteMultiline.error.code).toBe('validation')

    const badRead = await commandByName('remote_file_read')!.run({ file: '../../etc/passwd' }, deps)
    expect(badRead.ok).toBe(false)
    if (!badRead.ok) expect(badRead.error.code).toBe('validation')

    const badWrite = await commandByName('remote_file_write')!.run({ file: 'start.sh', content: 'echo pwn' }, deps)
    expect(badWrite.ok).toBe(false)
    if (!badWrite.ok) expect(badWrite.error.code).toBe('validation')
  })

  it('returns unavailable when host port does not implement server parity methods', async () => {
    const deps = makeDeps()
    for (const [name, args] of [
      ['server_console_command', { command: 'list' }],
      ['remote_status', {}],
      ['remote_logs_read', {}],
      ['remote_console_command', { command: 'list' }],
      ['remote_file_read', { file: 'eula.txt' }],
      ['remote_file_write', { file: 'eula.txt', content: 'eula=true\n' }],
      ['remote_deploy', { previewOnly: true }],
    ] as const) {
      const res = await commandByName(name)!.run(args, deps)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.error.code).toBe('unavailable')
    }
  })
})
