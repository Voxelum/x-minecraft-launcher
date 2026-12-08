import { describe, expect, test, vi } from 'vitest'
import { agentCommands, type ControlDeps } from '../agentControl/registry'
import { TaskBook } from '../agentControl/tasks'
import { invokeTool, isMutatingDynamicTool, listTools } from './dynamicTools'

function createFakeDeps(portOverrides: Record<string, unknown> = {}): ControlDeps {
  return {
    port: {
      listInstances: vi.fn(async () => []),
      getInstance: vi.fn(async () => undefined),
      createInstance: vi.fn(async () => ({ id: 'inst-1', name: 'Test', runtime: { minecraft: '1.21.1' } })),
      deleteInstance: vi.fn(async () => undefined),
      instanceRoot: vi.fn(() => undefined),
      ...portOverrides,
    } as unknown as ControlDeps['port'],
    changesRoot: '/tmp/xmcl-dynamic-tools-test-changes',
    tasks: new TaskBook(),
    signal: new AbortController().signal,
  }
}

describe('dynamicTools', () => {
  test('listTools returns all registry tools with mutating flags and optional JSON schema', () => {
    const compact = listTools()
    expect(compact.length).toBe(agentCommands.length)
    expect(compact.every((t) => typeof t.name === 'string' && typeof t.description === 'string' && typeof t.mutating === 'boolean')).toBe(true)
    expect(compact.every((t) => t.inputSchema === undefined)).toBe(true)

    const del = compact.find((t) => t.name === 'instances_delete')
    expect(del?.mutating).toBe(true)
    expect(isMutatingDynamicTool('instances_delete')).toBe(true)

    const list = compact.find((t) => t.name === 'instances_list')
    expect(list?.mutating).toBe(false)
    expect(isMutatingDynamicTool('instances_list')).toBe(false)

    const withSchema = listTools({ includeSchema: true })
    expect(withSchema.length).toBe(agentCommands.length)
    expect(withSchema.every((t) => t.inputSchema && typeof t.inputSchema === 'object')).toBe(true)
  })

  test('invokeTool with unknown tool returns not_found', async () => {
    const deps = createFakeDeps()
    const result = await invokeTool('non_existent_tool', {}, { deps })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('not_found')
    expect(result.error?.message).toContain('non_existent_tool')
  })

  test('invokeTool with invalid args returns validation error and exact JSON schema', async () => {
    const deps = createFakeDeps()
    const confirm = vi.fn()
    // instances_create requires `name` and `minecraft`
    const result = await invokeTool('instances_create', { wrongField: 123 }, { deps, confirm })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('validation')
    expect(result.schema).toBeDefined()
    expect(result.schema).toMatchObject({
      type: 'object',
      properties: expect.objectContaining({
        name: expect.any(Object),
        minecraft: expect.any(Object),
      }),
    })
    // Validation fails before confirmation is requested
    expect(confirm).not.toHaveBeenCalled()
  })

  test('invokeTool on mutating tool invokes confirm; decline blocks execution, accept executes tool', async () => {
    const deleteInstance = vi.fn(async () => undefined)
    const deps = createFakeDeps({ deleteInstance, instanceRoot: vi.fn(() => '/tmp/inst-1') })

    const declineConfirm = vi.fn(async () => 'decline' as const)
    const declined = await invokeTool(
      'instances_delete',
      { instanceId: 'inst-1' },
      { deps, confirm: declineConfirm },
    )
    expect(declineConfirm).toHaveBeenCalledTimes(1)
    expect(declineConfirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Run instances_delete',
      risk: 'high',
      actionId: 'instances_delete',
    }))
    expect(declined).toEqual({
      ok: false,
      error: {
        code: 'denied',
        message: 'User declined action',
        retryable: false,
      },
    })
    expect(deleteInstance).not.toHaveBeenCalled()

    const acceptConfirm = vi.fn(async () => 'accept' as const)
    const accepted = await invokeTool(
      'instances_delete',
      { instanceId: 'inst-1' },
      { deps, confirm: acceptConfirm },
    )
    expect(acceptConfirm).toHaveBeenCalledTimes(1)
    expect(accepted.ok).toBe(true)
    expect(deleteInstance).toHaveBeenCalledTimes(1)
  })

  test('invokeTool on read-only tool executes without calling confirm', async () => {
    const listInstances = vi.fn(async () => [])
    const deps = createFakeDeps({ listInstances })
    const confirm = vi.fn(async () => 'accept' as const)

    const result = await invokeTool('instances_list', {}, { deps, confirm })
    expect(result.ok).toBe(true)
    expect(result.data).toEqual({ instances: [] })
    expect(confirm).not.toHaveBeenCalled()
    expect(listInstances).toHaveBeenCalledTimes(1)
  })
})
