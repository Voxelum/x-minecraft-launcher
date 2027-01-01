import { constants } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'
import { delimiter, extname, isAbsolute, join, resolve } from 'node:path'

// These command names have shell semantics even without an operator or expansion.
const posixShellCommands = new Set('! . : alias bg break case cd command continue do done elif else esac eval exec exit export fc fg fi for function getopts hash if in jobs local printf pwd read readonly return set shift source then time times trap type ulimit umask unalias unset until wait while'.split(' '))
const windowsShellCommands = new Set('assoc break call cd chcp chdir cls color copy date del dir echo endlocal erase exit for ftype goto if md mkdir mklink move path pause popd prompt pushd rd rem ren rename rmdir set setlocal shift start time title type ver verify vol'.split(' '))

/** Conservative direct-argv grammar, not a shell interpreter. Undefined means confirmation is needed. */
export function parsePrepend(command: string, windows = process.platform === 'win32'): string[] | undefined {
  const argv: string[] = []
  let value = ''
  let started = false
  let quote = ''
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if ('\0\r\n'.includes(c)) return
    if (windows && '%!'.includes(c)) return
    if (quote) {
      if (c === quote) {
        quote = ''
        continue
      }
      if (quote === '"' && !windows && '$`\\'.includes(c)) return
      if (windows && c === '\\' && command[i + 1] === '"') return
    } else {
      if (c === ' ' || c === '\t') {
        if (started) argv.push(value)
        started = false
        value = ''
        continue
      }
      if (c === '"' || (!windows && c === "'")) {
        started = true
        quote = c
        continue
      }
      if (windows
        ? "'^&|<>()".includes(c) || (c === '\\' && command[i + 1] === '"')
        : '|&;<>()$`\\*?[]~#{}'.includes(c)) return
    }
    started = true
    value += c
  }
  if (quote) return
  if (started) argv.push(value)
  // An environment assignment before the executable needs a shell, not PATH lookup.
  if (!argv[0] || (!windows && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0]))) return
  if (windows ? windowsShellCommands.has(argv[0].toLowerCase()) : posixShellCommands.has(argv[0])) return
  return argv
}

function environmentValue(key: string, overrides?: NodeJS.ProcessEnv) {
  for (const env of [overrides, process.env]) {
    if (!env) continue
    const name = process.platform === 'win32' ? Object.keys(env).find(k => k.toUpperCase() === key) : key
    if (name && env[name] !== undefined) return env[name]
  }
  return ''
}

/** Match the actual file before classifying it; a bare Windows command can resolve to a batch file. */
export async function resolvePrependExecutable(executable: string, cwd: string, overrides?: NodeJS.ProcessEnv) {
  const win = process.platform === 'win32'
  const extensions = win && !extname(executable)
    ? (environmentValue('PATHEXT', overrides) || '.COM;.EXE;.BAT;.CMD').split(';').filter(ext => /^\.[a-z\d]+$/i.test(ext))
    : ['']
  const explicit = isAbsolute(executable) || executable.includes('/') || (win && executable.includes('\\'))
  const bases = explicit ? [resolve(cwd, executable)] : environmentValue('PATH', overrides).split(delimiter)
    .map(dir => resolve(cwd, win ? dir.replace(/^"(.*)"$/, '$1') : dir, executable))
  for (const base of bases) {
    for (const ext of extensions) {
      const file = base + ext
      try {
        if (!(await stat(file)).isFile()) continue
        if (!win) await access(file, constants.X_OK)
        if (win && ![file, await realpath(file)].every(path => /\.(exe|com)$/i.test(path))) return undefined
        return file
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'EACCES') throw e
      }
    }
  }
  // Configuration error, not a reason to ask for a less restricted launch.
  throw Object.assign(new Error(`Prepend executable not found or not executable: ${executable}`), { code: 'ENOENT', path: executable })
}
