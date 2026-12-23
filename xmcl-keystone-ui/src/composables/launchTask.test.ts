import { expect, it, vi } from 'vitest'
import { useLaunchTask } from './launchTask'

vi.mock('./task', () => ({ useTask: (filter: unknown) => filter }))

it('stops tracking a JRE when the active instance has matching Java', () => {
  const current = {
    instance: '/game', javaVersion: { majorVersion: 17 },
    preference: { match: (java: { majorVersion: number }) => java.majorVersion === 17 },
    java: { valid: false, majorVersion: 17 },
  }
  const matches = useLaunchTask({ value: '/game' } as never, {} as never, {} as never,
    { value: current } as never) as unknown as (task: { type: string; version: number; instancePath?: string }) => boolean
  const task = { type: 'installJre', version: 17, instancePath: '/game' }
  expect(matches(task)).toBe(true)
  expect(matches({ ...task, version: 21 })).toBe(false)
  current.java.valid = true
  expect(matches(task)).toBe(false)
  current.java.majorVersion = 8
  expect(matches(task)).toBe(true)
  current.instance = '/other'
  expect(matches(task)).toBe(false)
})

it('does not offer A’s Java download for cancellation after switching to B with the same requirement', () => {
  const path = { value: '/A' }
  const current = { instance: '/A', javaVersion: { majorVersion: 17 }, java: undefined }
  const matches = useLaunchTask(path as never, {} as never, {} as never,
    { value: current } as never) as unknown as (task: object) => boolean
  const global = { type: 'installJre', version: 17 }
  const downloadA = { ...global, instancePath: '/A' }
  expect(matches(global)).toBe(false)
  expect(matches(downloadA)).toBe(true)
  path.value = '/B'
  current.instance = '/B'
  expect(matches(downloadA)).toBe(false)
  expect(matches(global)).toBe(false)
  expect(matches({ ...global, instancePath: '/B' })).toBe(true)
})
