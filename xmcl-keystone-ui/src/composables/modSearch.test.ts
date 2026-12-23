import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import type { ProjectEntry } from '@/util/search'
import type { ModFile } from '@/util/mod'
import type { ProjectMapping } from '@xmcl/runtime-api'
import { applyProjectMappingIds } from './modSearch'
import { useMergedProjects } from './useMergedProjects'

function makeEntry(partial: Partial<ProjectEntry<ModFile>>): ProjectEntry<ModFile> {
  return {
    id: 'x',
    icon: '',
    title: 'x',
    description: '',
    author: '',
    installed: [],
    ...partial,
  } as ProjectEntry<ModFile>
}

const MAPPING: Record<string, ProjectMapping> = {
  mrApple: { name: 'AppleSkin', description: 'd', modrinthId: 'mrApple', curseforgeId: 4494673 },
  // The mapping service indexes the dictionary by both provider ids.
  '4494673': { name: 'AppleSkin', description: 'd', modrinthId: 'mrApple', curseforgeId: 4494673 },
}

describe('applyProjectMappingIds', () => {
  it('backfills the missing cross-provider id', () => {
    const cfHit = makeEntry({ id: '4494673', curseforgeProjectId: 4494673 })
    expect(applyProjectMappingIds([cfHit], MAPPING)).toBe(true)
    expect(cfHit.modrinthProjectId).toBe('mrApple')
    expect(cfHit.curseforgeProjectId).toBe(4494673)
  })

  it('leaves entries without a mapping untouched', () => {
    const unknown = makeEntry({ id: 'unknown' })
    expect(applyProjectMappingIds([unknown], MAPPING)).toBe(false)
    expect(unknown.modrinthProjectId).toBeUndefined()
    expect(unknown.curseforgeProjectId).toBeUndefined()
  })
})

describe('cross-provider dedupe after mapping', () => {
  it('merges the Modrinth and CurseForge market hits once ids align', () => {
    const makeSource = (): ProjectEntry<ModFile>[] => [
      makeEntry({ id: '4494673', title: 'AppleSkin', curseforgeProjectId: 4494673, downloadCount: 100 }),
      makeEntry({ id: 'mrApple', title: 'AppleSkin', modrinthProjectId: 'mrApple', downloadCount: 90 }),
    ]

    const before = useMergedProjects(ref([makeSource(), []] as [ProjectEntry<ModFile>[], ProjectEntry<ModFile>[]]))
    expect(before.value).toHaveLength(2)

    const source = makeSource()
    applyProjectMappingIds(source, MAPPING)
    const after = useMergedProjects(ref([source, []] as [ProjectEntry<ModFile>[], ProjectEntry<ModFile>[]]))
    expect(after.value).toHaveLength(1)
    expect(after.value[0].modrinthProjectId).toBe('mrApple')
    expect(after.value[0].curseforgeProjectId).toBe(4494673)
  })
})