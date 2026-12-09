import { asInstanceId, type AgentConversationKey } from '@xmcl/runtime-api'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LauncherPort } from '../agentControl/port'
import type { ControlDeps } from '../agentControl/registry'
import { TaskBook } from '../agentControl/tasks'
import { AgentArtifactStore } from './artifacts'
import { createMainAgentTools, LAUNCHER_EXCLUDED_MAIN_TOOLS } from './coreTools'
import { AgentDocumentStore } from './documents'
import { AgentRendererBridge } from './rendererBridge'

describe('coreTools', () => {
  let rootDir: string
  let instanceDir: string
  let changesDir: string
  let artifactsDir: string
  let docsDir: string
  let key: AgentConversationKey

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'xmcl-core-tools-'))
    instanceDir = join(rootDir, 'instance')
    changesDir = join(rootDir, 'changes')
    artifactsDir = join(rootDir, 'artifacts')
    docsDir = join(rootDir, 'docs')
    await mkdir(join(instanceDir, 'config'), { recursive: true })
    await mkdir(join(instanceDir, 'logs'), { recursive: true })
    await mkdir(changesDir, { recursive: true })
    await mkdir(docsDir, { recursive: true })
    await writeFile(join(instanceDir, 'config', 'example.toml'), 'enabled = true\nmode = "fast"\n', 'utf8')
    await writeFile(join(instanceDir, 'logs', 'latest.log'), '[INFO] Boot\n[ERROR] Mod conflict detected\n', 'utf8')
    await writeFile(
      join(docsDir, 'marketplace-api.md'),
      '---\nid: marketplace-api\ndescription: Query Modrinth and CurseForge APIs directly with fetch\ntags:\n  - modrinth\n  - fetch\n---\nUse fetch for Modrinth API.',
      'utf8',
    )
    key = { agentId: 'launcher', scope: instanceDir }
  })

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
  })

  function createHarness() {
    const port: LauncherPort = {
      listInstances: vi.fn(async () => [{
        id: asInstanceId(instanceDir),
        name: 'Test Instance',
        minecraft: '1.21.1',
        fabricLoader: '0.16.0',
        forge: '',
        quiltLoader: '',
        neoForged: '',
        version: '',
      }]),
      instanceRoot: vi.fn(() => instanceDir),
      createInstance: vi.fn(),
      editInstance: vi.fn(async (input) => ({
        id: input.instanceId,
        name: input.name ?? 'Test Instance',
        minecraft: '1.21.1',
        fabricLoader: '0.16.0',
        forge: '',
        quiltLoader: '',
        neoForged: '',
        version: '',
      })),
      duplicateInstance: vi.fn(),
      deleteInstance: vi.fn(),
      listAccounts: vi.fn(async () => [{
        id: 'acc-1',
        username: 'Steve',
        authority: 'microsoft',
        profileId: 'prof-1',
        profileName: 'Steve',
        launchWillUse: true,
      }]),
      listProcesses: vi.fn(async () => []),
      listJava: vi.fn(async () => [{ path: '/usr/bin/java', version: '21.0.1', majorVersion: 21, valid: true }]),
      listResourcePacks: vi.fn(async () => []),
      listShaderPacks: vi.fn(async () => []),
      listSaves: vi.fn(async () => []),
      installStatus: vi.fn(async () => ({ pending: [], removed: [] } as any)),
      searchModrinth: vi.fn(),
      listModrinthVersions: vi.fn(),
      searchCurseforge: vi.fn(),
      listCurseforgeFiles: vi.fn(),
      launch: vi.fn(),
      stopProcess: vi.fn(),
      diagnoseMods: vi.fn(),
      getSystemInfo: vi.fn(async () => ({
        operatingSystem: { platform: 'darwin', release: '24.0', arch: 'arm64' },
        cpu: { model: 'Apple M3', logicalCores: 8, speedMHz: 3500 },
        memory: { totalBytes: 16e9, freeBytes: 8e9 },
      })),
      listLocalVersions: vi.fn(async () => [{ id: '1.21.1-fabric', minecraft: '1.21.1' } as any]),
      listLaunches: vi.fn(async () => [{
        launchId: 'launch-1',
        side: 'client',
        version: '1.21.1-fabric',
        state: 'exited',
        exitCode: 1,
        startedAt: 1700000000000,
        endedAt: 1700000005000,
        evidenceFiles: ['game.log', 'launcher-output.log'],
      }]),
      readLaunchEvidence: vi.fn(async ({ launchId, evidence }) => ({
        launchId: launchId === 'latest' ? 'launch-1' : launchId,
        evidence,
        lines: ['[INFO] Game started'],
        truncated: false,
        returned: 1,
      })),
    } as unknown as LauncherPort

    const controlDeps: ControlDeps = {
      port,
      tasks: new TaskBook(),
      changesRoot: changesDir,
      signal: new AbortController().signal,
    }

    const documents = new AgentDocumentStore(docsDir)
    const artifacts = new AgentArtifactStore(artifactsDir)
    const rendererBridge = new AgentRendererBridge(() => {})
    vi.spyOn(rendererBridge, 'navigate').mockResolvedValue({ ok: true })
    vi.spyOn(rendererBridge, 'selectAccount').mockResolvedValue({ ok: true })

    const confirm = vi.fn(async () => 'accept' as const)
    const tools = createMainAgentTools({
      key,
      controlDeps,
      documents,
      artifacts,
      rendererBridge,
      confirm,
    })

    const byName = new Map(tools.map(t => [t.name, t]))
    return { tools, byName, port, artifacts, rendererBridge, confirm }
  }

  test('does not exclude vfs_rollback from launcher dynamic tools', () => {
    expect(LAUNCHER_EXCLUDED_MAIN_TOOLS.has('vfs_rollback')).toBe(false)
    expect(LAUNCHER_EXCLUDED_MAIN_TOOLS.has('vfs_read')).toBe(true)
  })

  test('read supports v:* virtual resources, artifacts, and instance files', async () => {
    const { byName, artifacts } = createHarness()
    const read = byName.get('read')!

    const skills = JSON.parse((await read.execute('1', { path: 'v:skills/' })).content[0]!.text)
    expect(skills.skills).toEqual([
      expect.objectContaining({ id: 'marketplace-api' }),
    ])

    const toolsList = JSON.parse((await read.execute('2', { path: 'v:tools/' })).content[0]!.text)
    expect(toolsList.tools.some((t: any) => t.name === 'vfs_rollback')).toBe(true)
    expect(toolsList.tools.some((t: any) => t.name === 'ui_navigate')).toBe(true)

    const sys = JSON.parse((await read.execute('3', { path: 'v:system' })).content[0]!.text)
    expect(sys.cpu.model).toBe('Apple M3')

    const instances = JSON.parse((await read.execute('4', { path: 'v:instances' })).content[0]!.text)
    expect(instances.selected).toBe(instanceDir)
    expect(instances.instances).toHaveLength(1)

    const accounts = JSON.parse((await read.execute('5', { path: 'v:accounts' })).content[0]!.text)
    expect(accounts.accounts[0].username).toBe('Steve')

    const java = JSON.parse((await read.execute('6', { path: 'v:java' })).content[0]!.text)
    expect(java.java[0].majorVersion).toBe(21)

    const versions = JSON.parse((await read.execute('7', { path: 'v:versions' })).content[0]!.text)
    expect(versions.versions[0].id).toBe('1.21.1-fabric')

    const manifest = JSON.parse((await read.execute('8', { path: 'v:manifest' })).content[0]!.text)
    expect(manifest).toEqual({ pending: [], removed: [] })

    const saved = await artifacts.write(key, 'hello artifact line 1\nline 2', 'test_tool')
    const artRead = JSON.parse((await read.execute('9', { path: saved.path })).content[0]!.text)
    expect(artRead.content).toContain('hello artifact line 1')

    const cfg = JSON.parse((await read.execute('10', { path: 'config/example.toml' })).content[0]!.text)
    expect(cfg.content).toContain('enabled = true')
    expect(cfg.revision).toMatch(/^sha256:/)
  })

  test('write produces a changeId and vfs_rollback restores the original file', async () => {
    const { byName } = createHarness()
    const read = byName.get('read')!
    const write = byName.get('write')!
    const invoke = byName.get('invoke_tool')!

    const initial = JSON.parse((await read.execute('1', { path: 'config/example.toml' })).content[0]!.text)
    const written = JSON.parse((await write.execute('2', {
      path: 'config/example.toml',
      baseRevision: initial.revision,
      replacements: [{ oldText: 'mode = "fast"', newText: 'mode = "fancy"' }],
    })).content[0]!.text)

    expect(written.ok).toBe(true)
    expect(written.changeId).toBeTruthy()
    expect(await readFile(join(instanceDir, 'config', 'example.toml'), 'utf8')).toContain('mode = "fancy"')

    const rolled = JSON.parse((await invoke.execute('3', {
      name: 'vfs_rollback',
      args: { changeId: written.changeId },
    })).content[0]!.text)
    expect(rolled.ok).toBe(true)
    expect(await readFile(join(instanceDir, 'config', 'example.toml'), 'utf8')).toContain('mode = "fast"')
  })

  test('search supports v:skills, v:tools multi-word scoring, artifacts, and logs', async () => {
    const { byName, artifacts } = createHarness()
    const search = byName.get('search')!

    const skillSearch = JSON.parse((await search.execute('1', { path: 'v:skills', query: 'modrinth fetch' })).content[0]!.text)
    expect(skillSearch.skills[0].id).toBe('marketplace-api')

    const toolSearch = JSON.parse((await search.execute('2', { path: 'v:tools', query: 'mod update' })).content[0]!.text)
    expect(toolSearch.tools.some((t: any) => t.name === 'mod_update_check')).toBe(true)

    const saved = await artifacts.write(key, 'alpha\nModConflictError: foo\nomega', 'test')
    const artSearch = JSON.parse((await search.execute('3', { path: saved.path, query: 'modconflict' })).content[0]!.text)
    expect(artSearch.matches).toHaveLength(1)

    const logSearch = JSON.parse((await search.execute('4', { path: 'logs', query: 'Mod conflict' })).content[0]!.text)
    expect(logSearch.matches).toHaveLength(1)
  })

  test('invoke_tool auto-injects instanceId, bridges ui_navigate/user_select, and returns schema on validation error', async () => {
    const { byName, rendererBridge } = createHarness()
    const invoke = byName.get('invoke_tool')!

    const nav = JSON.parse((await invoke.execute('1', { name: 'ui_navigate', args: { path: '/mods' } })).content[0]!.text)
    expect(nav.ok).toBe(true)
    expect(rendererBridge.navigate).toHaveBeenCalledWith('/mods')

    const sel = JSON.parse((await invoke.execute('2', { name: 'user_select', args: { name: 'Steve' } })).content[0]!.text)
    expect(sel.ok).toBe(true)
    expect(rendererBridge.selectAccount).toHaveBeenCalledWith('acc-1')

    const invalid = JSON.parse((await invoke.execute('3', { name: 'ui_navigate', args: {} })).content[0]!.text)
    expect(invalid.ok).toBe(false)
    expect(invalid.schema).toBeDefined()
  })

  test('read lists instance subdirectories including mods, config, ./mods, and mods/', async () => {
    await mkdir(join(instanceDir, 'mods'), { recursive: true })
    await writeFile(join(instanceDir, 'mods', 'iris-1.7.0.jar'), 'jar-bytes')
    const { byName } = createHarness()
    const read = byName.get('read')!

    const modsList = JSON.parse((await read.execute('1', { path: 'mods' })).content[0]!.text)
    expect(modsList.path).toBe('mods')
    expect(modsList.entries.some((e: any) => e.name === 'iris-1.7.0.jar')).toBe(true)

    const dottedList = JSON.parse((await read.execute('2', { path: './mods/' })).content[0]!.text)
    expect(dottedList.path).toBe('mods')
    expect(dottedList.entries.some((e: any) => e.name === 'iris-1.7.0.jar')).toBe(true)

    const configList = JSON.parse((await read.execute('3', { path: 'config' })).content[0]!.text)
    expect(configList.path).toBe('config')
    expect(configList.entries.some((e: any) => e.name === 'example.toml')).toBe(true)
  })

  test('read resolves launches/latest, launches/<id>/summary.json, and launch evidence files', async () => {
    const { byName } = createHarness()
    const read = byName.get('read')!

    const latest = JSON.parse((await read.execute('1', { path: 'launches/latest' })).content[0]!.text)
    expect(latest.path).toBe('launches/launch-1')
    expect(latest.launch.evidenceFiles).toEqual(['game.log', 'launcher-output.log'])

    const summary = JSON.parse((await read.execute('2', { path: 'launches/launch-1/summary.json' })).content[0]!.text)
    expect(summary.path).toBe('launches/launch-1/summary.json')
    expect(summary.launch.launchId).toBe('launch-1')

    const gameLog = JSON.parse((await read.execute('3', { path: 'launches/latest/game.log' })).content[0]!.text)
    expect(gameLog.evidence).toBe('game.log')
    expect(gameLog.lines).toEqual(['[INFO] Game started'])

    const bad = JSON.parse((await read.execute('4', { path: 'launches/latest/unknown.txt' })).content[0]!.text)
    expect(bad.ok).toBe(false)
    expect(bad.error).toMatch(/Unknown launch evidence/)
  })
})
