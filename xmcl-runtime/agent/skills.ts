import type { AgentSkill, AgentSkillMetadata, AgentSkillSearchResult } from '@xmcl/runtime-api'
import { createReadStream } from 'fs'
import { readdir, readFile } from 'fs/promises'
import { load } from 'js-yaml'
import { join } from 'path'
import type { InjectionKey } from '~/app'

export const kAgentSkillDirectory: InjectionKey<string> = Symbol('AgentSkillDirectory')

interface AgentSkillFile extends AgentSkillMetadata {
  tags: string[]
  file: string
}

function normalize(value: string) {
  return value.toLocaleLowerCase('en-US').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function metadata(skill: AgentSkillFile): AgentSkillMetadata {
  return {
    id: skill.id,
    description: skill.description,
  }
}

function parseFrontmatter(file: string, content: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  if (!match) throw new Error(`Agent skill ${file} has no valid frontmatter`)
  const value = load(match[1])
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Agent skill ${file} has invalid frontmatter`)
  const entry = value as Record<string, unknown>
  if (typeof entry.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id)) throw new Error(`Agent skill ${file} id must use kebab-case`)
  if (typeof entry.description !== 'string') throw new Error(`Agent skill ${entry.id} has no description`)
  if (!Array.isArray(entry.tags) || entry.tags.some(tag => typeof tag !== 'string')) throw new Error(`Agent skill ${entry.id} has invalid tags`)
  return {
    id: entry.id,
    title: entry.title,
    description: entry.description,
    tags: entry.tags as string[],
    file,
    bodyOffset: match[0].length,
  }
}

async function readMetadata(directory: string, file: string): Promise<AgentSkillFile> {
  const stream = createReadStream(join(directory, file), { encoding: 'utf8', highWaterMark: 4096 })
  let prefix = ''
  for await (const chunk of stream) {
    prefix += chunk
    const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(prefix)
    if (match) {
      stream.destroy()
      const { bodyOffset: _, ...skill } = parseFrontmatter(file, prefix)
      return skill
    }
    if (prefix.length > 64 * 1024) {
      stream.destroy()
      throw new Error(`Agent skill ${file} frontmatter exceeds 64 KiB`)
    }
  }
  throw new Error(`Agent skill ${file} has no valid frontmatter`)
}

export class AgentSkillStore {
  private warnedMissingDirectory = false

  constructor(
    private readonly directory: string,
    private readonly warn: (message: string) => void = () => undefined,
  ) {}

  private async loadSkills() {
    let entries
    try {
      entries = await readdir(this.directory, { withFileTypes: true })
    } catch (error) {
      if (!isFileNotFoundError(error)) throw error
      if (!this.warnedMissingDirectory) {
        this.warnedMissingDirectory = true
        this.warn('Agent skill directory is unavailable; continuing without built-in skills.')
      }
      return []
    }
    const files = entries
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => entry.name)
      .sort()
    const skills = await Promise.all(files.map(file => readMetadata(this.directory, file)))
    const ids = new Set<string>()
    for (const skill of skills) {
      const id = normalize(skill.id)
      if (ids.has(id)) throw new Error(`Duplicate Agent skill id: ${skill.id}`)
      ids.add(id)
    }
    return skills
  }

  async list(): Promise<AgentSkillMetadata[]> {
    return (await this.loadSkills()).map(metadata)
  }

  async search(query: string, limit = 5): Promise<AgentSkillSearchResult[]> {
    const normalizedQuery = normalize(query)
    if (!normalizedQuery) throw new Error('Skill search query must not be empty')
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25) throw new Error('Skill search limit must be between 1 and 25')
    const terms = normalizedQuery.split(' ')
    return (await this.loadSkills()).flatMap((skill) => {
      const id = normalize(skill.id)
      const tags = normalize(skill.tags.join(' '))
      const description = normalize(skill.description)
      let score = 0
      for (const term of terms) {
        if (id.includes(term)) score += 8
        if (tags.includes(term)) score += 4
        if (description.includes(term)) score += 2
      }
      if (!score) return []
      if (id.includes(normalizedQuery)) score += 8
      if (tags.includes(normalizedQuery)) score += 4
      return [{ ...metadata(skill), score }]
    }).sort((left, right) => right.score - left.score || left.id.localeCompare(right.id)).slice(0, limit)
  }

  async read(id: string): Promise<AgentSkill> {
    const skill = (await this.loadSkills()).find(entry => entry.id === id)
    if (!skill) throw new Error(`Unknown skill: ${id}`)
    const content = await readFile(join(this.directory, skill.file), 'utf8')
    const { bodyOffset, ...currentSkill } = parseFrontmatter(skill.file, content)
    return { ...metadata(currentSkill), body: content.slice(bodyOffset) }
  }
}

function isFileNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
