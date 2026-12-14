import { RuntimeVersionsSchema } from '@xmcl/instance'
import { createApp, ref } from 'vue'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { clientCurseforgeV1, clientModrinthV2 } from '@/util/clients'
import type { File } from '@xmcl/curseforge'
import type { ProjectVersion } from '@xmcl/modrinth'
import { useModUpgrade, type UpgradePlan } from './modUpgrade'
import { kSWRVConfig, useSWRVConfig } from './swrvConfig'

const { show } = vi.hoisted(() => ({ show: vi.fn() }))
vi.mock('@/util/basename', async () => ({ basename: (await import('node:path')).basename }))
vi.mock('./dialog', () => ({ useDialog: () => ({ show }) }))
vi.mock('./exception', () => ({ useErrorHandler: vi.fn() }))

let finishInstall: () => void
vi.mock('./instanceInstallOperation', () => ({
  useInstanceInstallOperation: (_path: unknown, onSucceed: () => void) => {
    finishInstall = onSucceed
    return { task: ref(undefined), id: ref('update-id'), begin: vi.fn(), reset: vi.fn() }
  },
}))

function plan(project: string): Extract<UpgradePlan, { version: ProjectVersion }> {
  return {
    updating: false,
    filePath: `${project}-old.jar`,
    mod: { fileName: `${project}-old.jar`, hash: 'old', size: 12 } as UpgradePlan['mod'],
    version: {
      id: `${project}-version`,
      project_id: project,
      author_id: 'test-author',
      featured: false,
      name: `${project} 2.0`,
      version_number: '2.0',
      date_published: '2026-01-01T00:00:00Z',
      downloads: 0,
      version_type: 'release',
      dependencies: [],
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      files: [{
        filename: `${project}-new.jar`,
        primary: true,
        hashes: { sha1: 'new' },
        size: 12,
        url: `https://example.test/${project}-new.jar`,
      }],
    },
  }
}

describe('mod upgrade actions', () => {
  test('updates only the requested project and preserves the other pending update', () => {
    show.mockClear()
    const app = createApp({})
    app.provide(kSWRVConfig, useSWRVConfig())
    const { plans, upgradeOne } = app.runWithContext(() => useModUpgrade(
      ref('/test-instance'), ref(RuntimeVersionsSchema.parse({ minecraft: '1.21.1' })), ref([]), async () => {},
    ))
    const sodium = plan('sodium')
    const lithium = plan('lithium')
    plans.value = { sodium, lithium }

    upgradeOne('missing')
    expect(show).not.toHaveBeenCalled()

    upgradeOne('sodium')
    expect(show).toHaveBeenCalledExactlyOnceWith({
      type: 'updates',
      id: 'update-id',
      oldFiles: [expect.objectContaining({ path: 'mods/sodium-old.jar' })],
      files: [expect.objectContaining({ path: 'mods/sodium-new.jar' })],
    })

    finishInstall()
    expect(plans.value).toEqual({ lithium })
  })
})

vi.mock('@/util/swrvGet', async (original) => ({
  ...await original<typeof import('@/util/swrvGet')>(),
  swrvGet: (_key: string, fetcher: () => Promise<unknown>) => fetcher(),
}))

function checker(mods: unknown[]) {
  const app = createApp({})
  app.provide(kSWRVConfig, useSWRVConfig())
  return app.runWithContext(() => useModUpgrade(
    ref('/test-instance'), ref(RuntimeVersionsSchema.parse({ minecraft: '1.21.1', fabricLoader: '0.16.10' })), ref(mods), async () => {},
  ))
}

function version(id: string, day: number, versionType: ProjectVersion['version_type'] = 'release') {
  return {
    ...plan('sodium').version,
    id,
    version_type: versionType,
    date_published: `2026-01-0${day}T00:00:00Z`,
  }
}

function file(id: number, day: number, releaseType = 1) {
  return { id, modId: 42, fileDate: `2026-01-0${day}T00:00:00Z`, releaseType, gameVersions: ['1.21.1', 'Fabric'] } as File
}

const installed = { path: '/mods/sodium.jar', hash: 'sha1', modrinth: { projectId: 'sodium', versionId: 'current' } }
const cfMod = { ...installed, curseforge: { projectId: 42, fileId: 200 } }

