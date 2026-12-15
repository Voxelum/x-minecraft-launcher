import { createHash, randomUUID } from 'crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import encodedAgent from './forge-zip.jar'

// Java cannot read Electron's ASAR. Publish only complete, versioned agent files.
export async function prepareForgeZipIndex(root: string) {
  // The JVM interprets '=' as the separator before agent options.
  if (root.includes('=')) throw new Error('Unsupported Java agent path')
  const agent = Buffer.from(encodedAgent, 'base64')
  const hash = createHash('sha256').update(agent).digest('hex')
  const path = join(root, `forge-zip-${hash}.jar`)
  const current = await readFile(path).catch(() => undefined)
  if (!current?.equals(agent)) {
    await mkdir(root, { recursive: true })
    const temp = `${path}.${randomUUID()}`
    try {
      await writeFile(temp, agent, { flag: 'wx' })
      await rename(temp, path)
    } finally {
      await rm(temp, { force: true })
    }
  }
  return `-javaagent:${path}`
}
