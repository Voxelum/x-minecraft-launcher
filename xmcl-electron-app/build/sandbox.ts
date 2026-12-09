import { createHash } from 'crypto'
import { existsSync } from 'fs'
import { copyFile, mkdir, rm, writeFile } from 'fs/promises'
import path, { join } from 'path'
import { EnvHttpProxyAgent, fetch as undiciFetch } from 'undici'

const SANDBOX_NAPI_VERSION = 'v0.2.0'
const SANDBOX_NAPI_REPO = 'Voxelum/xmcl-sandbox-napi'

const nativeAssets: Record<string, { asset: string; sha256: string }> = {
  'darwin-arm64': {
    asset: 'index.darwin-arm64.node',
    sha256: 'ece206377cfbf91d6121db5cb99644b38302b1ce55b328b43bf6cee75fc1fca2',
  },
  'darwin-x64': {
    asset: 'index.darwin-x64.node',
    sha256: '7bc671b9c9d4b22bb843fe001f12e6c3834aeb6969e6b92fde8fd261a1eb4ba1',
  },
  'linux-arm64': {
    asset: 'index.linux-arm64-gnu.node',
    sha256: 'f102de6448457100cc7283549b18b60b9235bfabcb5d6a95f8637fd95c6b52f4',
  },
  'linux-x64': {
    asset: 'index.linux-x64-gnu.node',
    sha256: 'f9b9e77935e1ead8455b34d225a27fb0cffc7ffb97ee90efda68b6a64f5acfa7',
  },
  'win32-arm64': {
    asset: 'index.win32-arm64-msvc.node',
    sha256: '563f98153b281c7dd27a8992b0f8c3cf3ab1f459c3ee95eb14a10bb5ac603a00',
  },
  'win32-x64': {
    asset: 'index.win32-x64-msvc.node',
    sha256: 'a3e1f886f75287eaa03370813c854660767d2232b61515f8c592f326932c5b93',
  },
}

export async function resolveSandboxBinary(
  platform: NodeJS.Platform,
  arch: string,
  timeoutMs?: number,
): Promise<string | undefined> {
  const key = `${platform}-${arch}`
  const entry = nativeAssets[key]
  if (!entry) return undefined

  const cachePath = join(__dirname, '..', 'node_modules', '.cache', 'sandbox-napi', `${SANDBOX_NAPI_VERSION}-${key}`, 'sandbox.node')
  if (existsSync(cachePath)) return cachePath

  const url = `https://github.com/${SANDBOX_NAPI_REPO}/releases/download/${SANDBOX_NAPI_VERSION}/${entry.asset}`
  const hasProxy = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy)
  const dispatcher = hasProxy ? new EnvHttpProxyAgent() : undefined
  const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined
  const response = await undiciFetch(url, {
    ...(dispatcher ? { dispatcher } : {}),
    ...(signal ? { signal } : {}),
  })
  if (!response.ok) {
    throw new Error(`Cannot download ${entry.asset} from ${url}: ${response.status} ${response.statusText}`)
  }
  const binary = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(binary).digest('hex')
  if (actual !== entry.sha256) {
    throw new Error(`SHA256 integrity check failed for ${entry.asset}@${SANDBOX_NAPI_VERSION}: expected ${entry.sha256}, got ${actual}`)
  }

  await mkdir(path.dirname(cachePath), { recursive: true })
  await writeFile(cachePath, binary)
  return cachePath
}

export async function ensureSandboxBinaryInDist(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  distDir: string = join(__dirname, '..', 'dist'),
  timeoutMs?: number,
): Promise<string | undefined> {
  const dest = join(distDir, 'sandbox.node')
  const source = await resolveSandboxBinary(platform, arch, timeoutMs)
  if (!source) {
    await rm(dest, { force: true })
    return undefined
  }
  await mkdir(distDir, { recursive: true })
  await copyFile(source, dest)
  return dest
}
