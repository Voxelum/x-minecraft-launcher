# XMCL 用户插件开发指南

[English](./README.md) | 简体中文

用户插件让你用**纯 JavaScript** 改造启动器。一个插件就是一个文件夹：

```text
plugins/
  my-plugin/
    plugin.json      # 必需：插件清单
    main.js          # 可选：Electron 主进程脚本
    renderer.js      # 可选：启动器窗口脚本
```

两个脚本都在运行时直接求值。**不需要编译器、打包器、模板编译器，也不用重启**：改完文件保存，启动器会自动重载插件。只要语法是合法的 JavaScript，就能运行。

本文覆盖插件开发需要的全部内容：

- [快速开始](#快速开始)
- [插件如何加载](#插件如何加载)
- [plugin.json 清单](#pluginjson-清单)
- [渲染进程插件](#渲染进程插件)
- [主进程插件](#主进程插件)
- [渲染进程与主进程通信](#渲染进程与主进程通信)
- [开发流程](#开发流程)
- [示例插件](#示例插件)
- [常见问题](#常见问题)
- [安全与分发](#安全与分发)
- [限制](#限制)

> **安全提示：** 用户插件是本地代码，启动器完全信任它。`main.js` 运行在 Electron 主进程里，拥有完整的 Node.js/Electron 权限；`renderer.js` 运行在启动器窗口中。只安装你信任的插件。

## 快速开始

### 1. 找到插件目录

| 系统 | 目录 |
| --- | --- |
| Windows | `%APPDATA%\xmcl\plugins` |
| macOS | `~/Library/Application Support/xmcl/plugins` |
| Linux | `~/.config/xmcl/plugins` |

目录不存在就自己创建。如果要在本仓库里开发插件，也可以让启动器指向你的开发目录：

```powershell
# PowerShell
$env:XMCL_USER_PLUGIN_DIR = "D:\my-plugins"
```

```bash
# bash
XMCL_USER_PLUGIN_DIR=/home/me/my-plugins
```

### 2. 创建插件

创建 `plugins/hello/plugin.json`：

```json
{
  "id": "hello",
  "name": "Hello",
  "version": "1.0.0",
  "apiVersion": 1,
  "renderer": "renderer.js"
}
```

创建 `plugins/hello/renderer.js`：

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

### 3. 重载

保存文件。启动器会监听插件目录，在最后一次修改约 0.5 秒后自动重载插件。如果界面没有出现，重启一次启动器即可。

你也可以安装 [`plugin-manager`](./plugin-manager)。它本身就是一个用户插件，会添加一个「Plugins」页面，里面有 **Reload all**（全部重载）和 **Open folder**（打开目录）。

## 插件如何加载

```text
<appData>/xmcl/plugins/<插件文件夹>/plugin.json
        │
        ├─ main.js      ──►  Electron 主进程（Node.js）
        │                    vm.compileFunction + 从插件目录解析 require
        │
        └─ renderer.js  ──►  启动器窗口（Vue 运行时）
                             new Function + require('vue' | 'vue-router')
```

- 只有包含 `plugin.json` 的文件夹才会被当作插件，插件目录里的其他文件夹会被忽略。
- 主进程扫描目录、校验清单，然后对每个已启用且声明了 `main` 的插件执行 `activate(ctx)`。
- 渲染进程向主进程请求已启用插件列表和每个插件的 `renderer.js` 源码，然后逐个求值并执行 `activate(ctx)`。
- 插件脚本是 **CommonJS 模块**，使用 `module.exports = { ... }`。包装器不支持 `import`/`export` 语句（写了会直接语法报错），请使用 `require(...)` 和 `module.exports`。
- 插件之间相互隔离：某个插件抛错不会影响其他插件，错误会显示在插件列表里。
- 重载时会先清理插件的注册（路由、插槽、侧边栏项、CSS、事件监听），再重新执行 `activate`。

## plugin.json 清单

`plugin.json` 字段：

| 字段 | 是否必需 | 说明 |
| --- | --- | --- |
| `id` | 否 | 稳定的插件 id，默认取文件夹名。必须匹配 `/^[a-z0-9][a-z0-9._-]*$/i`。 |
| `name` | 否 | 显示名称，默认取文件夹名。 |
| `version` | 否 | 任意字符串，例如 `1.0.0`，默认 `0.0.0`。 |
| `description` | 否 | 插件管理器里显示的描述。 |
| `author` | 否 | 插件管理器里显示的作者。 |
| `apiVersion` | 否 | 如果填写，必须为 `1`。 |
| `main` | 否 | 主进程入口文件，相对于插件文件夹。 |
| `renderer` | 否 | 渲染进程入口文件，相对于插件文件夹。 |

规则：

- `main` 和 `renderer` 必须位于插件文件夹内部；包含 `..` 跳出文件夹的路径会被拒绝。
- 声明了入口文件但文件不存在，会记录为插件错误。
- 两个插件使用相同 `id` 时，后一个会被忽略并报错。
- 在插件文件夹里创建空文件 `.disabled` 即可禁用插件；插件管理器的 **Disable** 按钮就是做这件事。

## 渲染进程插件

`renderer.js` 运行在启动器窗口里，可以直接使用启动器的 Vue 运行时、路由和服务桥。

### 模块结构

```js
module.exports = {
  activate(ctx) {
    // 插件加载 / 重载时调用。
    // 可以返回一个清理函数，或者返回 Promise<清理函数>。
    return () => {
      // 可选的额外清理逻辑。
      // 通过 ctx.ui 注册的路由、插槽、侧边栏项、CSS 会自动清理。
    }
  },
  deactivate() {
    // 插件重载前或窗口关闭前调用。
  },
}
```

`activate` 可以是 `async`。`activate` 抛出的错误会被捕获、显示在插件列表中，不会影响其他插件。

### `ctx` 参考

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

启动器使用的 Vue 运行时：`h`、`ref`、`reactive`、`computed`、`watch`、`watchEffect`、`defineComponent`、`markRaw`、`nextTick`、`onMounted`、`onUnmounted`、`toRef` 等。插件不能直接用 `.vue` 单文件组件，请使用渲染函数：

```js
const MyCard = ctx.vue.defineComponent({
  setup() {
    const count = ctx.vue.ref(0)
    return () => ctx.vue.h('button', {
      onClick: () => { count.value++ },
    }, `点击了 ${count.value} 次`)
  },
})
```

#### `ctx.ui`

| 方法 | 说明 |
| --- | --- |
| `addToSlot(slot, component, options?)` | 把组件或渲染函数放进启动器的插槽，返回移除函数。 |
| `addRoute(route)` | 添加 Vue Router 路由，返回移除函数。 |
| `addSidebarItem({ title, icon, to?, onClick?, order? })` | 添加一个外观与启动器原生一致的侧边栏项，返回移除函数。 |
| `addCss(css)` | 向启动器窗口注入样式，返回移除函数。 |
| `currentRoute` | 当前路由的响应式 `ComputedRef`。 |

`addToSlot` 的 `options`：`id`（稳定 id）、`order`（值越小越靠前）。

可用插槽：

| 插槽 | 渲染位置 | 说明 |
| --- | --- | --- |
| `app.overlay` | 启动器根节点内、所有弹窗之后 | 适合固定覆盖层、Toast、悬浮按钮。 |
| `app.sidebar.bottom` | 经典或 Notch 侧边栏底部 | 仅竖向侧边栏布局。 |
| `home.page.before` | 实例页面内容上方 | 首页、模组、资源包、存档等页面。 |
| `home.page.after` | 实例页面内容下方 | 同上。 |

`addSidebarItem` 在经典竖向、经典横向和 Notch 侧边栏中都能显示。示例：

```js
ctx.ui.addSidebarItem({
  title: '我的页面',
  icon: 'widgets', // 任意 Material 图标名
  to: '/my-page',
  order: 100,
})

ctx.ui.addRoute({
  path: '/my-page',
  name: 'my-page',
  component: {
    render: () => ctx.vue.h('div', { style: { padding: '24px' } }, '我的页面'),
  },
})
```

`addToSlot` 接受以下类型：

- Vue 组件对象（`{ render() { ... } }` 或 `{ setup() { ... } }`）
- 函数式渲染函数（`() => ctx.vue.h('div')`）
- `ctx.vue.defineComponent(...)` 创建的组件

#### `ctx.services`

启动器是面向服务的架构（Service 架构）。插件可以通过服务 key 字符串调用任何已注册的服务，不需要 import 启动器源码。

```js
// 直接调用
const env = await ctx.services.call('BaseService', 'getEnvironment')

// 代理对象：方法名直接调用
const base = ctx.services.get('BaseService')
const settings = await base.getSettings()
await base.showItemInDirectory('/some/path')
```

服务 key 和方法定义在 [`xmcl-runtime-api/src/services`](../../xmcl-runtime-api/src/services)。常用 key 有 `BaseService`、`InstanceService`、`InstanceModsService`、`LaunchService`、`UserService`、`JavaService`。

订阅 Service 事件：

```js
const off = ctx.services.on('SomeService', 'some-event', (...args) => {
  ctx.logger.log('event', args)
})
// 之后可以取消订阅
off()
```

#### `ctx.plugins`

| 方法 | 说明 |
| --- | --- |
| `list()` | 列出所有已安装插件及其状态。 |
| `reload()` | 重新扫描插件目录并重载主进程插件。 |
| `setEnabled(id, enabled)` | 启用/禁用插件，会写入或删除 `.disabled` 标记。 |
| `openDirectory()` | 用系统文件管理器打开用户插件目录。 |

`list()` 返回的条目大致如下：

```ts
{
  id, name, version, description, author,
  folder, enabled, hasMain, hasRenderer, loaded, error?
}
```

#### `ctx.ipc`

向本插件的 `main.js` 发起请求并等待结果：

```js
const result = await ctx.ipc.invoke('read-file', 'notes.txt')
```

通道只属于当前插件，不能调用其他插件的 handler。

#### `ctx.send` / `ctx.on`

渲染进程与主进程之间的单向消息：

```js
// 渲染进程
ctx.send('to-main', { hello: true })
ctx.on('from-main', (payload) => ctx.logger.log(payload))
```

#### `ctx.storage`

插件私有的 `localStorage`，自动做 JSON 序列化：

```js
ctx.storage.set('theme', 'dark')
const theme = ctx.storage.get('theme', 'light')
ctx.storage.remove('theme')
```

#### `ctx.t`

翻译启动器的语言 key：

```js
const title = ctx.t('setting.name', 2)
```

插件自己的界面文案请自行处理；启动器不会为插件提供语言文件。

#### `ctx.logger`

```js
ctx.logger.log('hello')
ctx.logger.warn('careful')
ctx.logger.error(new Error('failed'))
```

渲染进程日志会同时输出到浏览器控制台和启动器日志。启动器日志可在启动器的日志弹窗中查看。

## 主进程插件

`main.js` 运行在 Electron 主进程，拥有正常的 Node.js 和 Electron 权限。可以 `require('fs')`、`require('path')`、`require('electron')`，也可以 require 从插件目录能解析到的任何模块。插件可以自带 `node_modules` 目录。

### 模块结构

```js
module.exports = {
  activate(ctx) {
    // 可以是 async；可以返回清理函数。
  },
  deactivate() {
    // 重载 / 禁用时调用。
  },
}
```

### `ctx` 参考

```ts
interface MainContext {
  id: string
  name: string
  version: string
  dir: string          // 插件文件夹绝对路径
  dataDir: string      // 插件私有数据目录绝对路径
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

`ctx.app.platform.os` 的值为 `windows`、`osx` 或 `linux`。
`ctx.dataDir` 位于 `<appData>/xmcl/plugin-data/<id>`，启动器会自动创建。

### 启动器事件

`ctx.on` / `ctx.once` 订阅启动器主进程事件。事件列表定义在 [`xmcl-runtime/app/LauncherApp.ts`](../../xmcl-runtime/app/LauncherApp.ts)，包括 `app-booted`、`window-all-closed`、`root-migrated`、`service-call-end`、`install-manifest`、`download-cdn`、`second-instance` 等。

```js
ctx.on('app-booted', (manifest) => {
  ctx.logger.log(`booted ${manifest.name}`)
})
```

如果只是临时订阅，记得保存返回的取消函数；插件重载时宿主也会自动清理监听。

### 调用 Service

`ctx.services.call` 使用与渲染进程相同的服务 key，但在主进程执行，返回的是原始 Service 结果（不是渲染进程序列化后的状态对象）：

```js
const settings = await ctx.services.call('BaseService', 'getSettings')
ctx.logger.log(settings.locale)
```

### IPC handler

```js
ctx.ipc.handle('ping', (value) => `pong: ${value}`)
```

渲染进程这样调用：`ctx.ipc.invoke('ping', 'hello')`。同一个插件重复注册同名通道会覆盖旧 handler；返回的函数可以移除它。

### 直接使用 Electron / Node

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

这是完全受信任的权限，不要运行不受信任的代码。

## 渲染进程与主进程通信

### 请求 / 响应

渲染进程：

```js
const value = await ctx.ipc.invoke('read-config')
```

主进程：

```js
ctx.ipc.handle('read-config', async () => {
  return JSON.parse(await readFile(`${ctx.dataDir}/config.json`, 'utf8'))
})
```

### 渲染进程 → 主进程事件

渲染进程：

```js
ctx.send('opened', { page: ctx.ui.currentRoute.value.path })
```

主进程：

```js
ctx.onMessage((channel, payload) => {
  if (channel === 'opened') ctx.logger.log(payload[0])
})
```

### 主进程 → 渲染进程事件

主进程：

```js
ctx.send('status', { online: true })
```

渲染进程：

```js
ctx.on('status', (status) => ctx.logger.log(status.online))
```

两个方向都是单向消息。需要返回值时请用 `ipc.invoke`。

## 开发流程

### 热重载

- 主进程监听用户插件目录（包含子目录，最多 4 层）。
- 任意文件变化后，等待约 0.5 秒，销毁已加载的主进程插件，重新扫描目录，再执行主进程脚本的 `activate`。
- 渲染进程收到新的插件列表后，销毁已加载的渲染进程插件，重新求值新源码。
- 执行 `activate` 前会先清理插件之前注册的内容，因此重复路由、重复侧边栏项不会堆积。

如果修改没有生效，再保存一次或重启启动器。部分编辑器使用「写临时文件 + 重命名」的方式保存，监听器能够处理，但极快的连续写入可能需要多保存一次。

### 调试渲染进程插件

- 使用开发版启动器的 DevTools 查看控制台输出和断点。
- `ctx.logger` 的输出也会进入启动器日志。
- 插件加载错误（语法错误、`activate` 抛出异常、入口文件缺失）会显示在插件管理器和启动器日志中。
- 插槽内组件渲染出错会被插槽捕获并记录，不会导致启动器崩溃。

### 调试主进程插件

- `ctx.logger` 写入启动器主进程日志。
- `activate` 中未捕获的异常会被捕获并显示在插件列表。
- 可以通过插件管理器或 `ctx.plugins.openDirectory()` 打开插件目录。

### 不删除插件的前提下禁用插件

在插件文件夹里创建空文件 `.disabled`，或使用插件管理器的 **Disable** 按钮。删除该文件或点击 **Enable** 即可恢复。

## 示例插件

两个示例都是纯 JavaScript，可以直接复制到用户插件目录使用。

### [`home-banner`](./home-banner)

最小的纯渲染进程插件：

- 在 `home.page.before` 插槽注册一个组件
- 组件内部有自己的状态（显示 / 已关闭）
- 用 `ctx.storage` 持久化「已关闭」标记
- 没有主进程脚本，也不需要构建

如果你只需要 UI 逻辑，可以从这个插件开始。

### [`hello-xmcl`](./hello-xmcl)

- 首页横幅（`home.page.before`）
- 完整页面与路由（`/hello-xmcl`）
- 侧边栏入口
- 注入 CSS
- 渲染进程 ↔ 主进程的 `ping` 请求/响应
- 主进程 `app-booted` 事件监听

```js
// renderer.js（节选）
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

用用户插件实现的插件管理器：

- 列出所有已安装插件，显示启用/加载/错误状态
- 启用 / 禁用
- 全部重载
- 打开插件目录
- 自带路由和侧边栏入口

如果你要开发其他插件，建议先安装它，用界面来管理插件。

## 常见问题

| 现象 | 可能原因 / 解决方式 |
| --- | --- |
| 插件没有出现在列表里 | 文件夹里没有 `plugin.json`、清单 JSON 格式错误，或者文件夹不在插件目录的第一层。 |
| 插件在列表里但 `error` 有值 | 根据错误信息排查：JSON 非法、`main`/`renderer` 文件缺失、`apiVersion` 不支持、id 重复，或加载时抛错。 |
| `renderer.js` 语法错误 | 插件列表会显示语法错误。包装器只接受 CommonJS，不要使用 `import`/`export`。 |
| 界面上什么都没有 | 确认插件已启用、导出了 `activate` 函数，并且确实往插槽或路由里注册了内容。查看控制台。 |
| 侧边栏项没有出现 | `addSidebarItem` 要等插件加载完成后才渲染；横向布局中插件项会显示为工具栏按钮。 |
| `ctx.services.call` 失败 | 服务 key 或方法名写错，或者启动器还没就绪。查看启动器日志。 |
| `renderer.js` 里 `require('fs')` 失败 | 渲染进程插件只能 require `vue` 和 `vue-router`。文件访问放到 `main.js`，通过 `ctx.ipc.invoke` 调用。 |
| 修改没有生效 | 等待防抖、再保存一次或重启。使用 `XMCL_USER_PLUGIN_DIR` 时确认路径可读且为绝对路径。 |
| 禁用/重载失败 | 插件目录可能是只读的（例如仓库里的 `examples/`）。先把插件复制到用户插件目录。 |
| 主进程插件被加载两次 / 状态重复 | 重载会销毁旧实例；如果插件持有外部状态，请自行做重入保护。 |

## 安全与分发

- 插件是本地文件，启动器完全信任它，没有沙箱隔离。不要安装来源不可信的插件。
- 有意不支持远程安装插件。用户需要把插件文件夹复制或解压到插件目录。
- 插件是便携的：把文件夹（`plugin.json`、脚本、可选的 `node_modules`）打成 zip 分享即可，没有构建产物，也不需要按版本打包。
- 可以通过 `.disabled` 标记在不删除插件的情况下禁用它。
- 把 `main.js` 当作 Electron 应用扩展看待：它可以用用户的权限读写文件、启动进程。

## 限制

- **渲染进程插件不能用 `.vue` 单文件组件**。请使用渲染函数（`ctx.vue.h`）或普通组件对象。
- **不能使用 TypeScript 编译和 JSX**，只支持纯 JavaScript。
- 两个脚本都**只支持 CommonJS**，`import`/`export` 会直接语法报错。
- 渲染进程插件只在启动器主窗口加载。
- 目前只渲染文档中列出的插槽。其他 UI 区域还没有稳定的逐项修改 API；可以临时用 CSS / DOM 操作作为兜底，但不保证跨版本稳定。
- `apiVersion` 当前为 `1`。未来有破坏性变更时会升级版本号；不支持的版本会被标记并拒绝加载。
- 重载插件不会保留组件状态，插件的 UI 会被销毁并重建。
