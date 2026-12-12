import { describe, expect, it, vi } from 'vitest'
import type { InstallEvent, InstallFilesTask } from '@xmcl/installer'
import {
  classifyInstallManifestStage,
  createInstallStageTelemetryTracker,
} from './installStageTelemetry'

describe('installStageTelemetry', () => {
  it('classifies primitive install tasks into low-cardinality stages with repair precedence', () => {
    expect(classifyInstallManifestStage({ id: 'minecraft-version-json', type: 'files', files: [] })).toBe('version-json')
    expect(classifyInstallManifestStage({ id: 'minecraft-client-jar', type: 'files', files: [] })).toBe('client-jar')
    expect(classifyInstallManifestStage({ id: 'minecraft-libraries', type: 'files', files: [] })).toBe('libraries')
    expect(classifyInstallManifestStage({ id: 'minecraft-assets', type: 'files', files: [] })).toBe('assets')
    expect(classifyInstallManifestStage({ id: 'java-runtime-gamma', type: 'files', files: [] })).toBe('java')
    expect(classifyInstallManifestStage({ id: 'forge-installer-profile', type: 'files', files: [] })).toBe('loader')
    expect(classifyInstallManifestStage({ id: 'repair-libraries', type: 'files', files: [] })).toBe('repair')
    expect(classifyInstallManifestStage({ id: 'repair-assets', type: 'files', files: [] })).toBe('repair')
    expect(classifyInstallManifestStage({ id: 'version-install-lock', type: 'materialize', operations: [], outputs: [] })).toBe('lock')
    expect(
      classifyInstallManifestStage({
        id: 'forge:1.20.1:processors',
        type: 'java',
        strategies: [],
        outputs: [],
        metadata: { telemetryKind: 'postprocess' },
      }),
    ).toBe('postprocess')
  })

  it('captures operationId at task-start, tracks retries, and respects disabled/reset state', () => {
    const emit = vi.fn()
    let activeOp: string | undefined = 'op-start-123'
    let enabled = true
    const track = createInstallStageTelemetryTracker(emit, () => activeOp, () => enabled)

    const assetsTask: InstallFilesTask = {
      id: 'minecraft-assets',
      type: 'files',
      files: [
        { urls: ['https://example.com/a'], path: '/tmp/a' },
        { urls: ['https://example.com/b'], path: '/tmp/b' },
      ],
    }
    track({ type: 'task-start', task: assetsTask, at: 0 })
    // Context changed by the time task-end runs; start operationId must be preserved
    activeOp = undefined
    track({ type: 'file-retry', task: assetsTask, attempt: 0, delay: 500, pending: 1 })
    track({ type: 'file-retry', task: assetsTask, attempt: 1, delay: 1000, pending: 1 })
    track({ type: 'task-end', task: assetsTask, at: 150, duration: 150 })

    // Lock and postprocess should be ignored
    track({
      type: 'task-end',
      task: { id: 'version-install-lock', type: 'materialize', operations: [], outputs: [] },
      at: 200,
      duration: 5,
    })
    track({
      type: 'task-end',
      task: {
        id: 'forge:processors',
        type: 'java',
        strategies: [],
        outputs: [],
        metadata: { telemetryKind: 'postprocess' },
      },
      at: 300,
      duration: 100,
    })

    expect(emit).toHaveBeenCalledOnce()
    expect(emit).toHaveBeenCalledWith({
      operationId: 'op-start-123',
      properties: {
        stage: 'assets',
        taskType: 'files',
        success: 'true',
        failureCategory: 'none',
      },
      measurements: {
        durationMs: 150,
        retries: 2,
        fileCount: 2,
      },
    })

    // Disabled state suppresses recording
    emit.mockClear()
    enabled = false
    track({ type: 'task-end', task: assetsTask, at: 400, duration: 10 })
    expect(emit).not.toHaveBeenCalled()
  })

  it('records failureCategory on failed stages', () => {
    const emit = vi.fn()
    const track = createInstallStageTelemetryTracker(emit)
    const task: InstallEvent['task'] = { id: 'minecraft-client-jar', type: 'files', files: [] }
    track({
      type: 'task-end',
      task,
      at: 50,
      duration: 50,
      error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }),
    })

    expect(emit).toHaveBeenCalledWith(expect.objectContaining({
      properties: expect.objectContaining({
        stage: 'client-jar',
        success: 'false',
        failureCategory: 'download',
      }),
    }))
  })
})
