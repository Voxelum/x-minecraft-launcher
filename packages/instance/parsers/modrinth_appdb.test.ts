import { mkdtempSync, mkdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseModrinthInstance, parseModrinthRoot } from './modrinth_parser'

describe('Modrinth app.db import', () => {
  let root = ''
  afterEach(() => root && rmSync(root, { recursive: true, force: true }))

  async function setup() {
    root = mkdtempSync(join(tmpdir(), 'modrinth-'))
    mkdirSync(join(root, 'profiles', 'Pack1'), { recursive: true })
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(root, 'app.db'))
    db.exec(`CREATE TABLE instances(id TEXT, path TEXT, applied_content_set_id TEXT, name TEXT, icon_path TEXT);
      CREATE TABLE instance_content_sets(id TEXT, instance_id TEXT, game_version TEXT, loader TEXT, loader_version TEXT);
      CREATE TABLE instance_links(instance_id TEXT, link_kind TEXT, modrinth_project_id TEXT, modrinth_version_id TEXT);
      INSERT INTO instances VALUES('i1','Pack1','c1','My Pack',NULL);
      INSERT INTO instance_content_sets VALUES('c1','i1','1.21.1','fabric','0.16.0');
      INSERT INTO instance_links VALUES('i1','modrinth_modpack','AABBCCDD','EEFFGGHH');`)
    db.close()
  }

  it('reads profiles without profile.json', async () => {
    await setup()
    const [inst] = await parseModrinthRoot(root)
    expect(inst.options.name).toBe('My Pack')
    expect(inst.options.runtime.minecraft).toBe('1.21.1')
    expect(inst.options.runtime.fabricLoader).toBe('0.16.0')
    expect(inst.options.upstream).toEqual({ type: 'modrinth-modpack', projectId: 'AABBCCDD', versionId: 'EEFFGGHH' })
  })

  it('preserves modrinth_modpack link when multiple instance_links exist', async () => {
    await setup()
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(root, 'app.db'))
    db.exec(`INSERT INTO instance_links VALUES('i1','other_link',NULL,NULL);`)
    db.close()
    const [inst] = await parseModrinthRoot(root)
    expect(inst.options.upstream).toEqual({ type: 'modrinth-modpack', projectId: 'AABBCCDD', versionId: 'EEFFGGHH' })
  })

  it('parseModrinthInstance falls back to app.db', async () => {
    await setup()
    const options = await parseModrinthInstance(join(root, 'profiles', 'Pack1'))
    expect(options.name).toBe('My Pack')
  })
})
