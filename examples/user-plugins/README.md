# XMCL user plugin development guide

[English](./README.md) | [简体中文](./README.zh-CN.md)

User plugins let you change the launcher with **plain JavaScript**. A plugin is
just a folder:

```text
plugins/
  my-plugin/
    plugin.json      # required manifest
    main.js          # optional: Electron main process
    renderer.js      # optional: launcher window
```

Both scripts are evaluated at runtime. There is **no compiler, bundler, template
compiler or restart** involved: edit the file, save, and the launcher reloads the
plugin. If the file is syntactically valid JavaScript, it runs.

This guide covers everything needed to build a plugin:

- [Quick start](#quick-start)
- [How plugins are loaded](#how-plugins-are-loaded)
- [Manifest reference](#manifest-reference)
- [Renderer plugins](#renderer-plugins)
- [Main-process plugins](#main-process-plugins)
- [Renderer ↔ main communication](#renderer--main-communication)
- [Development workflow](#development-workflow)
- [Examples](#examples)
- [Troubleshooting](#troubleshooting)
- [Security and distribution](#security-and-distribution)
- [Limitations](#limitations)

> **Security:** user plugins are local, trusted code. `main.js` runs in the
> Electron main process with full Node.js/Electron privileges. `renderer.js`
> runs inside the launcher window. Only install plugins you trust.

## Quick start

### 1. Find the plugin directory

| OS | Directory |
| --- | --- |
| Windows | `%APPDATA%\xmcl\plugins` |
| macOS | `~/Library/Application Support/xmcl/plugins` |
| Linux | `~/.config/xmcl/plugins` |

Create it if it does not exist. For development inside this repository you can
point the launcher at a checkout directory instead:

```bash
# PowerShell
$env:XMCL_USER_PLUGIN_DIR = "D:\my-plugins"
# bash
XMCL_USER_PLUGIN_DIR=/home/me/my-plugins
```

### 2. Create a plugin

Create `plugins/hello/plugin.json`:

```json
{
  "id": "hello",
  "name": "Hello",
  "version": "1.0.0",
  "apiVersion": 1,
  "renderer": "renderer.js"
}
```

Create `plugins/hello/renderer.js`:

```js
module.exports = {
  activate(ctx) {
    const { h } = ctx.vue

    ctx.ui.addToSlot('home.page.before', {
      render: () => h('div', {
        style: { margin: '12px', padding: '12px', borderRadius: '10px', background: 'rgba(255,255,255,.08)' },
      }, 'Hello from my first plugin!'),
    })
  },
}
```

### 3. Reload

Save the files. The launcher watches the plugin directory and reloads the
plugin automatically (about half a second after the last change). If it does
not appear, restart the launcher once.

You can also install [`plugin-manager`](./plugin-manager), which is itself a
user plugin and adds a "Plugins" page with **Reload all** and **Open folder**.

## How plugins are loaded

```text
<appData>/xmcl/plugins/<plugin-folder>/plugin.json
        │
        ├─ main.js      ──►  Electron main process (Node.js)
        │                    vm.compileFunction + require from the plugin folder
        │
        └─ renderer.js  ──►  launcher window (Vue runtime)
                             new Function + require('vue' | 'vue-router')
```

- Only folders containing `plugin.json` are treated as plugins. Other folders
  in the plugin directory are ignored.
- The main process scans the directory, validates the manifest, and runs
  `activate(ctx)` for every enabled plugin with a `main` entry.
- The renderer asks the main process for the list of enabled plugins and their
  `renderer.js` source, then evaluates each one and runs `activate(ctx)`.
- A plugin script is a **CommonJS module**. Use `module.exports = { ... }`.
  `import`/`export` statements are not supported (they are a syntax error in
  the wrapper). Use `require(...)` and `module.exports` instead.
- Each plugin is isolated: if one plugin throws, the others still load, and the
  error is shown in the plugin list.
- Reloading disposes the plugin's registrations (routes, slots, sidebar items,
  CSS, event listeners) and runs `activate` again.

## Manifest reference

`plugin.json`:

| Field | Required | Description |
| --- | --- | --- |
| `id` | no | Stable plugin id. Defaults to the folder name. Must match `/^[a-z0-9][a-z0-9._-]*$/i`. |
| `name` | no | Human-readable name. Defaults to the folder name. |
| `version` | no | Any string, e.g. `1.0.0`. Defaults to `0.0.0`. |
| `description` | no | Shown in the plugin manager. |
| `author` | no | Shown in the plugin manager. |
| `apiVersion` | no | Must be `1` when present. |
| `main` | no | Main-process entry file, relative to the plugin folder. |
| `renderer` | no | Renderer entry file, relative to the plugin folder. |

Rules:

- `main` and `renderer` must stay inside the plugin folder. Paths containing
  `..` that escape the folder are rejected.
- A missing entry file is reported as a plugin error.
- If two plugins use the same `id`, the second one is ignored and reported.
- A plugin folder is disabled by creating an empty `.disabled` file inside it.
  The plugin manager's **Disable** button does this for you.

## Renderer plugins

`renderer.js` runs in the launcher window. It has the launcher's Vue runtime,
router and service bridge available.

### Module shape

```js
module.exports = {
  activate(ctx) {
    // Called when the plugin is loaded / reloaded.
    // May return a cleanup function, or a Promise of one.
    return () => {
      // Optional extra cleanup. Registrations made through ctx.ui are already
      // removed automatically.
    }
  },
  deactivate() {
    // Called before the plugin is reloaded or the window closes.
  },
}
```

`activate` may be `async`. Errors thrown by `activate` are caught, reported in
the plugin list, and do not affect other plugins.

### `ctx` reference

```ts
interface RendererContext {
  id: string
  name: string
  version: string
  vue: typeof import('vue')
  router: import('vue-router').Router
  ui: { ... }
  services: { ... }
  plugins: { ... }
  ipc: { invoke(...): Promise<any> }
  send(channel: string, ...payload: any[]): void
  on(channel: string, listener: (...payload: any[]) => void): () => void
  storage: { get, set, remove }
  t(key: string, ...args: any[]): string
  log(...args: any[]): void
  logger: { log, warn, error }
}
```

#### `ctx.vue`

The launcher Vue runtime: `h`, `ref`, `reactive`, `computed`, `watch`,
`watchEffect`, `defineComponent`, `markRaw`, `nextTick`, `onMounted`,
`onUnmounted`, `toRef`, ... Use render functions instead of `.vue` files:

```js
const MyCard = ctx.vue.defineComponent({
  setup() {
    const count = ctx.vue.ref(0)
    return () => ctx.vue.h('button', {
      onClick: () => { count.value++ },
    }, `Clicked ${count.value} times`)
  },
})
```

#### `ctx.ui`

| Method | Description |
| --- | --- |
| `addToSlot(slot, component, options?)` | Render a component or render function in a launcher slot. Returns a disposer. |
| `addRoute(route)` | Add a Vue Router route. Returns a disposer that removes it. |
| `addSidebarItem({ title, icon, to?, onClick?, order? })` | Add a native-looking sidebar entry. Returns a disposer. |
| `addCss(css)` | Inject a stylesheet into the launcher window. Returns a disposer. |
| `currentRoute` | Reactive `ComputedRef` of the current route. |

`addToSlot` options: `id` (stable id) and `order` (lower renders first).

Available slots:

| Slot | Where it renders | Notes |
| --- | --- | --- |
| `app.overlay` | Inside the launcher root, after dialogs. | Good for fixed overlays, toasts, floating buttons. |
| `app.sidebar.bottom` | End of the classic or notch sidebar. | Vertical sidebar layouts only. |
| `home.page.before` | Above the instance page content. | Home, mods, resource packs, saves, ... |
| `home.page.after` | Below the instance page content. | Same pages. |

`addSidebarItem` works in classic vertical, classic horizontal and notch
sidebars. Example:

```js
ctx.ui.addSidebarItem({
  title: 'My Page',
  icon: 'widgets', // any Material icon name
  to: '/my-page',
  order: 100,
})

ctx.ui.addRoute({
  path: '/my-page',
  name: 'my-page',
  component: {
    render: () => ctx.vue.h('div', { style: { padding: '24px' } }, 'My page'),
  },
})
```

Component types accepted by `addToSlot`:

- a Vue component object (`{ render() { ... } }` or `{ setup() { ... } }`)
- a functional render function (`() => ctx.vue.h('div')`)
- a component created with `ctx.vue.defineComponent(...)`

#### `ctx.services`

The launcher is service-oriented. Plugins can call any registered service by
its service key string, without importing the launcher source.

```js
// Direct call
const env = await ctx.services.call('BaseService', 'getEnvironment')

// Proxy object (methods are called as-is)
const base = ctx.services.get('BaseService')
const settings = await base.getSettings()
await base.showItemInDirectory('/some/path')
```

Service keys and methods are defined in
[`xmcl-runtime-api/src/services`](../../xmcl-runtime-api/src/services). Common
keys include `BaseService`, `InstanceService`, `InstanceModsService`,
`LaunchService`, `UserService`, `JavaService`.

Events emitted by services can be subscribed with:

```js
const off = ctx.services.on('SomeService', 'some-event', (...args) => {
  ctx.logger.log('event', args)
})
// later
off()
```

#### `ctx.plugins`

| Method | Description |
| --- | --- |
| `list()` | List every installed plugin with its state. |
| `reload()` | Rescan the plugin directory and reload main-process plugins. |
| `setEnabled(id, enabled)` | Enable/disable a plugin. Writes/removes its `.disabled` marker. |
| `openDirectory()` | Open the user plugins directory in the system file manager. |

`list()` returns entries like:

```ts
{
  id, name, version, description, author,
  folder, enabled, hasMain, hasRenderer, loaded, error?
}
```

#### `ctx.ipc`

Request/response call into this plugin's `main.js`:

```js
const result = await ctx.ipc.invoke('read-file', 'notes.txt')
```

The channel is scoped to the calling plugin. It cannot call another plugin's
handlers.

#### `ctx.send` / `ctx.on`

Fire-and-forget messages from the renderer to the main process and back:

```js
// renderer
ctx.send('to-main', { hello: true })
ctx.on('from-main', (payload) => ctx.logger.log(payload))
```

#### `ctx.storage`

Plugin-scoped `localStorage` with JSON serialization:

```js
ctx.storage.set('theme', 'dark')
const theme = ctx.storage.get('theme', 'light')
ctx.storage.remove('theme')
```

#### `ctx.t`

Translate a launcher locale key:

```js
const title = ctx.t('setting.name', 2)
```

Use your own strings for plugin-specific UI text; the launcher does not
provide a locale file for plugins.

#### `ctx.logger`

```js
ctx.logger.log('hello')
ctx.logger.warn('careful')
ctx.logger.error(new Error('failed'))
```

Renderer logs go to the browser console and to the launcher log. The launcher
log location is shown in the launcher's log dialog.

## Main-process plugins

`main.js` runs in the Electron main process, with normal Node.js and Electron
privileges. It can use `require('fs')`, `require('path')`, `require('electron')`,
or any module resolvable from the plugin folder. The plugin can ship its own
`node_modules` directory.

### Module shape

```js
module.exports = {
  activate(ctx) {
    // May be async; may return a cleanup function.
  },
  deactivate() {
    // Called on reload / disable.
  },
}
```

### `ctx` reference

```ts
interface MainContext {
  id: string
  name: string
  version: string
  dir: string          // absolute plugin folder
  dataDir: string      // absolute per-plugin data folder
  app: {
    version: string
    platform: { os, arch, osRelease }
    appDataPath: string
    minecraftDataPath: string
  }
  log(...args: any[]): void
  logger: { log, warn, error }
  on(event: string, listener: (...args: any[]) => void): () => void
  once(event: string, listener: (...args: any[]) => void): () => void
  services: { call(service, method, ...payload): Promise<any> }
  ipc: { handle(channel, handler): () => void }
  send(channel: string, ...payload: any[]): void
  onMessage(handler: (channel: string, payload: any[]) => void): () => void
}
```

`ctx.app.platform.os` is `windows`, `osx` or `linux`.
`ctx.dataDir` is `<appData>/xmcl/plugin-data/<id>` and is created automatically.

### Launcher events

`ctx.on` / `ctx.once` subscribe to the launcher main-process event emitter. The
event list is defined in
[`xmcl-runtime/app/LauncherApp.ts`](../../xmcl-runtime/app/LauncherApp.ts), and
includes `app-booted`, `window-all-closed`, `root-migrated`, `service-call-end`,
`install-manifest`, `download-cdn`, `second-instance`, and others.

```js
ctx.on('app-booted', (manifest) => {
  ctx.logger.log(`booted ${manifest.name}`)
})
```

Always keep the returned unsubscribe function if you subscribe for a limited
time; the host removes listeners on reload anyway.

### Calling services

`ctx.services.call` uses the same service keys as the renderer, but executes in
the main process and returns the raw service result (not the serialized
renderer state object):

```js
const settings = await ctx.services.call('BaseService', 'getSettings')
ctx.logger.log(settings.locale)
```

### IPC handlers

```js
ctx.ipc.handle('ping', (value) => `pong: ${value}`)
```

The renderer calls it with `ctx.ipc.invoke('ping', 'hello')`. Registering the
same channel twice in one plugin replaces the handler; the returned function
removes it.

### Direct Electron / Node access

```js
const { app, BrowserWindow } = require('electron')
const { readFile, writeFile } = require('fs/promises')

module.exports = {
  async activate(ctx) {
    await writeFile(`${ctx.dataDir}/last-boot.txt`, new Date().toISOString())
    ctx.logger.log(`windows: ${BrowserWindow.getAllWindows().length}`)
  },
}
```

This is full trusted access. Do not run untrusted code.

## Renderer ↔ main communication

### Request / response

Renderer:

```js
const value = await ctx.ipc.invoke('read-config')
```

Main:

```js
ctx.ipc.handle('read-config', async () => {
  return JSON.parse(await readFile(`${ctx.dataDir}/config.json`, 'utf8'))
})
```

### Renderer → main event

Renderer:

```js
ctx.send('opened', { page: ctx.ui.currentRoute.value.path })
```

Main:

```js
ctx.onMessage((channel, payload) => {
  if (channel === 'opened') ctx.logger.log(payload[0])
})
```

### Main → renderer event

Main:

```js
ctx.send('status', { online: true })
```

Renderer:

```js
ctx.on('status', (status) => ctx.logger.log(status.online))
```

Both directions are fire-and-forget. Use `ipc.invoke` when you need a result.

## Development workflow

### Hot reload

- The main process watches the user plugins directory (including subfolders,
  up to a depth of 4).
- On any change, it debounces for about 0.5 seconds, disposes the loaded main
  plugins, rescans the directory, and activates the main scripts again.
- The renderer is notified with the new plugin list, disposes its loaded
  renderer plugins, and evaluates the new sources.
- A plugin's registrations are removed before `activate` runs again, so
  duplicate routes or sidebar entries do not pile up.

If a change does not apply, save again or restart the launcher. Some file
editors write files atomically (rename + replace); the watcher handles this,
but a very fast sequence of writes may need one extra save.

### Debugging renderer plugins

- Open the launcher's DevTools (development build) to see console output and
  debugger breakpoints.
- `ctx.logger` lines also appear in the launcher log.
- Plugin load errors (syntax errors, thrown `activate`, missing entry files)
  are shown in the plugin manager list and the launcher log.
- A render error inside a slot is caught by the slot and logged; it does not
  crash the launcher.

### Debugging main plugins

- `ctx.logger` writes to the launcher main log.
- Uncaught errors in `activate` are captured and shown in the plugin list.
- The plugin folder can be opened from the plugin manager or the
  `ctx.plugins.openDirectory()` API.

### Disable a plugin without deleting it

Create an empty `.disabled` file in the plugin folder, or use the plugin
manager's **Disable** button. Delete the file / press **Enable** to turn it
back on.

## Examples

Both examples are plain JavaScript and can be copied into the user plugins
directory as-is.

### [`home-banner`](./home-banner)

The smallest useful renderer-only plugin:

- registers one component in `home.page.before`
- keeps its own state (dismissed / visible)
- persists the dismissed flag with `ctx.storage`
- no main-process script, no build step

This is a good starting point when you only need UI logic.

### [`hello-xmcl`](./hello-xmcl)

- a home banner (`home.page.before`)
- a full page and route (`/hello-xmcl`)
- a sidebar entry
- injected CSS
- renderer ↔ main `ping` request/response
- a main-process `app-booted` listener

```js
// renderer.js (shortened)
module.exports = {
  activate(ctx) {
    ctx.ui.addToSlot('home.page.before', {
      render: () => ctx.vue.h('div', 'Hello from a user plugin'),
    })
    ctx.ui.addRoute({ path: '/hello-xmcl', name: 'hello-xmcl', component: HelloPage })
    ctx.ui.addSidebarItem({ title: 'Hello XMCL', icon: 'waving_hand', to: '/hello-xmcl' })
    ctx.ipc.invoke('ping', 'renderer').then((value) => ctx.logger.log(value))
  },
}
```

### [`plugin-manager`](./plugin-manager)

A plugin manager implemented as a user plugin:

- lists every installed plugin with its enabled/loaded/error state
- enable / disable
- reload all
- open the plugins folder
- its own route and sidebar entry

Install this one first if you want a UI for developing other plugins.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Plugin is not listed | The folder has no `plugin.json`, the manifest is invalid JSON, or the folder is not directly under the plugins directory. |
| Plugin is listed but `error` is set | Read the error: invalid JSON, missing `main`/`renderer` file, unsupported `apiVersion`, duplicate id, or a thrown load error. |
| Syntax error in `renderer.js` | The plugin list shows the syntax error. The wrapper only accepts CommonJS; do not use `import`/`export`. |
| Nothing appears on screen | Make sure the plugin is enabled, `activate` exports a function, and you registered a component in a slot or route. Check the console. |
| Sidebar item missing | `addSidebarItem` only renders after the plugin loads. In horizontal layouts, plugin items are rendered as toolbar buttons. |
| `ctx.services.call` fails | The service key or method name is wrong, or the service is unavailable before the launcher is ready. Check the launcher log. |
| `require('fs')` fails in `renderer.js` | Renderer plugins only get `vue` and `vue-router`. File access belongs in `main.js`; call it with `ctx.ipc.invoke`. |
| Changes do not appear | Wait for the watcher debounce, save again, or restart. If using `XMCL_USER_PLUGIN_DIR`, verify the path is absolute and readable. |
| Disable/reload fails | The plugin folder may be read-only (for example, `examples/` inside the repository). Copy the plugin into the user plugins directory first. |
| Main plugin loaded twice / duplicated | Reload disposes the previous instance; if you keep external state, guard against re-entry. |

## Security and distribution

- Plugins are local files and are fully trusted. There is no sandbox between a
  plugin and the launcher. Do not install plugins from untrusted sources.
- Remote plugin installation is intentionally not supported. Users copy or
  unzip a plugin folder into the plugins directory.
- A plugin is portable: zip the folder (including `plugin.json`, scripts and
  optional `node_modules`) and share the zip. There is no build output and no
  version-specific packaging step.
- A plugin can be disabled without deleting it via the `.disabled` marker.
- Treat plugin `main.js` like an Electron app extension: it can read/write
  files and start processes with the user's permissions.

## Limitations

- **No `.vue` single-file components** in renderer plugins. Use render
  functions (`ctx.vue.h`) or plain component objects.
- **No TypeScript compilation** and no JSX. Plain JavaScript only.
- **CommonJS only** in both scripts. `import`/`export` are syntax errors.
- A renderer plugin can only load in the main launcher window.
- Only the documented slots are rendered. Other parts of the UI are not
  individually patchable through a stable API yet; CSS and DOM access are
  available as an escape hatch but are not upgrade-stable.
- `apiVersion` is currently `1`. Future breaking changes will bump it; plugins
  with an unsupported version are reported and not loaded.
- Reloading a plugin does not preserve component state; it disposes and
  re-creates the plugin's UI.
