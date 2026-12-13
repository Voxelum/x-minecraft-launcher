export interface FileTreeNodeLike {
  path: string
  children?: FileTreeNodeLike[]
}

/**
 * Collect leaf file paths under `folderPath` from the currently visible (possibly filtered) tree.
 */
export function collectVisibleLeafPaths(nodes: FileTreeNodeLike[], folderPath: string): string[] {
  const prefix = `${folderPath}/`
  const targets: string[] = []
  const recurse = (list: FileTreeNodeLike[]) => {
    for (const node of list) {
      if (node.children) {
        recurse(node.children)
        continue
      }
      if (node.path.startsWith(prefix)) {
        targets.push(node.path)
      }
    }
  }
  recurse(nodes)
  return targets
}

/**
 * Toggle all visible leaf files under `folderPath`.
 * When `isFolderChecked` is true, removes ONLY the visible leaf files under `folderPath`
 * (preserving hidden files that don't match an active search filter).
 * When false, adds any visible leaf files under `folderPath` that aren't already selected.
 */
export function toggleFolderSelection(
  currentSelection: string[],
  visibleNodes: FileTreeNodeLike[],
  folderPath: string,
  isFolderChecked: boolean,
): string[] {
  const visibleLeaves = collectVisibleLeafPaths(visibleNodes, folderPath)
  if (isFolderChecked) {
    const toRemove = new Set(visibleLeaves)
    return currentSelection.filter((path) => !toRemove.has(path))
  }
  const existing = new Set(currentSelection)
  const toAdd = visibleLeaves.filter((path) => !existing.has(path))
  return [...currentSelection, ...toAdd]
}
