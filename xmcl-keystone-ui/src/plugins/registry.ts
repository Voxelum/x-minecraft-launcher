import { markRaw, reactive } from 'vue'
import type { UserPluginRenderable, UserPluginSidebarItemOptions } from './types'

export interface UserPluginSlotEntry {
  id: string
  pluginId: string
  component: UserPluginRenderable
  order: number
}

export interface UserPluginSidebarEntry extends UserPluginSidebarItemOptions {
  id: string
  pluginId: string
  order: number
}

const slots = reactive<Record<string, UserPluginSlotEntry[]>>({})
const sidebarItems = reactive<UserPluginSidebarEntry[]>([])
const styleElements = new Map<string, HTMLStyleElement>()
let sequence = 0

function nextId(pluginId: string, prefix: string) {
  sequence += 1
  return `${pluginId}:${prefix}:${sequence}`
}

export function listSlotEntries(slot: string): UserPluginSlotEntry[] {
  return (slots[slot] ?? []).slice().sort((a, b) => a.order - b.order)
}

export function addSlotEntry(
  pluginId: string,
  slot: string,
  component: UserPluginRenderable,
  options: { id?: string; order?: number } = {},
) {
  const id = options.id ? `${pluginId}:${options.id}` : nextId(pluginId, 'slot')
  const entry: UserPluginSlotEntry = {
    id,
    pluginId,
    component: markRaw(component as object) as UserPluginRenderable,
    order: options.order ?? 0,
  }
  if (!slots[slot]) slots[slot] = []
  slots[slot].push(entry)
  return () => removeSlotEntry(pluginId, id)
}

function removeSlotEntry(pluginId: string, id: string) {
  for (const [slot, entries] of Object.entries(slots)) {
    const index = entries.findIndex((entry) => entry.id === id && entry.pluginId === pluginId)
    if (index !== -1) {
      entries.splice(index, 1)
      if (entries.length === 0) delete slots[slot]
      return
    }
  }
}

export function listSidebarItems(): UserPluginSidebarEntry[] {
  return sidebarItems.slice().sort((a, b) => a.order - b.order)
}

export function addSidebarItem(pluginId: string, item: UserPluginSidebarItemOptions) {
  if (!item || typeof item.title !== 'string' || !item.title) {
    throw new Error('The sidebar item requires a non-empty title.')
  }
  const id = item.id ? `${pluginId}:${item.id}` : nextId(pluginId, 'sidebar')
  sidebarItems.push(markRaw({ ...item, id, pluginId, order: item.order ?? 0 }))
  return () => {
    const index = sidebarItems.findIndex((entry) => entry.id === id && entry.pluginId === pluginId)
    if (index !== -1) sidebarItems.splice(index, 1)
  }
}

export function addStyle(pluginId: string, css: string) {
  if (typeof document === 'undefined') return () => { }
  const id = nextId(pluginId, 'style')
  const element = document.createElement('style')
  element.dataset.userPlugin = pluginId
  element.dataset.userPluginStyle = id
  element.textContent = css
  document.head.appendChild(element)
  styleElements.set(id, element)
  return () => {
    element.remove()
    styleElements.delete(id)
  }
}

/**
 * Remove every registration owned by a plugin. Called when a renderer plugin
 * is reloaded or fails to load.
 */
export function clearPluginRegistrations(pluginId: string) {
  for (const [slot, entries] of Object.entries(slots)) {
    const remaining = entries.filter((entry) => entry.pluginId !== pluginId)
    if (remaining.length === 0) {
      delete slots[slot]
    } else if (remaining.length !== entries.length) {
      slots[slot] = remaining
    }
  }
  for (let i = sidebarItems.length - 1; i >= 0; i--) {
    if (sidebarItems[i].pluginId === pluginId) sidebarItems.splice(i, 1)
  }
  for (const [id, element] of styleElements) {
    if (element.dataset.userPlugin === pluginId) {
      element.remove()
      styleElements.delete(id)
    }
  }
}

export function resetPluginRegistrations() {
  for (const key of Object.keys(slots)) delete slots[key]
  sidebarItems.splice(0, sidebarItems.length)
  for (const [id, element] of styleElements) {
    element.remove()
    styleElements.delete(id)
  }
  sequence = 0
}
