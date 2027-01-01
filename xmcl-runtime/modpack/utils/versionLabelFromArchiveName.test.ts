import { describe, expect, it } from 'vitest'
import { versionLabelFromArchiveName } from './versionLabelFromArchiveName'

describe('versionLabelFromArchiveName', () => {
  it('reads the version token out of a CurseForge server archive name', () => {
    expect(versionLabelFromArchiveName('/tmp/Break Out 2.21_server_files.zip')).toBe('2.21')
    expect(versionLabelFromArchiveName('/tmp/Breakout 2.2 Server FIXED_server_files.zip')).toBe('2.2')
    expect(versionLabelFromArchiveName('/tmp/Break Out-2.21.zip')).toBe('2.21')
  })

  it('keeps prerelease suffixes attached to the token', () => {
    expect(versionLabelFromArchiveName('/tmp/pack-1.20.1-forge1.zip')).toBe('1.20.1-forge1')
  })

  it('skips fragments that are not version-like', () => {
    expect(versionLabelFromArchiveName('/tmp/server.zip')).toBeUndefined()
    expect(versionLabelFromArchiveName('/tmp/mc1.12.2-mods.zip')).toBeUndefined()
    expect(versionLabelFromArchiveName('/tmp/GT_New_Horizons_2.9.3_Server_Java_17-26.zip')).toBe('2.9.3')
  })
})