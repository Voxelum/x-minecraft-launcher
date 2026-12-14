import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, readFile, readdir, rename, rm, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { MinecraftFolder, generateArguments, type LaunchOption, type ResolvedVersion } from '@xmcl/core'

const writers = new Set<string>()
const execute = promisify(execFile)
// Signed classes are excluded from the archive. Verify the original with the
// selected JDK and strip signature entries only in a private, derived copy.
const copyClient = `
import java.util.jar.*;
import java.util.zip.*;
import java.nio.file.*;
class CopyClient {
  public static void main(String[] args) throws Exception {
    try (var jar = new JarFile(args[0], true);
         var out = new ZipOutputStream(Files.newOutputStream(Path.of(args[1]), StandardOpenOption.CREATE_NEW))) {
      out.setLevel(1);
      for (var entries = jar.entries(); entries.hasMoreElements();) {
        var entry = entries.nextElement();
        var name = entry.getName();
        if (name.matches("(?i)META-INF/([^/]+[.](SF|RSA|DSA|EC)|SIG-[^/]+)")) continue;
        var copy = new ZipEntry(name);
        copy.setTime(0);
        out.putNextEntry(copy);
        try (var in = jar.getInputStream(entry)) { in.transferTo(out); }
        if (name.endsWith(".class") && entry.getCodeSigners() == null)
          throw new SecurityException("Unsigned client class");
        out.closeEntry();
      }
    }
  }
}`