describe('mod update checks', () => {
  afterEach(() => vi.restoreAllMocks())

  test('release-only does not replace an installed beta with an older stable release', async () => {
    const current = version('current', 3, 'beta')
    vi.spyOn(clientModrinthV2, 'getProjectVersionsByHash').mockResolvedValue({ sha1: current })
    vi.spyOn(clientModrinthV2, 'getLatestVersionsFromHashes').mockResolvedValue({ sha1: version('preview', 5, 'beta') })
    vi.spyOn(clientModrinthV2, 'getProjectVersions').mockResolvedValue([current, version('old', 1)])
    const check = checker([installed])
    await check.refresh({ policy: 'modrinthOnly', skipVersion: false })
    expect(check.error.value).toBeUndefined()
    expect(check.plans.value).toEqual({})
  })

  test.each([
    { day: 1, game: '1.21.1', skipVersion: false, expected: false },
    { day: 3, game: '1.21.1', skipVersion: false, expected: false },
    { day: 4, game: '1.21.1', skipVersion: true, expected: true },
    { day: 1, game: '1.21.2', skipVersion: false, expected: true },
    { day: 4, game: '1.21.2', skipVersion: true, expected: false },
  ])('Modrinth hash result: day $day vs 3, installed for $game, skipVersion=$skipVersion', async ({ day, game, skipVersion, expected }) => {
    const current = { ...version('current', 3), game_versions: [game] }
    vi.spyOn(clientModrinthV2, 'getProjectVersionsByHash').mockResolvedValue({ sha1: current })
    vi.spyOn(clientModrinthV2, 'getLatestVersionsFromHashes').mockResolvedValue({ sha1: version('candidate', day) })
    const check = checker([installed])
    await check.refresh({ policy: 'modrinthOnly', skipVersion })
    expect(check.error.value).toBeUndefined()
    expect(!!check.plans.value.sodium).toBe(expected)
  })

  test('recovers a missing Modrinth hash result from the filtered list without querying locked or disabled mods', async () => {
    vi.spyOn(clientModrinthV2, 'getProjectVersionsByHash').mockResolvedValue({})
    const updates = vi.spyOn(clientModrinthV2, 'getLatestVersionsFromHashes').mockResolvedValue({})
    const list = vi.spyOn(clientModrinthV2, 'getProjectVersions').mockResolvedValue([
      version('current', 2), version('preview', 5, 'alpha'), version('new', 4),
      { ...version('wrong-loader', 6), loaders: ['forge'] },
      { ...version('wrong-game', 7), game_versions: ['1.21.2'] },
    ])
    const check = checker([
      installed,
      { path: '/mods/locked.jar', hash: 'locked', modrinth: { projectId: 'locked' } },
      { path: '/mods/off.jar.disabled', hash: 'disabled', modrinth: { projectId: 'off' } },
    ])
    check.lockedKeys.value.add('modrinth:locked')
    await check.refresh({ policy: 'modrinthOnly', skipVersion: false })
    expect(check.error.value).toBeUndefined()
    expect(updates).toHaveBeenCalledWith(['sha1'], expect.anything())
    expect(list).toHaveBeenCalledExactlyOnceWith('sodium', { loaders: ['fabric'], gameVersions: ['1.21.1'] })
    expect(check.plans.value).toMatchObject({ sodium: { version: { id: 'new' } } })
  })

  test('CurseForge compares the installed file before channel filtering, not just the first different ID', async () => {
    const current = file(200, 3, 2)
    vi.spyOn(clientCurseforgeV1, 'getFiles').mockResolvedValue([current])
    const list = vi.spyOn(clientCurseforgeV1, 'getModFiles').mockResolvedValue({
      data: [file(300, 1), current], pagination: { index: 0, resultCount: 2, totalCount: 2, pageSize: 50 },
    })
    const check = checker([cfMod])
    await check.refresh({ policy: 'curseforgeOnly', skipVersion: false })
    expect(check.error.value).toBeUndefined()
    expect(check.plans.value).toEqual({})
    list.mockResolvedValue({
      data: [current, file(100, 4)], pagination: { index: 0, resultCount: 2, totalCount: 2, pageSize: 50 },
    })
    await check.refresh({ policy: 'curseforgeOnly', skipVersion: false, releaseOnly: false })
    expect(check.plans.value).toMatchObject({ sodium: { file: { id: 100 } } })
  })

  test('uses the installed CurseForge file ID for skipVersion and permits older builds for a different Minecraft target', async () => {
    vi.spyOn(clientCurseforgeV1, 'getFiles').mockResolvedValue([{ ...file(200, 4), gameVersions: ['1.21.2'] }])
    const list = vi.spyOn(clientCurseforgeV1, 'getModFiles').mockResolvedValue({
      data: [file(100, 1)], pagination: { index: 0, resultCount: 1, totalCount: 1, pageSize: 50 },
    })
    const check = checker([cfMod])
    await check.refresh({ policy: 'curseforgeOnly', skipVersion: true })
    expect(check.error.value).toBeUndefined()
    expect(list).not.toHaveBeenCalled()
    expect(check.plans.value).toEqual({})
    await check.refresh({ policy: 'curseforgeOnly', skipVersion: false })
    expect(check.plans.value).toMatchObject({ sodium: { file: { id: 100 } } })
  })
})
