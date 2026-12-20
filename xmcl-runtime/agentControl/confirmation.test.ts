import { describe, expect, it, vi } from 'vitest'
import { AgentControlHost } from './session'
import { buildConfirmationPayload, CONFIRMED_COMMANDS } from './confirmation'

function createHost(confirm?: (payload: any) => Promise<'accept' | 'allow_all' | 'decline'>) {
  const deleteVersion = vi.fn(async () => undefined)
  const port = { deleteVersion } as any
  const host = new AgentControlHost(port, '/tmp/xmcl-changes', undefined, confirm)
  return { host, deleteVersion }
}

describe('destructive MCP tools need the launcher user to confirm', () => {
  it('runs the tool when the user accepts', async () => {
    const confirm = vi.fn(async () => 'accept' as const)
    const { host, deleteVersion } = createHost(confirm)

    const result = await host.call('version_delete', { id: '1.20.1' })

    expect(result.ok).toBe(true)
    expect(deleteVersion).toHaveBeenCalledWith({ id: '1.20.1' })
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('refuses and changes nothing when the user declines', async () => {
    const { host, deleteVersion } = createHost(async () => 'decline')

    const result = await host.call('version_delete', { id: '1.20.1' })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('denied')
      expect(result.error.message).toContain('did not allow version_delete')
    }
    expect(deleteVersion).not.toHaveBeenCalled()
  })

  it('refuses when no confirmation channel exists (headless or no launcher window)', async () => {
    const { host, deleteVersion } = createHost(undefined)

    const result = await host.call('version_delete', { id: '1.20.1' })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('denied')
    expect(deleteVersion).not.toHaveBeenCalled()
  })

  it('treats a failed or timed-out confirmation as a refusal', async () => {
    const { host, deleteVersion } = createHost(async () => {
      throw new Error('Agent UI request "confirm" timed out after 60000ms')
    })

    const result = await host.call('version_delete', { id: '1.20.1' })

    expect(result.ok).toBe(false)
    expect(deleteVersion).not.toHaveBeenCalled()
  })

  it('does not treat allow_all as accept for MCP calls', async () => {
    const { host, deleteVersion } = createHost(async () => 'allow_all')

    const result = await host.call('version_delete', { id: '1.20.1' })

    expect(result.ok).toBe(false)
    expect(deleteVersion).not.toHaveBeenCalled()
  })

  it('does not ask the user about invalid arguments', async () => {
    const confirm = vi.fn(async () => 'accept' as const)
    const { host, deleteVersion } = createHost(confirm)

    const result = await host.call('version_delete', {})

    expect(result.ok).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(deleteVersion).not.toHaveBeenCalled()
  })

  it('does not ask the user for ordinary tools', async () => {
    const confirm = vi.fn(async () => 'decline' as const)
    const host = new AgentControlHost({} as any, '/tmp/xmcl-changes', undefined, confirm)

    await host.call('capabilities', {})

    expect(confirm).not.toHaveBeenCalled()
  })

  it('covers the deletion tools', () => {
    for (const name of ['instances_delete', 'vfs_delete', 'vfs_rm', 'version_delete', 'dedicated_server_world_reset', 'dedicated_server_cancel']) {
      expect(CONFIRMED_COMMANDS.has(name), name).toBe(true)
    }
    expect(CONFIRMED_COMMANDS.has('instances_list')).toBe(false)
  })
})

describe('buildConfirmationPayload', () => {
  it('shows scalar arguments and skips objects, nulls and undefined values', () => {
    const payload = buildConfirmationPayload(
      'instances_delete',
      { instanceId: 'abc', deleteFiles: false, extra: { nested: true }, missing: null, gone: undefined },
      'Remove an instance.',
    )
    expect(payload.details).toEqual(['instanceId: abc', 'deleteFiles: false'])
    expect(payload.risk).toBe('high')
    expect(payload.title).toContain('instances_delete')
  })

  it('truncates very long values', () => {
    const long = 'x'.repeat(500)
    const payload = buildConfirmationPayload('vfs_delete', { path: long }, 'Delete a file.')
    expect(payload.details![0].length).toBeLessThan(300)
    expect(payload.details![0]).toContain('…')
  })
})
