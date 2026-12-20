import { describe, expect, it } from 'vitest'
import { createCurseforgeMissingFile, isCurseforgeFileManualOnly } from './curseforgeManualFiles'

describe('isCurseforgeFileManualOnly', () => {
  it('treats a file as manual when distribution is disabled and no download url is given', () => {
    expect(isCurseforgeFileManualOnly(
      { id: 1, fileName: 'a.jar', downloadUrl: null },
      { id: 10, allowModDistribution: false },
    )).toBe(true)
  })

  it('keeps the file automatic when a download url is provided', () => {
    expect(isCurseforgeFileManualOnly(
      { id: 1, fileName: 'a.jar', downloadUrl: 'https://edge.forgecdn.net/files/1/1/a.jar' },
      { id: 10, allowModDistribution: false },
    )).toBe(false)
  })

  it('keeps the file automatic when distribution is allowed or unknown', () => {
    expect(isCurseforgeFileManualOnly({ id: 1, fileName: 'a.jar' }, { id: 10, allowModDistribution: true })).toBe(false)
    expect(isCurseforgeFileManualOnly({ id: 1, fileName: 'a.jar' }, { id: 10, allowModDistribution: null })).toBe(false)
  })

  it('keeps the file automatic when the mod metadata is unavailable', () => {
    expect(isCurseforgeFileManualOnly({ id: 1, fileName: 'a.jar' }, undefined)).toBe(false)
  })
})

describe('createCurseforgeMissingFile', () => {
  it('describes the file with its target path and project page', () => {
    expect(createCurseforgeMissingFile(
      'mods/a.jar',
      { id: 5, fileName: 'a.jar', downloadUrl: null },
      { id: 10, name: 'Mod A', allowModDistribution: false, links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/mod-a' } },
    )).toEqual({
      path: 'mods/a.jar',
      fileName: 'a.jar',
      projectId: 10,
      fileId: 5,
      projectName: 'Mod A',
      projectUrl: 'https://www.curseforge.com/minecraft/mc-mods/mod-a',
    })
  })

  it('leaves optional fields undefined when the mod has no name or link', () => {
    const result = createCurseforgeMissingFile(
      'mods/b.jar',
      { id: 6, fileName: 'b.jar' },
      { id: 11, allowModDistribution: false, links: { websiteUrl: null } },
    )
    expect(result.projectName).toBeUndefined()
    expect(result.projectUrl).toBeUndefined()
  })
})