async function digest(path: string, algorithm = 'sha256') {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

// Share only file hashes. The actual Java, arguments and manifest are always
// checked at launch, after middleware. Never execute a path from a manifest.
const hashes = new Map<string, { stamp: string; value: Promise<string> }>()

async function fileStamp(path: string) {
  const s = await stat(path, { bigint: true })
  if (!s.isFile() || !s.size) throw Error('invalid')
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
}

async function checkedHash(path: string) {
  const stamp = await fileStamp(path)
  const known = hashes.get(path)
  if (known?.stamp === stamp) return known.value
  const value = digest(path).then(async hash => {
    if (await fileStamp(path) !== stamp) throw Error('changed')
    return hash
  })
  if (hashes.size >= 4096) hashes.delete(hashes.keys().next().value!)
  hashes.set(path, { stamp, value })
  try {
    return await value
  } catch (e) {
    if (hashes.get(path)?.value === value) hashes.delete(path)
    throw e
  }
}

async function verifyArtifacts(dir: string, saved: { sha256: string; clientSha256: string }) {
  if (await checkedHash(join(dir, 'app.aot')) !== saved.sha256 ||
      await checkedHash(join(dir, 'client.jar')) !== saved.clientSha256) throw Error('invalid')
}

const artifacts = ['app.aot', 'client.jar', 'manifest.json']

export async function listAotCaches(root: string, version: string) {
  if (!/^[a-z0-9][\w.-]*$/i.test(version)) throw Error('invalid')
  const directory = join(root, 'AOTcache', version)
  const paths: string[] = []
  try {
    for (const path of [join(root, 'AOTcache'), directory]) {
      if (!(await lstat(path)).isDirectory()) throw Error('invalid')
    }
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue
      const path = join(directory, entry.name)
      if (!writers.has(path) && (await readdir(path)).some(name => artifacts.includes(name))) paths.push(path)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return { directory, paths }
}

export async function clearAotCache(root: string, version: string, path: string) {
  // Only accept a directory enumerated under the current data root. Never
  // recursively remove a renderer-supplied path or unrelated files.
  const { paths } = await listAotCaches(root, version)
  if (!paths.includes(path) || writers.has(path)) throw Error('invalid')
  writers.add(path)
  try {
    for (const name of artifacts) {
      const file = join(path, name)
      await unlink(file).catch(e => {
        if (e.code !== 'ENOENT') throw e
      })
      hashes.delete(file)
    }
    await rmdir(path).catch(e => {
      if (e.code !== 'ENOTEMPTY') throw e
    })
  } finally {
    writers.delete(path)
  }
}

export async function warmCache(root: string, version: ResolvedVersion, resources = root) {
  if (version.id !== version.minecraftVersion || !/^[\w-][\w.-]*$/.test(version.id)) return
  const base = join(root, 'AOTcache', version.id)
  const folders = await readdir(base, { withFileTypes: true })
  const mc = new MinecraftFolder(resources)
  const paths = [
    ...version.libraries.filter(l => !l.isNative).map(l => mc.getLibraryByPath(l.download.path)),
    mc.getVersionJar(version.id),
  ].map(p => p.replaceAll('\\', '/'))
  for (const folder of folders) {
    if (!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name)) continue
    const dir = join(base, folder.name)
    if (writers.has(dir)) continue
    try {
      const saved = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
      const env = saved.environment
      if (env.schemaVersion !== 2 || env.minecraftVersion !== version.id ||
          saved.fingerprint !== folder.name || createHash('sha256').update(JSON.stringify(env)).digest('hex') !== folder.name ||
          env.classpath.length !== paths.length) continue
      for (const [i, path] of paths.entries()) {
        if (env.classpath[i].path !== path || await checkedHash(path) !== env.classpath[i].sha256) throw Error('invalid')
      }
      await verifyArtifacts(dir, saved)
    } catch {
      // An obsolete or incomplete generation must not block the next one.
    }
  }
}

// Use the resolved arguments after all launch middleware, never game credentials.
export async function prepareCache(root: string, op: LaunchOption, version: ResolvedVersion, train: boolean) {
  const env = { ...process.env, ...op.extraExecOption?.env }
  const game = op.gamePath
  const args = await generateArguments(op)
  const main = args.indexOf(version.mainClass)
  const vm = args.slice(1, main)
  const cp = vm.findIndex(a => ['-cp', '-classpath', '--class-path'].includes(a))
  const mods = await readdir(join(game, 'mods')).catch(e => {
    if (e.code === 'ENOENT') return [] as string[]
    throw e
  })
  if (main < 1 || cp < 0 || version.mainClass !== 'net.minecraft.client.main.Main' ||
      version.id !== version.minecraftVersion || version.inheritances.length > 1 ||
      !/^[a-z0-9][\w.-]*$/i.test(version.id) || op.extraExecOption?.shell || op.extraClassPaths?.length ||
      mods.some(name => /\.(jar|zip)$/i.test(name)) ||
      version.libraries.some(l => /forge|fabricmc|quiltmc|optifine|ely\.by|authlib-injector/i.test(l.name)) ||
      [env.JAVA_TOOL_OPTIONS, env.JDK_JAVA_OPTIONS, env._JAVA_OPTIONS, env.JDK_AOT_VM_OPTIONS].some(Boolean) ||
      vm.some(a => /^(@|-javaagent|-agent(lib|path)|-Xshare|-XX:[+-]?(AOT|Shared|Archive|UseShared)|-Xbootclasspath|--patch-module)/i.test(a)) ||
      vm.filter(a => /^(?:-cp|-classpath|--class-path)(?:=|$)/.test(a)).length !== 1 ||
      (train && args.slice(main).some(a => /^--(quickPlay|server|port)/i.test(a)))) throw Error('unsupported')
  const java = op.javaPath
  const run = (params: string[]) => execute(java, params, { env, cwd: game, timeout: 30000, windowsHide: true })
  const info = await run(['-version'])
  const fullVersion = (info.stderr + info.stdout).trim()
  if (!/version "28[."+-]/.test(fullVersion)) throw Error('java')
  async function environment() {
    const classpath = []
    for (const path of vm[cp + 1].split(delimiter)) {
      if (!/\.jar$/i.test(path)) throw Error('unsupported')
      classpath.push({ path, sha256: train ? await digest(path) : await checkedHash(path) })
    }
    return {
      schemaVersion: 2, minecraftVersion: version.id, java: { path: java, fullVersion },
      os: process.platform, arch: process.arch, classpath,
      // Hash arbitrary user properties rather than writing their values to disk.
      jvmArgs: vm.map(a => a.startsWith('-D') ? createHash('sha256').update(a).digest('hex') : a),
    }
  }
  if (train && !/^(?:1\.21\.1$|2[6-9]\.)/.test(version.minecraftVersion)) throw Error('menuUnsupported')
  const metadata = await environment()
  const fingerprint = createHash('sha256').update(JSON.stringify(metadata)).digest('hex')
  const dir = join(root, 'AOTcache', version.id, fingerprint)
  const file = join(dir, 'app.aot')
  const manifest = join(dir, 'manifest.json')
  const client = metadata.classpath.at(-1)!.path
  const clientJar = join(dir, 'client.jar').replaceAll('\\', '/')
  if (clientJar.includes(delimiter)) throw Error('unsupported')
  if (!train) {
    const saved = JSON.parse(await readFile(manifest, 'utf8'))
    if (saved.fingerprint !== fingerprint || JSON.stringify(saved.environment) !== JSON.stringify(metadata)) throw Error('invalid')
    await verifyArtifacts(dir, saved)
    return { clientJar, argument: '-XX:AOTCache=' + file }
  }
  const temp = join(dir, '.training-' + randomUUID())
  const config = join(temp, 'training.config')
  const output = join(temp, 'app.aot')
  if (writers.has(dir)) throw Error('busy')
  writers.add(dir)
  let created = false
  let published = false
  const cleanup = async () => {
    try {
      await rm(temp, { recursive: true, force: true })
      if (created && !published) await rm(clientJar, { force: true })
    } finally {
      writers.delete(dir)
    }
  }
  let clientSha256: string
  try {
    if (await digest(client, 'sha1') !== version.downloads.client?.sha1) throw Error('invalid')
    await mkdir(temp, { recursive: true })
    const source = join(temp, 'CopyClient.java')
    const copy = join(temp, 'client.jar')
    await writeFile(source, copyClient)
    await run([source, client, copy]).catch(error => {
      if (/No space left|disk full|not enough space/i.test(error.stderr)) error.code = 'ENOSPC'
      throw error
    })
    clientSha256 = await digest(copy)
    // HotSpot records classpath timestamps. Keep an identical copy untouched.
    if (await digest(clientJar).catch(e => {
      if (e.code !== 'ENOENT') throw e
    }) !== clientSha256) {
      await rename(copy, clientJar)
      created = true
    }
  } catch (error) {
    await cleanup()
    throw error
  }
  const runtimeVm = [...vm]
  runtimeVm[cp + 1] = [...metadata.classpath.slice(0, -1).map(j => j.path), clientJar].join(delimiter)
  return {
    clientJar,
    menuLog: version.id === '1.21.1'
      ? /^\s*\d+\s+\d+.*\sfof::a \(\d+ bytes\)/
      : /^\s*\d+\s+\d+.*\snet\.minecraft\.client\.gui\.screens\.TitleScreen::(?:extractRenderState|render) \(\d+ bytes\)/,
    // The one-shot AOTCacheOutput makes Minecraft wait for assembly in a
    // shutdown hook. 26.2's shutdown watchdog reports a crash after 15s.
    argument: '-XX:AOTConfiguration=' + config,
    assemble: () => spawn(java, [...runtimeVm, '-XX:AOTMode=create', '-XX:AOTConfiguration=' + config,
      '-XX:AOTCacheOutput=' + output], { cwd: game, env, detached: true, windowsHide: true }),
    cleanup,
    async publish(check: () => void = () => {}) {
      if (!(await stat(output)).size) throw Error('empty')
      const sha256 = await digest(output)
      if (await digest(clientJar) !== clientSha256 || JSON.stringify(await environment()) !== JSON.stringify(metadata)) throw Error('changed')
      const result = await run([...runtimeVm, '-XX:AOTMode=on', '-XX:AOTCache=' + output, '-Xlog:aot=info', '-version'])
      const log = result.stdout + result.stderr
      if (!log.includes('Opened AOT cache ' + output) || !log.includes('aot production') || /Loading AOT cache failed/.test(log)) throw Error('verify')
      await writeFile(join(temp, 'manifest.json'), JSON.stringify({
        fingerprint, environment: metadata, sha256, clientSha256, createdAt: new Date().toISOString(),
      }, null, 2))
      check()
      // Preserve the last usable pair if publication fails between renames.
      const previous = join(temp, 'previous.aot')
      const backedUp = await rename(file, previous).then(() => true, e => {
        if (e.code === 'ENOENT') return false
        throw e
      })
      try {
        await rename(output, file)
        await rename(join(temp, 'manifest.json'), manifest)
        published = true
      } catch (error) {
        if (backedUp) await rename(previous, file)
        else await rm(file, { force: true })
        throw error
      }
    },
  }
}
