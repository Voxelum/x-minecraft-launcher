type Pack = { fileName: string }
export type PackAction = 'enable' | 'disable' | -1 | 1

export function packRows<T extends Pack>(ids: string[], files: T[]) {
  const index = new Map(files.map(file => [file.fileName, file]))
  const slots = new Map<string, number>()
  const enabled: T[] = []
  // Display highest priority first, leaving unknown and built-in slots untouched.
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]
    if (['vanilla', 'fabric', 'mod_resources'].includes(id)) continue
    const name = id.replace(/^file\//, '')
    const file = index.get(name)
    if (!file || slots.has(name)) continue
    slots.set(name, i)
    enabled.push(file)
  }
  return { enabled, slots, disabled: files.filter(file => !slots.has(file.fileName)) }
}

type Options = {
  getGameOptions(path: string): Promise<{ resourcePacks?: string[] }>
  editGameSetting(options: { instancePath: string; resourcePacks: string[] }): Promise<void>
}

// The drawer is destroyed on close. In-flight edits must still order the next drawer's writes.
const pendingByPath = new Map<string, Promise<void>>()

export function createPackWriter(service: Options, report: (error: unknown) => void) {
  return (instancePath: string, files: Pack[], name: string, action: PackAction) => {
    // The options watcher can lag a successful write. Re-read inside the queue.
    const previous = pendingByPath.get(instancePath) ?? Promise.resolve()
    const pending = previous.then(async () => {
      const { resourcePacks = [] } = await service.getGameOptions(instancePath)
      if (!Array.isArray(resourcePacks)) throw new TypeError('resourcePacks')
      const ids = [...resourcePacks]
      const { slots, enabled } = packRows(ids, files)
      const from = slots.get(name)
      if (action === 'enable') {
        if (from !== undefined) return
        ids.push(`file/${name}`)
      } else if (from === undefined) {
        return
      } else if (action === 'disable') {
        ids.splice(from, 1)
      } else {
        const neighbor = enabled[enabled.findIndex(file => file.fileName === name) + action]
        if (!neighbor) return
        const to = slots.get(neighbor.fileName)!
        ;[ids[from], ids[to]] = [ids[to], ids[from]]
      }
      await service.editGameSetting({ instancePath, resourcePacks: ids })
    }).catch(report).finally(() => {
      if (pendingByPath.get(instancePath) === pending) pendingByPath.delete(instancePath)
    })
    pendingByPath.set(instancePath, pending)
    return pending
  }
}
