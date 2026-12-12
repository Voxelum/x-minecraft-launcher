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
import { AgentSkillStore } from './skills'
import { AgentRendererBridge } from './rendererBridge'

function firstText(result: { content: Array<{ type: string; text?: string }> }): string {
  const part = result.content.find(p => p.type === 'text')
  return part?.text ?? ''
}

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

    const skills = new AgentSkillStore(docsDir)
    const artifacts = new AgentArtifactStore(artifactsDir)
    const rendererBridge = new AgentRendererBridge(() => {})
    vi.spyOn(rendererBridge, 'navigate').mockResolvedValue({ ok: true })
    vi.spyOn(rendererBridge, 'selectAccount').mockResolvedValue({ ok: true })

    const confirm = vi.fn(async () => 'accept' as const)
    const tools = createMainAgentTools({
      key,
      controlDeps,
      skills,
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

    const skills = JSON.parse(firstText(await read.execute('1', { path: 'v:skills/' })))
    expect(skills.skills).toEqual([
      expect.objectContaining({ id: 'marketplace-api' }),
    ])

    const toolsList = JSON.parse(firstText(await read.execute('2', { path: 'v:tools/' })))
    expect(toolsList.tools.some((t: any) => t.name === 'vfs_rollback')).toBe(true)
    expect(toolsList.tools.some((t: any) => t.name === 'ui_navigate')).toBe(true)

    const sys = JSON.parse(firstText(await read.execute('3', { path: 'v:system' })))
    expect(sys.cpu.model).toBe('Apple M3')

    const instances = JSON.parse(firstText(await read.execute('4', { path: 'v:instances' })))
    expect(instances.selected).toBe(instanceDir)
    expect(instances.instances).toHaveLength(1)

    const accounts = JSON.parse(firstText(await read.execute('5', { path: 'v:accounts' })))
    expect(accounts.accounts[0].username).toBe('Steve')

    const java = JSON.parse(firstText(await read.execute('6', { path: 'v:java' })))
    expect(java.java[0].majorVersion).toBe(21)

    const versions = JSON.parse(firstText(await read.execute('7', { path: 'v:versions' })))
    expect(versions.versions[0].id).toBe('1.21.1-fabric')

    const manifest = JSON.parse(firstText(await read.execute('8', { path: 'v:manifest' })))
    expect(manifest).toEqual({ pending: [], removed: [] })

    const saved = await artifacts.write(key, 'hello artifact line 1\nline 2', 'test_tool')
    const artRead = JSON.parse(firstText(await read.execute('9', { path: saved.path })))
    expect(artRead.content).toContain('hello artifact line 1')

    const cfg = JSON.parse(firstText(await read.execute('10', { path: 'config/example.toml' })))
    expect(cfg.content).toContain('enabled = true')
    expect(cfg.revision).toMatch(/^sha256:/)
  })

  test('write produces a changeId and vfs_rollback restores the original file', async () => {
    const { byName } = createHarness()
    const read = byName.get('read')!
    const write = byName.get('write')!
    const invoke = byName.get('invoke_tool')!

    const initial = JSON.parse(firstText(await read.execute('1', { path: 'config/example.toml' })))
    const written = JSON.parse(firstText(await write.execute('2', {
      path: 'config/example.toml',
      baseRevision: initial.revision,
      replacements: [{ oldText: 'mode = "fast"', newText: 'mode = "fancy"' }],
    })))

    expect(written.ok).toBe(true)
    expect(written.changeId).toBeTruthy()
    expect(await readFile(join(instanceDir, 'config', 'example.toml'), 'utf8')).toContain('mode = "fancy"')

    const rolled = JSON.parse(firstText(await invoke.execute('3', {
      name: 'vfs_rollback',
      args: { changeId: written.changeId },
    })))
    expect(rolled.ok).toBe(true)
    expect(await readFile(join(instanceDir, 'config', 'example.toml'), 'utf8')).toContain('mode = "fast"')
  })

  test('search supports v:skills, v:tools multi-word scoring, artifacts, and logs', async () => {
    const { byName, artifacts } = createHarness()
    const search = byName.get('search')!

    const skillSearch = JSON.parse(firstText(await search.execute('1', { path: 'v:skills', query: 'modrinth fetch' })))
    expect(skillSearch.skills[0].id).toBe('marketplace-api')

    const toolSearch = JSON.parse(firstText(await search.execute('2', { path: 'v:tools', query: 'mod update' })))
    expect(toolSearch.tools.some((t: any) => t.name === 'mod_update_check')).toBe(true)

    const saved = await artifacts.write(key, 'alpha\nModConflictError: foo\nomega', 'test')
    const artSearch = JSON.parse(firstText(await search.execute('3', { path: saved.path, query: 'modconflict' })))
    expect(artSearch.matches).toHaveLength(1)

    const logSearch = JSON.parse(firstText(await search.execute('4', { path: 'logs', query: 'Mod conflict' })))
    expect(logSearch.matches).toHaveLength(1)
  })

  test('invoke_tool auto-injects instanceId, bridges ui_navigate/user_select, and returns schema on validation error', async () => {
    const { byName, rendererBridge } = createHarness()
    const invoke = byName.get('invoke_tool')!

    const nav = JSON.parse(firstText(await invoke.execute('1', { name: 'ui_navigate', args: { path: '/mods' } })))
    expect(nav.ok).toBe(true)
    expect(rendererBridge.navigate).toHaveBeenCalledWith('/mods')

    const sel = JSON.parse(firstText(await invoke.execute('2', { name: 'user_select', args: { name: 'Steve' } })))
    expect(sel.ok).toBe(true)
    expect(rendererBridge.selectAccount).toHaveBeenCalledWith('acc-1')

    const invalid = JSON.parse(firstText(await invoke.execute('3', { name: 'ui_navigate', args: {} })))
    expect(invalid.ok).toBe(false)
    expect(invalid.schema).toBeDefined()
  })

  test('read lists instance subdirectories including mods, config, ./mods, and mods/', async () => {
    await mkdir(join(instanceDir, 'mods'), { recursive: true })
    await writeFile(join(instanceDir, 'mods', 'iris-1.7.0.jar'), 'jar-bytes')
    const { byName } = createHarness()
    const read = byName.get('read')!

    const modsList = JSON.parse(firstText(await read.execute('1', { path: 'mods' })))
    expect(modsList.path).toBe('mods')
    expect(modsList.entries.some((e: any) => e.name === 'iris-1.7.0.jar')).toBe(true)

    const dottedList = JSON.parse(firstText(await read.execute('2', { path: './mods/' })))
    expect(dottedList.path).toBe('mods')
    expect(dottedList.entries.some((e: any) => e.name === 'iris-1.7.0.jar')).toBe(true)

    const configList = JSON.parse(firstText(await read.execute('3', { path: 'config' })))
    expect(configList.path).toBe('config')
    expect(configList.entries.some((e: any) => e.name === 'example.toml')).toBe(true)
  })

  test('read resolves launches/latest, launches/<id>/summary.json, and launch evidence files', async () => {
    const { byName } = createHarness()
    const read = byName.get('read')!

    const latest = JSON.parse(firstText(await read.execute('1', { path: 'launches/latest' })))
    expect(latest.path).toBe('launches/launch-1')
    expect(latest.launch.evidenceFiles).toEqual(['game.log', 'launcher-output.log'])

    const summary = JSON.parse(firstText(await read.execute('2', { path: 'launches/launch-1/summary.json' })))
    expect(summary.path).toBe('launches/launch-1/summary.json')
    expect(summary.launch.launchId).toBe('launch-1')

    const gameLog = JSON.parse(firstText(await read.execute('3', { path: 'launches/latest/game.log' })))
    expect(gameLog.evidence).toBe('game.log')
    expect(gameLog.lines).toEqual(['[INFO] Game started'])

    const bad = JSON.parse(firstText(await read.execute('4', { path: 'launches/latest/unknown.txt' })))
    expect(bad.ok).toBe(false)
    expect(bad.error).toMatch(/Unknown launch evidence/)
  })

  test('supports personal global scope with decoupled instancePath, notify_bubble, and spawn_subagent', async () => {
    const bubbles: any[] = []
    const subagentCalls: any[] = []
    const artifacts = new AgentArtifactStore(artifactsDir)
    const skills = new AgentSkillStore(docsDir)
    const rendererBridge = {
      confirm: vi.fn(async () => 'accept' as const),
      navigate: vi.fn(async () => ({ ok: true })),
      selectAccount: vi.fn(async () => ({ ok: true })),
      inspectDom: vi.fn(async () => ({})),
    } as unknown as AgentRendererBridge

    const tools = createMainAgentTools({
      key: { agentId: 'launcher', scope: 'personal' },
      instancePath: instanceDir,
      controlDeps: {
        port: {
          listInstances: async () => [{ id: asInstanceId(instanceDir), name: 'Main', minecraft: '1.21.1', fabricLoader: '0.16.0', forge: '', quiltLoader: '', neoForged: '', version: '' }],
          instanceRoot: (id: string) => (id === instanceDir ? instanceDir : undefined),
          listAccounts: async () => [],
        } as unknown as LauncherPort,
        changesRoot: changesDir,
        tasks: new TaskBook(),
        signal: new AbortController().signal,
      },
      skills,
      artifacts,
      rendererBridge,
      confirm: async () => 'accept',
      emitBubble: (b) => bubbles.push(b),
      runSubagent: async (input) => {
        subagentCalls.push(input)
        return {
          summary: 'Designed custom red lantern model and rendered 3D sheet.',
          turns: 3,
          toolCalls: 4,
          presentation: {
            type: 'image-preview',
            title: 'Red Lantern',
            images: [{ label: 'sheet', src: 'data:image/png;base64,AA==' }],
          },
        }
      },
    })

    const byName = new Map(tools.map(t => [t.name, t]))
    expect(byName.has('notify_bubble')).toBe(true)
    expect(byName.has('spawn_subagent')).toBe(true)

    // v:instances reports active instancePath even though conversation key.scope is "personal"
    const instRes = JSON.parse(firstText(await byName.get('read')!.execute('1', { path: 'v:instances' })))
    expect(instRes.selected).toBe(instanceDir)

    // notify_bubble emits concise speech bubble payload
    const bubbleRes = JSON.parse(firstText(await byName.get('notify_bubble')!.execute('2', {
      text: 'Your new skin is ready!',
      tone: 'success',
      actionLabel: 'View Skins',
      route: '/me',
    })))
    expect(bubbleRes.ok).toBe(true)
    expect(bubbles).toHaveLength(1)
    expect(bubbles[0]).toMatchObject({ text: 'Your new skin is ready!', tone: 'success', route: '/me' })

    // spawn_subagent delegates and preserves out-of-band presentation
    const subRes = await byName.get('spawn_subagent')!.execute('3', {
      task: 'Design a red lantern 3D model',
      role: 'creative',
    })
    expect(subagentCalls).toHaveLength(1)
    expect(subagentCalls[0]).toMatchObject({ role: 'creative', task: 'Design a red lantern 3D model' })
    expect(subRes.presentation).toMatchObject({ type: 'image-preview', title: 'Red Lantern' })
    expect(JSON.parse(firstText(subRes)).summary).toContain('red lantern')

    // Child subagent toolset does NOT expose recursive spawn_subagent
    const childTools = createMainAgentTools({
      key: { agentId: 'launcher', scope: 'personal' },
      instancePath: instanceDir,
      controlDeps: {
        port: { listInstances: async () => [], instanceRoot: () => instanceDir, listAccounts: async () => [] } as unknown as LauncherPort,
        changesRoot: changesDir,
        tasks: new TaskBook(),
        signal: new AbortController().signal,
      },
      skills,
      artifacts,
      rendererBridge,
      confirm: async () => 'accept',
      runSubagent: async () => ({ summary: '', turns: 1, toolCalls: 0 }),
      isSubagent: true,
    })
    expect(childTools.some(t => t.name === 'spawn_subagent')).toBe(false)
  })

  test('v:accounts marks selected user/player profile and v:server exposes bound Together server', async () => {
    const getDedicatedRentalService = vi.fn(async (serviceId: string) => ({
      service: { serviceId, name: 'My Together SMP', status: 'active', hostname: 'my-smp.play.xmcl.app' },
      activeAllocation: { allocationId: 'alloc_1', stage: 'ready', ip: '1.2.3.4' },
    }))
    const port = {
      listInstances: vi.fn(async () => []),
      instanceRoot: vi.fn(() => instanceDir),
      listAccounts: vi.fn(async () => [
        { id: 'acc-1', username: 'first@example.com', authority: 'https://api.minecraftservices.com', profileId: 'uuid-1', profileName: 'FirstPlayer', launchWillUse: true },
        { id: 'acc-2', username: 'second@example.com', authority: 'https://api.minecraftservices.com', profileId: 'uuid-2', profileName: 'SecondPlayer', launchWillUse: false },
      ]),
      listProcesses: vi.fn(async () => []),
      listLocalVersions: vi.fn(async () => []),
      getDedicatedRentalService,
    } as unknown as LauncherPort

    const tools = createMainAgentTools({
      key,
      instancePath: instanceDir,
      selectedUserId: 'acc-2',
      selectedProfileName: 'SecondPlayer',
      selectedProfileId: 'uuid-2',
      dedicatedServiceId: 'd1svc_bound',
      serverTarget: 'together',
      controlDeps: {
        port,
        tasks: new TaskBook(),
        changesRoot: changesDir,
        signal: new AbortController().signal,
      },
      skills: new AgentSkillStore(docsDir),
      artifacts: new AgentArtifactStore(artifactsDir),
      rendererBridge: new AgentRendererBridge(() => {}),
      confirm: async () => 'accept',
    })

    const read = tools.find(t => t.name === 'read')!
    const accountsRes = JSON.parse(firstText(await read.execute('1', { path: 'v:accounts' })))
    expect(accountsRes.selected).toMatchObject({
      id: 'acc-2',
      profileName: 'SecondPlayer',
      profileId: 'uuid-2',
    })
    expect(accountsRes.accounts.find((a: any) => a.id === 'acc-1').selected).toBe(false)
    expect(accountsRes.accounts.find((a: any) => a.id === 'acc-2').selected).toBe(true)

    const serverRes = JSON.parse(firstText(await read.execute('2', { path: 'v:server' })))
    expect(serverRes.serverTarget).toBe('together')
    expect(serverRes.dedicatedServiceId).toBe('d1svc_bound')
    expect(serverRes.dedicatedServer).toMatchObject({
      service: { serviceId: 'd1svc_bound', hostname: 'my-smp.play.xmcl.app' },
      activeAllocation: { stage: 'ready' },
    })
    expect(getDedicatedRentalService).toHaveBeenCalledWith('d1svc_bound')
  })
})
