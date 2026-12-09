import type { InstanceShaderFile } from '@/composables/instanceShaderPack'
import type { ShaderPackProject } from '@/composables/shaderPackSearch'
import { markRaw } from 'vue'

/** 同时兼容 Windows 与 POSIX 路径的 basename（避免依赖只在渲染进程可用的工具） */
function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

/**
 * 把本地光影文件按 zip 文件名分组成列表卡片。
 *
 * 关键点：每个 zip 独立成卡，不再按 Modrinth/CurseForge 项目 ID 合并。
 * 译制包会复制原包的市场元数据，如果按项目 ID 分组，两者会被并成一张卡，
 * 导致列表只显示一个条目、卡片操作也可能作用到另一个 zip 上。
 *
 * 同一个 zip 文件名（例如实例与共享目录各有一份）仍会合并到同一张卡。
 */
export function groupLocalShaderPackFiles(files: readonly InstanceShaderFile[]): ShaderPackProject[] {
  const indices: Record<string, ShaderPackProject> = {}
  const result: ShaderPackProject[] = markRaw([])

  for (const file of files) {
    const name = baseName(file.path)
    const existing = indices[name] ?? (file.fileName ? indices[file.fileName] : undefined)
    if (existing) {
      existing.installed.push(file)
      existing.files?.push(file)
      existing.disabled = file.enabled ? false : existing.disabled
      continue
    }

    // 未命中任何索引时创建一个新的光影项目，标题与 id 都用文件名
    const project: ShaderPackProject = markRaw({
      id: name,
      author: '',
      icon: '',
      title: name,
      disabled: !file.enabled,
      description: name,
      installed: [file],
      downloadCount: 0,
      favoriteCount: 0,
      followerCount: 0,
      modrinthProjectId: file.modrinth?.projectId,
      curseforgeProjectId: file.curseforge?.projectId,
      files: [file],
    })
    indices[name] = project
    if (file.fileName) {
      indices[file.fileName] = project
    }
    result.push(project)
  }

  return result
}
