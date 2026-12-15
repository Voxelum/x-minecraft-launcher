import type { UserPluginEntry, UserPluginEvent, UserPluginHostBridge, UserPluginRendererSource } from '@xmcl/runtime-api'
import { contextBridge, ipcRenderer } from 'electron'

const pluginHost: UserPluginHostBridge = {
  list() {
    return ipcRenderer.invoke('user-plugin:list') as Promise<UserPluginEntry[]>
  },
  readRenderer(id: string) {
    return ipcRenderer.invoke('user-plugin:read-renderer', id) as Promise<UserPluginRendererSource | undefined>
  },
  reload() {
    return ipcRenderer.invoke('user-plugin:reload') as Promise<UserPluginEntry[]>
  },
  setEnabled(id: string, enabled: boolean) {
    return ipcRenderer.invoke('user-plugin:set-enabled', id, enabled) as Promise<UserPluginEntry[]>
  },
  openDirectory() {
    return ipcRenderer.invoke('user-plugin:open-directory') as Promise<void>
  },
  invoke(id: string, channel: string, ...payload: any[]) {
    return ipcRenderer.invoke('user-plugin:invoke', id, channel, ...payload) as Promise<any>
  },
  send(id: string, channel: string, ...payload: any[]) {
    return ipcRenderer.invoke('user-plugin:send', id, channel, ...payload) as Promise<void>
  },
  reportError(id: string, message: string) {
    return ipcRenderer.invoke('user-plugin:report-error', id, message) as Promise<void>
  },
  log(id: string, level: 'log' | 'warn' | 'error', message: string) {
    return ipcRenderer.invoke('user-plugin:log', id, level, message) as Promise<void>
  },
  onReload(listener: (entries: UserPluginEntry[]) => void) {
    const handler = (_event: unknown, entries: UserPluginEntry[]) => listener(entries)
    ipcRenderer.on('user-plugin:reload', handler)
    return () => ipcRenderer.removeListener('user-plugin:reload', handler)
  },
  onEvent(listener: (event: UserPluginEvent) => void) {
    const handler = (_event: unknown, event: UserPluginEvent) => listener(event)
    ipcRenderer.on('user-plugin:event', handler)
    return () => ipcRenderer.removeListener('user-plugin:event', handler)
  },
}

contextBridge.exposeInMainWorld('pluginHost', pluginHost)
