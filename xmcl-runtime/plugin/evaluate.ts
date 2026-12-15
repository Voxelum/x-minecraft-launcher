import { createRequire } from 'module'
import { compileFunction } from 'vm'

export interface UserPluginModule {
  activate?: (ctx: any) => any
  deactivate?: () => any
}

const MAX_SCRIPT_SIZE = 8 * 1024 * 1024

export function assertPluginScriptSize(size: number) {
  if (size > MAX_SCRIPT_SIZE) {
    throw new Error(`The plugin script is too large (${size} bytes, limit is ${MAX_SCRIPT_SIZE} bytes).`)
  }
}

export function normalizeUserPluginModule(exported: any): UserPluginModule {
  if (!exported || (typeof exported !== 'object' && typeof exported !== 'function')) {
    throw new Error('The plugin script must export an object with an optional "activate" function.')
  }
  const module = typeof exported === 'function'
    ? { activate: exported }
    : (exported.default && typeof exported.default === 'object' ? exported.default : exported)
  if (module.activate !== undefined && typeof module.activate !== 'function') {
    throw new Error('The plugin "activate" export must be a function.')
  }
  if (module.deactivate !== undefined && typeof module.deactivate !== 'function') {
    throw new Error('The plugin "deactivate" export must be a function.')
  }
  return module
}

/**
 * Evaluate a plain CommonJS plugin script in the current (main) process.
 *
 * User plugins are local and trusted code, exactly like an Electron app
 * extension. The wrapper still gives the plugin its own `module`, `exports`,
 * `require` resolved from its folder, and debug file name so error stacks
 * point at the plugin file.
 */
export function evaluateMainPlugin(code: string, filename: string, dir: string): UserPluginModule {
  assertPluginScriptSize(Buffer.byteLength(code, 'utf-8'))
  const module = { exports: {} as any }
  const pluginRequire = createRequire(filename)
  const fn = compileFunction(code, ['exports', 'require', 'module', '__filename', '__dirname'], {
    filename,
  })
  fn(module.exports, pluginRequire, module, filename, dir)
  return normalizeUserPluginModule(module.exports)
}
