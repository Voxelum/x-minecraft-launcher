import { describe, expect, it } from 'vitest'
import {
  collectMissingCurseforgeDependencies,
  collectMissingModrinthDependencies,
  deduplicateModDependencyInstallations,
  hasDisabledModDependencyMatch,
} from './mod_dependency_install'

describe('mod_dependency_install', () => {
  it('collects missing required Modrinth dependencies and prefers pinned versionId', () => {
    const installed = new Set(['already-installed'])
    const missing = collectMissingModrinthDependencies(installed, {
      hash1: {
        project_id: 'mod-a',
        dependencies: [
          { project_id: 'already-installed', version_id: 'v1', dependency_type: 'required' },
          { project_id: 'optional-lib', version_id: 'v2', dependency_type: 'optional' },
          { project_id: 'fabric-api', version_id: null, dependency_type: 'required' },
          { project_id: null, version_id: 'v-orphan', dependency_type: 'required' },
        ],
      },
      hash2: {
        project_id: 'mod-b',
        dependencies: [
          { project_id: 'fabric-api', version_id: 'v-pinned', dependency_type: 'required' },
          { project_id: 'cloth-config', version_id: undefined, dependency_type: 'required' },
        ],
      },
    })

    expect(missing).toEqual([
      { projectId: 'fabric-api', versionId: 'v-pinned', requiredByProjectId: 'mod-b' },
      { projectId: 'cloth-config', requiredByProjectId: 'mod-b' },
    ])
  })

  it('collects missing required CurseForge dependencies without duplicates', () => {
    const installed = new Set([100])
    const missing = collectMissingCurseforgeDependencies(installed, [
      {
        modId: 10,
        dependencies: [
          { modId: 100, relationType: 3 },
          { modId: 200, relationType: 2 }, // optional
          { modId: 300, relationType: 3 },
        ],
      },
      {
        modId: 20,
        dependencies: [
          { modId: 300, relationType: 3 },
          { modId: 400, relationType: 3 },
        ],
      },
    ])

    expect(missing).toEqual([
      { modId: 300, requiredByModId: 10 },
      { modId: 400, requiredByModId: 20 },
    ])
  })

  it('deduplicates queued installations and detects disabled matches', () => {
    const sourceMod = { enabled: true, path: 'mods/source.jar', fileName: 'source.jar', modId: 'source' }
    const disabledMod = {
      enabled: false,
      path: 'mods/fabric-api-0.100.0.jar.disabled',
      fileName: 'fabric-api-0.100.0.jar.disabled',
      modId: 'fabric-api',
      modrinth: { projectId: 'P7dR8mSH' },
    }
    const depFile = {
      path: 'mods/fabric-api-0.100.0.jar',
      hashes: { sha1: 'abc' },
      modrinth: { projectId: 'P7dR8mSH', versionId: 'v1' },
    }

    expect(hasDisabledModDependencyMatch(depFile, [sourceMod, disabledMod])).toBe(true)
    expect(deduplicateModDependencyInstallations([[depFile, sourceMod], [depFile, sourceMod]], [sourceMod])).toHaveLength(1)
  })
})
