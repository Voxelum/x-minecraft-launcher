import type { InstanceShaderFile } from '@/composables/instanceShaderPack'
import { describe, expect, it } from 'vitest'
import { groupLocalShaderPackFiles } from './shaderPackFiles'

function shaderFile(path: string, options: Partial<InstanceShaderFile> = {}): InstanceShaderFile {
  const fileName = path.split(/[\\/]/).pop()!
  return {
    path,
    fileName,
    size: 1024,
    hash: `hash-${fileName}`,
    mtime: 0,
    version: '',
    enabled: false,
    ...options,
  }
}

describe('groupLocalShaderPackFiles', () => {
  it('keeps the source pack and its translated copy as separate cards', () => {
    // 译制包复制了原包的市场元数据，项目 ID 相同，但文件名不同 → 必须两张卡
    const modrinth = { projectId: 'complementary', versionId: 'v1' }
    const files = [
      shaderFile('C:/game/instances/a/shaderpacks/Complementary_r5.10.1.zip', { modrinth }),
      shaderFile('C:/game/instances/a/shaderpacks/Complementary_r5.10.1.translated-zh_cn.zip', { modrinth }),
    ]

    const projects = groupLocalShaderPackFiles(files)
    expect(projects).toHaveLength(2)
    expect(projects.map(project => project.id)).toEqual([
      'Complementary_r5.10.1.zip',
      'Complementary_r5.10.1.translated-zh_cn.zip',
    ])
    expect(projects.every(project => project.installed.length === 1)).toBe(true)
    // 两张卡都保留市场项目 ID，界面才能共用同一套介绍
    expect(projects.every(project => project.modrinthProjectId === 'complementary')).toBe(true)
  })

  it('merges files with the same name into one card', () => {
    const files = [
      shaderFile('C:/game/instances/a/shaderpacks/Photon.zip', { enabled: true }),
      shaderFile('C:/game/shared/shaderpacks/Photon.zip'),
    ]

    const projects = groupLocalShaderPackFiles(files)
    expect(projects).toHaveLength(1)
    expect(projects[0].installed).toHaveLength(2)
    expect(projects[0].disabled).toBe(false)
  })

  it('maps curseforge metadata and marks disabled packs', () => {
    const projects = groupLocalShaderPackFiles([
      shaderFile('C:/game/shaderpacks/Bliss.zip', { curseforge: { projectId: 123, fileId: 456 } }),
    ])

    expect(projects[0].curseforgeProjectId).toBe(123)
    expect(projects[0].disabled).toBe(true)
  })
})
