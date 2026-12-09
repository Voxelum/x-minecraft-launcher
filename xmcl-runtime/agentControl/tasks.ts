import { randomUUID } from 'node:crypto'
import { asTaskId, type TaskError, type TaskId, type TaskView } from '@xmcl/runtime-api'

interface RecordedTask {
  taskId: TaskId
  state: TaskView['state']
  cancellation: TaskView['cancellation']
  effect: TaskView['effect']
  controller: AbortController
  done: Promise<void>
  result?: unknown
  error?: TaskError
}

function taskError(error: unknown): TaskError {
  const message = describeError(error)
  const record =
    error && typeof error === 'object'
      ? (error as { code?: unknown; name?: unknown; hint?: unknown; retryable?: unknown })
      : {}
  if (record.name === 'CommandMissingInput' && /user selection required/i.test(message)) {
    return {
      code: 'account_required',
      message: 'No account is selected',
      retryable: false,
      hint: 'Log in with the launcher user.login command. Offline accounts use authority x://dev, or the CLI alias offline, plus a username. Pass that account id as launch.user. This interface does not create accounts or return tokens.',
    }
  }
  const code =
    typeof record.code === 'string' && record.code !== 'task_cancelled'
      ? record.code
      : typeof record.name === 'string' && record.name !== 'Error' && record.name !== 'AggregateError'
        ? record.name
        : 'failed'
  return {
    code,
    message: message || 'The task failed without an error message.',
    retryable: record.retryable === true,
    hint: typeof record.hint === 'string' ? record.hint : undefined,
  }
}

function describeError(error: unknown, seen = new Set<unknown>()): string {
  if (error === null || error === undefined || seen.has(error)) return ''
  if (typeof error !== 'object') return String(error)
  seen.add(error)
  const record = error as { message?: unknown; errors?: unknown; cause?: unknown }
  const nested = Array.isArray(record.errors)
    ? record.errors.map((item) => describeError(item, seen)).filter((item) => item.length > 0)
    : []
  const cause = record.cause ? describeError(record.cause, seen) : ''
  const own = typeof record.message === 'string' ? record.message.trim() : ''
  return [own, ...nested, cause].filter((item) => item.length > 0).join('; ')
}

function cancelledError(error: unknown) {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: string }).code === 'task_cancelled'
  )
}

function reportedEffect(error: unknown): TaskView['effect'] {
  if (!error || typeof error !== 'object' || !('effect' in error)) return 'unknown'
  const effect = (error as { effect?: string }).effect
  if (effect === 'none' || effect === 'partial' || effect === 'unknown') return effect
  return 'unknown'
}

/**
 * Cancel requests the AbortSignal. The task stays `running` with
 * `cancellation: requested` until the work settles. A result means the effect
 * happened (`unsupported`). Only a `task_cancelled` rejection is `honored`.
 */
export class TaskBook {
  private readonly tasks = new Map<string, RecordedTask>()

  start(work: (signal: AbortSignal) => Promise<unknown>): TaskId {
    const taskId = asTaskId(randomUUID())
    const controller = new AbortController()
    let resolveDone!: () => void
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve
    })
    const record: RecordedTask = {
      taskId,
      state: 'running',
      cancellation: 'none',
      effect: 'unknown',
      controller,
      done,
    }
    this.tasks.set(taskId, record)
    work(controller.signal).then(
      (result) => {
        record.result = result
        record.effect = 'applied'
        record.state = 'succeeded'
        if (record.cancellation === 'requested') record.cancellation = 'unsupported'
        resolveDone()
      },
      (error) => {
        if (cancelledError(error)) {
          record.state = 'cancelled'
          record.cancellation = 'honored'
          record.effect = reportedEffect(error)
          record.error = taskError(error)
          resolveDone()
          return
        }
        record.state = 'failed'
        record.effect = typeof error === 'object' && error && 'effect' in error ? reportedEffect(error) : 'unknown'
        if (record.cancellation === 'requested') record.cancellation = 'unsupported'
        record.error = taskError(error)
        resolveDone()
      },
    )
    return taskId
  }

  async wait(taskId: string, timeoutMs: number, signal?: AbortSignal): Promise<TaskView | undefined> {
    const record = this.tasks.get(taskId)
    if (!record) return undefined
    if (record.state !== 'running' || timeoutMs <= 0 || signal?.aborted) {
      return this.poll(taskId)
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: (() => void) | undefined
    try {
      await new Promise<void>((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          resolve()
        }
        record.done.then(finish, finish)
        timer = setTimeout(finish, timeoutMs)
        if (signal) {
          onAbort = finish
          signal.addEventListener('abort', onAbort, { once: true })
        }
      })
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
    }

    return this.poll(taskId)
  }

  poll(taskId: string): TaskView | undefined {
    const record = this.tasks.get(taskId)
    if (!record) return undefined
    return {
      taskId: record.taskId,
      state: record.state,
      cancellation: record.cancellation,
      effect: record.effect,
      result: record.result,
      error: record.error,
    }
  }

  cancel(taskId: string): TaskView | undefined {
    const record = this.tasks.get(taskId)
    if (!record) return undefined
    if (record.state === 'running' && record.cancellation === 'none') {
      record.cancellation = 'requested'
      record.controller.abort()
    }
    return this.poll(taskId)
  }
}
