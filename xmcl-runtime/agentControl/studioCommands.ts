import {
  decodePng,
  resolveTextureVariable,
  textureToSymbolGrid,
  validateMcJavaModel,
  type McJavaModel,
  type ModelEditOp,
  type PixelOp,
  type SkinPaintTarget,
} from '@xmcl/model-studio'
import { BlueprintFormat, getBlockCount, getMaterialList } from '@xmcl/schematic'
import {
  agentError,
  failure,
  success,
  type AgentImagePreviewPresentation,
  type AgentUiRenderPreviewPayload,
  type AgentUiRenderPreviewResult,
  type BlueprintCustomModelDefinition,
  type CommandResult,
  type InstanceId,
} from '@xmcl/runtime-api'
import { ensureDir, readFile, writeFile } from 'fs-extra'
import { dirname, isAbsolute, join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { BlueprintStudioStore } from './blueprintStudioStore'
import { DatapackStudioStore } from './datapackStudioStore'
import { readInstanceAsset, searchInstanceAssets } from './mcAssets'
import { ModelStudioStore } from './modelStudioStore'
import type { AgentCommand, ControlDeps } from './registry'
import {
  blueprintEditSchema,
  blueprintExportSchema,
  blueprintProjectSchema,
  blueprintRenderSchema,
  blueprintRunScriptSchema,
  datapackExportSchema,
  datapackFileSchema,
  datapackProjectSchema,
  datapackScaffoldSchema,
  mcAssetsReadSchema,
  mcAssetsSearchSchema,
  modelEditSchema,
  modelExportSchema,
  modelProjectSchema,
  modelRenderSchema,
  modelTextureSchema,
  parseInput,
  skinEditSchema,
  skinLayerSchema,
  skinProjectSchema,
  skinRenderSchema,
  skinSaveSchema,
} from './schemas'
import { SkinStudioStore } from './skinStudioStore'

export interface StudioToolImageAttachment {
  mimeType: 'image/png'
  data: string
  label: string
  width?: number
  height?: number
}

/**
 * Shape returned inside `CommandResult.data` when a studio command produces visual output
 * for both the multimodal LLM and the chat preview card.
 */
export interface StudioVisualToolData {
  [key: string]: unknown
  __images?: StudioToolImageAttachment[]
  presentation?: AgentImagePreviewPresentation
}

export type RenderModelPreviewFn = (
  payload: AgentUiRenderPreviewPayload,
  signal?: AbortSignal,
) => Promise<AgentUiRenderPreviewResult>

async function resolveBlueprintCustomModels(options: {
  modelStore: ModelStudioStore
  palette: Array<{ name: string; properties?: Record<string, string> }>
  customPlacements: Array<{ modelId: string }>
  explicitMap?: Record<string, string>
}): Promise<Record<string, BlueprintCustomModelDefinition>> {
  const result: Record<string, BlueprintCustomModelDefinition> = {}
  const neededKeys = new Set<string>()
  for (const p of options.customPlacements) neededKeys.add(p.modelId)
  if (options.explicitMap) {
    for (const key of Object.keys(options.explicitMap)) neededKeys.add(key)
  }
  // Also auto-match any non-vanilla palette block names against Model Studio projects
  for (const state of options.palette) {
    if (state.name && !state.name.startsWith('minecraft:')) {
      neededKeys.add(state.name)
    }
  }
  if (neededKeys.size === 0) return result

  const summaries = await options.modelStore.list().catch(() => [])
  const byAlias = new Map<string, string>()
  for (const s of summaries) {
    byAlias.set(s.id, s.id)
    const leaf = s.modelPath.replace(/^(?:item|block)\//, '')
    byAlias.set(`${s.namespace}:${leaf}`, s.id)
    byAlias.set(`${s.namespace}:${s.modelPath}`, s.id)
    if (s.modelPath.startsWith('block/')) {
      byAlias.set(`${s.namespace}:${s.modelPath.slice('block/'.length)}`, s.id)
    }
  }

  const loadedByProjectId = new Map<string, BlueprintCustomModelDefinition>()
  const loadModelDef = async (projectId: string): Promise<BlueprintCustomModelDefinition | undefined> => {
    const cached = loadedByProjectId.get(projectId)
    if (cached) return cached
    try {
      const payload = await options.modelStore.getRenderPayload(projectId)
      const def: BlueprintCustomModelDefinition = {
        model: payload.project.model as unknown as Record<string, unknown>,
        textures: payload.textureDataUrls,
      }
      loadedByProjectId.set(projectId, def)
      return def
    } catch {
      return undefined
    }
  }

  for (const key of neededKeys) {
    const projectId = options.explicitMap?.[key] ?? byAlias.get(key)
    if (!projectId) continue
    const def = await loadModelDef(projectId)
    if (def) result[key] = def
  }
  return result
}

const storeCache = new Map<string, ModelStudioStore>()
const blueprintStoreCache = new Map<string, BlueprintStudioStore>()
const datapackStoreCache = new Map<string, DatapackStudioStore>()
const skinStoreCache = new Map<string, SkinStudioStore>()

export function getModelStudioStore(changesRoot: string): ModelStudioStore {
  const dir = join(dirname(changesRoot), 'model-studio')
  let store = storeCache.get(dir)
  if (!store) {
    store = new ModelStudioStore(dir)
    storeCache.set(dir, store)
  }
  return store
}

export function getBlueprintStudioStore(changesRoot: string): BlueprintStudioStore {
  const dir = join(dirname(changesRoot), 'blueprint-studio')
  let store = blueprintStoreCache.get(dir)
  if (!store) {
    store = new BlueprintStudioStore(dir)
    blueprintStoreCache.set(dir, store)
  }
  return store
}

export function getDatapackStudioStore(changesRoot: string): DatapackStudioStore {
  const dir = join(dirname(changesRoot), 'datapack-studio')
  let store = datapackStoreCache.get(dir)
  if (!store) {
    store = new DatapackStudioStore(dir)
    datapackStoreCache.set(dir, store)
  }
  return store
}

export function getSkinStudioStore(changesRoot: string): SkinStudioStore {
  const dir = join(dirname(changesRoot), 'skin-studio')
  let store = skinStoreCache.get(dir)
  if (!store) {
    store = new SkinStudioStore(dir)
    skinStoreCache.set(dir, store)
  }
  return store
}

async function readSkinSourceBytes(source: string): Promise<Uint8Array> {
  if (source.startsWith('data:')) {
    const comma = source.indexOf(',')
    if (comma < 0) throw new Error('Invalid data URL for skin image.')
    return new Uint8Array(Buffer.from(source.slice(comma + 1), 'base64'))
  }
  if (source.startsWith('file:')) {
    return new Uint8Array(await readFile(fileURLToPath(source)))
  }
  if (source.startsWith('http://') || source.startsWith('https://')) {
    const parsed = new URL(source)
    if (parsed.host === 'launcher' && parsed.pathname === '/media') {
      const localPath = parsed.searchParams.get('path')
      if (!localPath) throw new Error('Skin media URL is missing local path.')
      return new Uint8Array(await readFile(localPath))
    }
    const resp = await fetch(source)
    if (!resp.ok) throw new Error(`Failed to download skin image (${resp.status}): ${source}`)
    return new Uint8Array(await resp.arrayBuffer())
  }
  return new Uint8Array(await readFile(source))
}

async function resolveInstanceContext(deps: ControlDeps, rawInstanceId?: string): Promise<{
  instanceId: InstanceId
  instancePath: string
  gameDataPath: string
  minecraftVersion?: string
} | CommandResult<never>> {
  const gameDataPath = deps.port.gameDataPath?.()
  const instances = await deps.port.listInstances()
  const target = rawInstanceId
    ? instances.find(i => i.id === rawInstanceId || i.name === rawInstanceId)
    : instances[0]
  const instanceId = (target?.id ?? rawInstanceId) as InstanceId | undefined
  if (!instanceId) {
    return failure(agentError('not_found', 'No Minecraft instance is available.', { retryable: false }))
  }
  const instancePath = deps.port.instanceRoot(instanceId)
  if (!instancePath) {
    return failure(agentError('not_found', `Instance directory not found for "${instanceId}".`, { retryable: false }))
  }
  return {
    instanceId,
    instancePath,
    gameDataPath: gameDataPath ?? dirname(dirname(instancePath)),
    minecraftVersion: target?.minecraft || target?.version || undefined,
  }
}

function caughtStudioError(error: unknown) {
  return failure(
    agentError('validation', error instanceof Error ? error.message : String(error), { retryable: true }),
  )
}

export const studioCommands: readonly AgentCommand[] = [
  {
    name: 'mc_assets_search',
    description:
      'Search Minecraft vanilla, installed mod, and resourcepack assets (textures, models, blockstates, items, lang, data) for an instance.',
    inputSchema: mcAssetsSearchSchema,
    async run(raw, deps) {
      const input = parseInput('mc_assets_search', mcAssetsSearchSchema, raw)
      if (!input.ok) return input.result
      const ctx = await resolveInstanceContext(deps, input.data.instanceId)
      if ('ok' in ctx) return ctx
      try {
        const res = await searchInstanceAssets({
          instancePath: ctx.instancePath,
          gameDataPath: ctx.gameDataPath,
          minecraftVersion: ctx.minecraftVersion,
          query: input.data.query,
          namespace: input.data.namespace,
          category: input.data.category,
          limit: input.data.limit,
        })
        return success(res)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'mc_assets_read',
    description:
      'Read a Minecraft vanilla, mod, or resourcepack asset (JSON model, blockstate, item definition, data file, or PNG texture). For PNGs, returns the image to vision models and optionally an ASCII pixel grid + palette.',
    inputSchema: mcAssetsReadSchema,
    async run(raw, deps) {
      const input = parseInput('mc_assets_read', mcAssetsReadSchema, raw)
      if (!input.ok) return input.result
      const ctx = await resolveInstanceContext(deps, input.data.instanceId)
      if ('ok' in ctx) return ctx
      try {
        const res = await readInstanceAsset({
          instancePath: ctx.instancePath,
          gameDataPath: ctx.gameDataPath,
          minecraftVersion: ctx.minecraftVersion,
          assetPath: input.data.assetPath,
          id: input.data.id,
          category: input.data.category,
        })
        if (!res) {
          return failure(agentError('not_found', `Asset not found: ${input.data.assetPath ?? input.data.id ?? ''}`, { retryable: false }))
        }
        if (res.kind === 'png' && res.pngBase64) {
          const decoded = decodePng(new Uint8Array(Buffer.from(res.pngBase64, 'base64')))
          const data: StudioVisualToolData = {
            assetPath: res.assetPath,
            source: res.source,
            sourceName: res.sourceName,
            kind: 'png',
            width: decoded.width,
            height: decoded.height,
            byteLength: res.byteLength,
            ...(input.data.includePixelGrid
              ? { pixelGrid: textureToSymbolGrid({ width: decoded.width, height: decoded.height, rgba: decoded.rgba }) }
              : {}),
            __images: [{
              mimeType: 'image/png',
              data: res.pngBase64,
              label: res.assetPath,
              width: decoded.width,
              height: decoded.height,
            }],
            presentation: {
              type: 'image-preview',
              title: res.assetPath,
              subtitle: `${res.source}: ${res.sourceName} (${decoded.width}x${decoded.height})`,
              images: [{
                label: res.assetPath,
                src: `data:image/png;base64,${res.pngBase64}`,
                width: decoded.width,
                height: decoded.height,
              }],
            },
          }
          return success(data)
        }
        return success({
          assetPath: res.assetPath,
          source: res.source,
          sourceName: res.sourceName,
          kind: res.kind,
          byteLength: res.byteLength,
          ...(res.json !== undefined ? { json: res.json } : { text: res.text }),
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'model_project',
    description:
      'Create, list, inspect, import from vanilla/mod/resourcepack assets, undo, redo, or delete a Minecraft Java model project.',
    inputSchema: modelProjectSchema,
    async run(raw, deps) {
      const input = parseInput('model_project', modelProjectSchema, raw)
      if (!input.ok) return input.result
      const store = getModelStudioStore(deps.changesRoot)
      const { action, id } = input.data
      try {
        if (action === 'list') {
          const projects = await store.list()
          return success({ projects })
        }
        if (!id) {
          return failure(agentError('validation', `model_project action "${action}" requires "id".`, { retryable: true }))
        }
        if (action === 'create') {
          if (!input.data.modelPath) {
            return failure(agentError('validation', 'model_project action "create" requires "modelPath" (e.g. "item/cyber_sword" or "block/lantern").', { retryable: true }))
          }
          const project = await store.create({
            id,
            namespace: input.data.namespace,
            modelPath: input.data.modelPath,
            description: input.data.description,
            displayPreset: input.data.displayPreset,
            textureSize: input.data.textureSize,
            overwrite: input.data.overwrite,
          })
          return success({
            id: project.id,
            namespace: project.namespace,
            modelPath: project.modelPath,
            textures: project.model.textures,
            textureDimensions: Object.fromEntries(
              Object.entries(project.textures).map(([k, v]) => [k, { width: v.width, height: v.height }]),
            ),
            display: project.model.display,
          })
        }
        if (action === 'import_asset') {
          if (!input.data.assetId) {
            return failure(agentError('validation', 'model_project action "import_asset" requires "assetId".', { retryable: true }))
          }
          const ctx = await resolveInstanceContext(deps, input.data.instanceId)
          if ('ok' in ctx) return ctx
          const asset = await readInstanceAsset({
            instancePath: ctx.instancePath,
            gameDataPath: ctx.gameDataPath,
            minecraftVersion: ctx.minecraftVersion,
            ...(input.data.assetId.startsWith('assets/') ? { assetPath: input.data.assetId } : { id: input.data.assetId, category: 'model' }),
          })
          if (!asset || asset.kind !== 'json' || !asset.json || typeof asset.json !== 'object') {
            return failure(agentError('not_found', `Model asset not found or invalid JSON: ${input.data.assetId}`, { retryable: false }))
          }
          const importedModel = asset.json as McJavaModel
          const inferredModelPath = input.data.modelPath
            || asset.assetPath.replace(/^assets\/[^/]+\/models\//, '').replace(/\.json$/i, '')
          const project = await store.create({
            id,
            namespace: input.data.namespace || 'custom',
            modelPath: inferredModelPath,
            description: input.data.description ?? `Imported from ${asset.assetPath}`,
            textureSize: 0,
            model: importedModel,
            overwrite: input.data.overwrite,
          })
          // Best-effort import referenced textures so the model can be edited & rendered standalone
          const importedTextures: string[] = []
          for (const key of Object.keys(importedModel.textures ?? {})) {
            const ref = resolveTextureVariable(importedModel, `#${key}`)
            if (!ref || project.textures[ref]) continue
            const texAsset = await readInstanceAsset({
              instancePath: ctx.instancePath,
              gameDataPath: ctx.gameDataPath,
              minecraftVersion: ctx.minecraftVersion,
              id: ref,
              category: 'texture',
            }).catch(() => undefined)
            if (texAsset?.kind === 'png' && texAsset.pngBase64) {
              const decoded = decodePng(new Uint8Array(Buffer.from(texAsset.pngBase64, 'base64')))
              project.textures[ref] = { width: decoded.width, height: decoded.height, rgba: decoded.rgba }
              importedTextures.push(ref)
            }
          }
          await store.save(project)
          const validation = validateMcJavaModel(project.model, { knownTextures: new Set(Object.keys(project.textures)) })
          return success({
            id: project.id,
            importedFrom: asset.assetPath,
            namespace: project.namespace,
            modelPath: project.modelPath,
            importedTextures,
            model: project.model,
            validation,
          })
        }
        if (action === 'inspect') {
          const project = await store.load(id)
          const validation = validateMcJavaModel(project.model, {
            knownTextures: new Set(Object.keys(project.textures)),
          })
          return success({
            id: project.id,
            namespace: project.namespace,
            modelPath: project.modelPath,
            description: project.description,
            model: project.model,
            textures: Object.fromEntries(
              Object.entries(project.textures).map(([k, v]) => [k, { width: v.width, height: v.height, hasAnimation: !!v.mcmeta?.animation }]),
            ),
            validation,
          })
        }
        if (action === 'delete') {
          const deleted = await store.remove(id)
          return success({ id, deleted })
        }
        if (action === 'undo' || action === 'redo') {
          const project = action === 'undo' ? await store.undo(id) : await store.redo(id)
          return success({
            id: project.id,
            action,
            elementCount: project.model.elements?.length ?? 0,
          })
        }
        return failure(agentError('validation', `Unsupported action: ${String(action)}`, { retryable: true }))
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'model_edit',
    description:
      'Apply atomic batch edits to a native Minecraft Java model (add_elements, update_element, remove_elements, translate, scale, mirror, set_textures, set_display, set_meta) and optionally auto-pack clean pixel-aligned UVs.',
    inputSchema: modelEditSchema,
    async run(raw, deps) {
      const input = parseInput('model_edit', modelEditSchema, raw)
      if (!input.ok) return input.result
      const store = getModelStudioStore(deps.changesRoot)
      try {
        const res = await store.edit(
          input.data.id,
          input.data.ops as unknown as ModelEditOp[],
          input.data.autoPackUv,
        )
        return success({
          id: res.project.id,
          applied: res.applied,
          elementCount: res.project.model.elements?.length ?? 0,
          elements: (res.project.model.elements ?? []).map((el, i) => ({
            index: i,
            name: el.name,
            group: el.group,
            from: el.from,
            to: el.to,
            rotation: el.rotation,
          })),
          uvPack: res.uvPack
            ? {
                textureKey: res.uvPack.textureKey,
                atlasWidth: res.uvPack.atlasWidth,
                atlasHeight: res.uvPack.atlasHeight,
                faces: res.uvPack.faces,
              }
            : undefined,
          validation: res.validation,
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'model_texture',
    description:
      'Create, import, or paint Minecraft model textures using LLM-friendly palette + ASCII symbol grids (directly targeting whole textures or a specific element face UV rect) and procedural pixel ops (fill, line, gradient, noise, hsv_shift, mirror). Returns an upscaled texture + UV overlay PNG for visual inspection.',
    inputSchema: modelTextureSchema,
    async run(raw, deps) {
      const input = parseInput('model_texture', modelTextureSchema, raw)
      if (!input.ok) return input.result
      const store = getModelStudioStore(deps.changesRoot)
      try {
        let importPngBase64: string | undefined
        if (input.data.importAsset) {
          const ctx = await resolveInstanceContext(deps, input.data.instanceId)
          if ('ok' in ctx) return ctx
          const asset = await readInstanceAsset({
            instancePath: ctx.instancePath,
            gameDataPath: ctx.gameDataPath,
            minecraftVersion: ctx.minecraftVersion,
            ...(input.data.importAsset.startsWith('assets/')
              ? { assetPath: input.data.importAsset }
              : { id: input.data.importAsset, category: 'texture' }),
          })
          if (!asset || asset.kind !== 'png' || !asset.pngBase64) {
            return failure(agentError('not_found', `Texture asset not found: ${input.data.importAsset}`, { retryable: false }))
          }
          importPngBase64 = asset.pngBase64
        }

        const res = await store.editTexture({
          id: input.data.id,
          texture: input.data.texture,
          create: input.data.create,
          importPngBase64,
          faceTarget: input.data.faceTarget,
          paintFaces: input.data.paintFaces as any,
          grid: input.data.grid,
          ops: input.data.ops as unknown as PixelOp[] | undefined,
          inspectGrid: input.data.inspectGrid,
        })

        const data: StudioVisualToolData = {
          id: input.data.id,
          textureRef: res.textureRef,
          width: res.width,
          height: res.height,
          targetRect: res.targetRect,
          paintedPixels: res.paintedPixels,
          paintedFaceCount: res.paintedFaceCount,
          gridInspection: res.gridInspection,
          __images: [{
            mimeType: 'image/png',
            data: res.previewPngBase64,
            label: `${res.textureRef} (${res.width}x${res.height})`,
            width: res.previewWidth,
            height: res.previewHeight,
          }],
          presentation: {
            type: 'image-preview',
            title: `Texture · ${res.textureRef}`,
            subtitle: `${res.width}×${res.height}px${res.targetRect ? ` · target (${res.targetRect.x},${res.targetRect.y}) ${res.targetRect.width}×${res.targetRect.height}` : ''}`,
            images: [{
              label: res.textureRef,
              src: `data:image/png;base64,${res.previewPngBase64}`,
              width: res.previewWidth,
              height: res.previewHeight,
            }],
          },
        }
        return success(data)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'model_render',
    description:
      'Render a Minecraft model project into an inspection PNG image for visual self-check and user preview. Modes: "sheet" (2x2 multi-angle 3D views), "display" (GUI + handheld + ground views), "uv_map" (upscaled texture + UV boxes), or "single".',
    inputSchema: modelRenderSchema,
    async run(raw, deps) {
      const input = parseInput('model_render', modelRenderSchema, raw)
      if (!input.ok) return input.result
      const store = getModelStudioStore(deps.changesRoot)
      const mode = input.data.mode ?? 'sheet'
      try {
        const { project, textureDataUrls, uvMapPreview } = await store.getRenderPayload(input.data.id)
        const validation = validateMcJavaModel(project.model, {
          knownTextures: new Set(Object.keys(project.textures)),
        })

        if (mode === 'uv_map') {
          if (!uvMapPreview) {
            return failure(agentError('not_found', `Project "${input.data.id}" has no texture to render UV map.`, { retryable: false }))
          }
          const data: StudioVisualToolData = {
            id: project.id,
            mode: 'uv_map',
            textureRef: uvMapPreview.textureRef,
            width: uvMapPreview.width,
            height: uvMapPreview.height,
            validation,
            __images: [{
              mimeType: 'image/png',
              data: uvMapPreview.pngBase64,
              label: `UV Map · ${uvMapPreview.textureRef}`,
              width: uvMapPreview.width,
              height: uvMapPreview.height,
            }],
            presentation: {
              type: 'image-preview',
              title: `${project.namespace}:${project.modelPath} · UV Map`,
              subtitle: uvMapPreview.textureRef,
              images: [{
                label: uvMapPreview.textureRef,
                src: `data:image/png;base64,${uvMapPreview.pngBase64}`,
                width: uvMapPreview.width,
                height: uvMapPreview.height,
              }],
              modelPreview: {
                model: project.model as unknown as Record<string, unknown>,
                textures: textureDataUrls,
              },
            },
          }
          return success(data)
        }

        if (!deps.renderModelPreview) {
          return failure(
            agentError(
              'unavailable',
              '3D preview renderer bridge is not attached in this host. Use mode="uv_map" or open the XMCL UI window.',
              { retryable: true },
            ),
          )
        }

        const rendered = await deps.renderModelPreview(
          {
            kind: 'model',
            model: project.model as unknown as Record<string, unknown>,
            textures: textureDataUrls,
            mode,
            view: input.data.view,
            size: input.data.size ?? 512,
            showGrid: input.data.showGrid ?? true,
          },
          deps.signal,
        )

        const data: StudioVisualToolData = {
          id: project.id,
          mode,
          views: rendered.views,
          width: rendered.width,
          height: rendered.height,
          validation,
          __images: [{
            mimeType: rendered.mimeType,
            data: rendered.data,
            label: `${project.namespace}:${project.modelPath} (${rendered.views.join(', ')})`,
            width: rendered.width,
            height: rendered.height,
          }],
          presentation: {
            type: 'image-preview',
            title: `${project.namespace}:${project.modelPath}`,
            subtitle: `${mode} · ${rendered.views.join(' / ')}`,
            images: [{
              label: rendered.views.join(', '),
              src: `data:${rendered.mimeType};base64,${rendered.data}`,
              width: rendered.width,
              height: rendered.height,
            }],
            modelPreview: {
              model: project.model as unknown as Record<string, unknown>,
              textures: textureDataUrls,
              display: mode === 'display' ? 'gui' : 'block',
            },
          },
        }
        return success(data)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'model_export',
    description:
      'Export a Minecraft model project as a ready-to-load folder Resource Pack in <instance>/resourcepacks/<packName> (with pack.mcmeta, model JSON, PNG textures, and MC 1.21.4+ items/*.json definition).',
    inputSchema: modelExportSchema,
    async run(raw, deps) {
      const input = parseInput('model_export', modelExportSchema, raw)
      if (!input.ok) return input.result
      const ctx = await resolveInstanceContext(deps, input.data.instanceId)
      if ('ok' in ctx) return ctx
      const store = getModelStudioStore(deps.changesRoot)
      try {
        const res = await store.exportToResourcePack({
          id: input.data.id,
          instanceRoot: ctx.instancePath,
          packName: input.data.packName,
          minecraftVersion: ctx.minecraftVersion,
          packDescription: input.data.packDescription,
          itemDefinitionId: input.data.itemDefinitionId,
          keepElementNames: input.data.keepElementNames,
        })

        let enabled = false
        if (input.data.enablePack && deps.port.toggleResource) {
          await deps.port.toggleResource({
            instanceId: ctx.instanceId,
            kind: 'resourcepack',
            action: 'enable',
            name: res.packName,
          }).then(() => { enabled = true }).catch(() => { enabled = false })
        }

        return success({
          ...res,
          enabled,
          reloadHint: 'Press F3+T in Minecraft to hot-reload the resource pack.',
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'blueprint_project',
    description:
      'Create, list, inspect, inspect ASCII Y-layer slices, import existing .litematic/.schem/.nbt files, undo, redo, or delete a Minecraft voxel blueprint/building project.',
    inputSchema: blueprintProjectSchema,
    async run(raw, deps) {
      const input = parseInput('blueprint_project', blueprintProjectSchema, raw)
      if (!input.ok) return input.result
      const store = getBlueprintStudioStore(deps.changesRoot)
      const { action, id } = input.data
      try {
        if (action === 'list') {
          return success({ projects: await store.list() })
        }
        if (!id) {
          return failure(agentError('validation', `blueprint_project action "${action}" requires "id".`, { retryable: true }))
        }
        if (action === 'create') {
          if (!input.data.size) {
            return failure(agentError('validation', 'blueprint_project action "create" requires "size" ({ x, y, z }).', { retryable: true }))
          }
          const bp = await store.create({
            id,
            size: input.data.size,
            name: input.data.name,
            description: input.data.description,
            overwrite: input.data.overwrite,
          })
          return success({
            id,
            name: bp.name,
            size: bp.size,
            blockCount: 0,
          })
        }
        if (action === 'import_file') {
          if (!input.data.fileName) {
            return failure(agentError('validation', 'blueprint_project action "import_file" requires "fileName".', { retryable: true }))
          }
          const ctx = await resolveInstanceContext(deps, input.data.instanceId)
          if ('ok' in ctx) return ctx
          if (isAbsolute(input.data.fileName) || input.data.fileName.includes('..')) {
            return failure(agentError('denied', 'fileName must be a relative path inside the instance.', { retryable: false }))
          }
          const candidateA = resolve(ctx.instancePath, 'schematics', input.data.fileName)
          const candidateB = resolve(ctx.instancePath, input.data.fileName)
          const safePrefix = `${resolve(ctx.instancePath)}/`
          if (!candidateA.startsWith(safePrefix) || !candidateB.startsWith(safePrefix)) {
            return failure(agentError('denied', 'fileName resolves outside the instance directory.', { retryable: false }))
          }
          const sourcePath = input.data.fileName.includes('/') ? candidateB : candidateA
          const bp = await store.importFile({ id, filePath: sourcePath, overwrite: input.data.overwrite })
          return success({
            id,
            name: bp.name,
            size: bp.size,
            blockCount: getBlockCount(bp),
            materials: getMaterialList(bp).slice(0, 40),
          })
        }
        if (action === 'inspect') {
          const bp = await store.load(id)
          return success({
            id,
            name: bp.name,
            description: bp.description,
            size: bp.size,
            blockCount: getBlockCount(bp),
            paletteSize: bp.palette.length,
            blockEntityCount: bp.blockEntities.length,
            entityCount: bp.entities.length,
            materials: getMaterialList(bp).slice(0, 60),
          })
        }
        if (action === 'slice') {
          const y = input.data.y ?? 0
          return success(await store.inspectSlice(id, y, input.data.region))
        }
        if (action === 'delete') {
          return success({ id, deleted: await store.remove(id) })
        }
        if (action === 'undo' || action === 'redo') {
          const bp = action === 'undo' ? await store.undo(id) : await store.redo(id)
          return success({ id, action, size: bp.size, blockCount: getBlockCount(bp) })
        }
        return failure(agentError('validation', `Unsupported action: ${String(action)}`, { retryable: true }))
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'blueprint_edit',
    description:
      'Apply declarative voxel building operations (set, fill, line, cylinder, sphere, gable_roof, layer_grid ASCII floor plan, replace with weighted mixes, copy_region, mirror_region) to a blueprint project.',
    inputSchema: blueprintEditSchema,
    async run(raw, deps) {
      const input = parseInput('blueprint_edit', blueprintEditSchema, raw)
      if (!input.ok) return input.result
      const store = getBlueprintStudioStore(deps.changesRoot)
      try {
        const res = await store.applyOps(input.data.id, input.data.ops as any, input.data.seed)
        return success({
          id: input.data.id,
          applied: res.applied,
          blocksModified: res.blocksModified,
          blockCount: res.blockCount,
          size: res.blueprint.size,
          materials: res.materials.slice(0, 40),
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'blueprint_run_script',
    description:
      'Execute a procedural JavaScript voxel generator script inside an isolated Node vm sandbox (no fs/network/require) with full access to `b` / `builder` voxel APIs (fill, set, line, cylinder, sphere, gableRoof, layerGrid, replace, copyRegion, mirrorRegion, setBlockEntity, random). Ideal for large or complex buildings, castles, bridges, trees, and terrain.',
    inputSchema: blueprintRunScriptSchema,
    async run(raw, deps) {
      const input = parseInput('blueprint_run_script', blueprintRunScriptSchema, raw)
      if (!input.ok) return input.result
      const store = getBlueprintStudioStore(deps.changesRoot)
      try {
        const res = await store.runScript(input.data.id, input.data.script, {
          seed: input.data.seed,
          timeoutMs: input.data.timeoutMs,
          params: input.data.params,
        })
        return success({
          id: input.data.id,
          blocksModified: res.execution.blocksModified,
          blockCount: res.blockCount,
          durationMs: res.execution.durationMs,
          logs: res.execution.logs,
          returned: res.execution.returned,
          size: res.blueprint.size,
          materials: res.materials.slice(0, 40),
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'blueprint_render',
    description:
      'Render a Minecraft voxel blueprint into a multi-angle 2x2 inspection sheet or single angle PNG (with vanilla & mod block textures and optional minY/maxY cutaway slice for interior inspection) for AI visual self-check and interactive 3D preview.',
    inputSchema: blueprintRenderSchema,
    async run(raw, deps) {
      const input = parseInput('blueprint_render', blueprintRenderSchema, raw)
      if (!input.ok) return input.result
      const store = getBlueprintStudioStore(deps.changesRoot)
      const modelStore = getModelStudioStore(deps.changesRoot)
      const mode = input.data.mode ?? 'sheet'
      try {
        const ctx = await resolveInstanceContext(deps, input.data.instanceId)
        const instancePath = 'ok' in ctx ? undefined : ctx.instancePath
        const extracted = await store.getRenderVoxels(input.data.id, {
          minY: input.data.minY,
          maxY: input.data.maxY,
        })
        const customPlacements = extracted.customPlacements
        const customModels = await resolveBlueprintCustomModels({
          modelStore,
          palette: extracted.palette,
          customPlacements,
          explicitMap: input.data.customModels,
        })
        const hasCustomModels = Object.keys(customModels).length > 0
        if (extracted.voxels.length === 0 && customPlacements.length === 0) {
          return failure(agentError('validation', `Blueprint "${input.data.id}" has no non-air blocks or custom models to render in the requested Y range.`, { retryable: true }))
        }
        if (!deps.renderModelPreview) {
          return failure(agentError('unavailable', '3D preview renderer bridge is not attached in this host.', { retryable: true }))
        }

        const rendered = await deps.renderModelPreview(
          {
            kind: 'blueprint',
            size: extracted.size,
            palette: extracted.palette,
            voxels: extracted.voxels,
            instancePath,
            ...(hasCustomModels ? { customModels } : {}),
            ...(customPlacements.length > 0 ? { customPlacements } : {}),
            mode,
            view: input.data.view,
            sizePx: input.data.size ?? 512,
          },
          deps.signal,
        )

        const sliceLabel = (input.data.minY !== undefined || input.data.maxY !== undefined)
          ? ` · Y[${input.data.minY ?? 0}..${input.data.maxY ?? extracted.size.y - 1}]`
          : ''
        const customCountLabel = customPlacements.length > 0
          ? ` · ${customPlacements.length} custom model${customPlacements.length > 1 ? 's' : ''}`
          : ''
        const data: StudioVisualToolData = {
          id: input.data.id,
          mode,
          views: rendered.views,
          width: rendered.width,
          height: rendered.height,
          size: extracted.size,
          blockCount: extracted.blockCount,
          customModelCount: customPlacements.length,
          resolvedCustomModels: Object.keys(customModels),
          truncated: extracted.truncated,
          materials: extracted.materials.slice(0, 30),
          __images: [{
            mimeType: rendered.mimeType,
            data: rendered.data,
            label: `${input.data.id} (${rendered.views.join(', ')})`,
            width: rendered.width,
            height: rendered.height,
          }],
          presentation: {
            type: 'image-preview',
            title: `Blueprint · ${extracted.blueprint.name || input.data.id}`,
            subtitle: `${extracted.size.x}×${extracted.size.y}×${extracted.size.z} · ${extracted.blockCount} blocks${customCountLabel}${sliceLabel}`,
            images: [{
              label: rendered.views.join(', '),
              src: `data:${rendered.mimeType};base64,${rendered.data}`,
              width: rendered.width,
              height: rendered.height,
            }],
            blueprintPreview: {
              size: extracted.size,
              palette: extracted.palette,
              voxels: extracted.voxels,
              instancePath,
              ...(hasCustomModels ? { customModels } : {}),
              ...(customPlacements.length > 0 ? { customPlacements } : {}),
            },
          },
        }
        return success(data)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'blueprint_export',
    description:
      'Export a voxel blueprint project to <instance>/schematics/ (.litematic, .schem, .nbt, .json) or directly into a world save structure folder (saves/<saveName>/generated/<namespace>/structures/<name>.nbt) for immediate /place template in Minecraft.',
    inputSchema: blueprintExportSchema,
    async run(raw, deps) {
      const input = parseInput('blueprint_export', blueprintExportSchema, raw)
      if (!input.ok) return input.result
      const ctx = await resolveInstanceContext(deps, input.data.instanceId)
      if ('ok' in ctx) return ctx
      const store = getBlueprintStudioStore(deps.changesRoot)
      try {
        const format = (input.data.format ?? 'litematic') as BlueprintFormat
        const res = await store.exportToInstance({
          id: input.data.id,
          instanceRoot: ctx.instancePath,
          format,
          fileName: input.data.fileName,
          saveName: input.data.saveName,
          namespace: input.data.namespace,
        })
        return success(res)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'datapack_project',
    description:
      'Create, list, inspect, statically validate (1.20/1.21 folder rules, JSON syntax, function/worldgen/recipe refs), or delete a native Minecraft Data Pack project.',
    inputSchema: datapackProjectSchema,
    async run(raw, deps) {
      const input = parseInput('datapack_project', datapackProjectSchema, raw)
      if (!input.ok) return input.result
      const store = getDatapackStudioStore(deps.changesRoot)
      const { action, id } = input.data
      try {
        if (action === 'list') {
          return success({ projects: await store.list() })
        }
        if (!id) {
          return failure(agentError('validation', `datapack_project action "${action}" requires "id".`, { retryable: true }))
        }
        if (action === 'create') {
          let minecraftVersion = input.data.minecraftVersion
          if (!minecraftVersion) {
            const ctx = await resolveInstanceContext(deps, input.data.instanceId)
            if (!('ok' in ctx) && ctx.minecraftVersion) {
              minecraftVersion = ctx.minecraftVersion
            }
          }
          const project = await store.create({
            id,
            namespace: input.data.namespace,
            minecraftVersion,
            description: input.data.description,
            overwrite: input.data.overwrite,
          })
          const validation = await store.validate(project.id)
          return success({
            id: project.id,
            namespace: project.namespace,
            minecraftVersion: project.minecraftVersion,
            packFormat: validation.packFormat,
            usesSingularFolders: validation.usesSingularFolders,
            files: Object.keys(project.files),
          })
        }
        if (action === 'inspect') {
          const project = await store.load(id)
          const validation = await store.validate(id)
          return success({
            id: project.id,
            namespace: project.namespace,
            minecraftVersion: project.minecraftVersion,
            description: project.description,
            files: Object.entries(project.files).map(([path, content]) => ({
              path,
              kind: typeof content === 'string' ? 'text' : 'binary',
              bytes: typeof content === 'string' ? Buffer.byteLength(content, 'utf8') : content.byteLength,
            })),
            validation,
          })
        }
        if (action === 'validate') {
          const modelStore = getModelStudioStore(deps.changesRoot)
          const knownModels = await modelStore.list()
          const knownItems = new Set<string>(
            knownModels.map(m => `${m.namespace}:${m.modelPath.replace(/^(?:item|block)\//, '')}`),
          )
          const validation = await store.validate(id, knownItems.size > 0 ? knownItems : undefined)
          return success({ id, validation })
        }
        if (action === 'delete') {
          return success({ id, deleted: await store.remove(id) })
        }
        return failure(agentError('validation', `Unsupported action: ${String(action)}`, { retryable: true }))
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'datapack_file',
    description:
      'Read a file or batch-write/delete native Minecraft data pack files (mcfunction, recipe, loot_table, advancement, predicate, tags, worldgen JSON) inside a datapack project, returning immediate static validation.',
    inputSchema: datapackFileSchema,
    async run(raw, deps) {
      const input = parseInput('datapack_file', datapackFileSchema, raw)
      if (!input.ok) return input.result
      const store = getDatapackStudioStore(deps.changesRoot)
      try {
        if (input.data.action === 'read') {
          if (!input.data.path) {
            return failure(agentError('validation', 'datapack_file action "read" requires "path".', { retryable: true }))
          }
          return success(await store.readFile(input.data.id, input.data.path))
        }
        if (!input.data.files || Object.keys(input.data.files).length === 0) {
          return failure(agentError('validation', 'datapack_file action "write" requires non-empty "files".', { retryable: true }))
        }
        const res = await store.writeFiles(input.data.id, input.data.files)
        return success({ id: input.data.id, ...res })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'datapack_scaffold',
    description:
      'One-shot high-level data pack generator that links Model Studio & Blueprint Studio into live gameplay: (1) "custom_item" with item_model + crafting recipe, (2) "custom_block" with item_display + barrier/light + interaction break/drop + optional right-click state toggle, (3) "worldgen_structure" turning a voxel Blueprint into a naturally generating Jigsaw structure.',
    inputSchema: datapackScaffoldSchema,
    async run(raw, deps) {
      const input = parseInput('datapack_scaffold', datapackScaffoldSchema, raw)
      if (!input.ok) return input.result
      const dpStore = getDatapackStudioStore(deps.changesRoot)
      const modelStore = getModelStudioStore(deps.changesRoot)
      const bpStore = getBlueprintStudioStore(deps.changesRoot)

      try {
        const resolveModelItemId = async (projectId?: string, explicit?: string): Promise<string | undefined> => {
          if (explicit) return explicit
          if (!projectId) return undefined
          const proj = await modelStore.load(projectId)
          const leaf = proj.modelPath.replace(/^(?:item|block)\//, '')
          return `${proj.namespace}:${leaf}`
        }

        if (input.data.kind === 'custom_item') {
          if (!input.data.itemId || !input.data.displayName) {
            return failure(agentError('validation', 'datapack_scaffold kind "custom_item" requires "itemId" and "displayName".', { retryable: true }))
          }
          const itemModel = await resolveModelItemId(input.data.modelProjectId, input.data.itemModel)
          const res = await dpStore.scaffoldItem(input.data.id, {
            itemId: input.data.itemId,
            displayName: input.data.displayName,
            nameColor: input.data.nameColor,
            lore: input.data.lore,
            baseItem: input.data.baseItem,
            itemModel,
            customModelData: input.data.customModelData,
            components: input.data.components,
            recipe: input.data.recipe,
          })
          return success({ id: input.data.id, kind: 'custom_item', itemModel, ...res })
        }

        if (input.data.kind === 'custom_block') {
          if (!input.data.blockId || !input.data.displayName) {
            return failure(agentError('validation', 'datapack_scaffold kind "custom_block" requires "blockId" and "displayName".', { retryable: true }))
          }
          const itemModel = await resolveModelItemId(input.data.modelProjectId, input.data.itemModel)
          const toggleItemModel = await resolveModelItemId(input.data.toggleModelProjectId, input.data.toggleItemModel)
          const res = await dpStore.scaffoldBlock(input.data.id, {
            blockId: input.data.blockId,
            displayName: input.data.displayName,
            nameColor: input.data.nameColor,
            lore: input.data.lore,
            itemModel,
            toggleItemModel,
            solid: input.data.solid,
            lightLevel: input.data.lightLevel,
            recipe: input.data.recipe,
          })
          return success({ id: input.data.id, kind: 'custom_block', itemModel, toggleItemModel, ...res })
        }

        if (input.data.kind === 'worldgen_structure') {
          if (!input.data.blueprintId) {
            return failure(agentError('validation', 'datapack_scaffold kind "worldgen_structure" requires "blueprintId".', { retryable: true }))
          }
          const blueprint = await bpStore.load(input.data.blueprintId)
          const res = await dpStore.scaffoldStructure(input.data.id, {
            structureName: input.data.structureName || input.data.blueprintId,
            blueprint,
            biomes: input.data.biomes,
            spacing: input.data.spacing,
            separation: input.data.separation,
            terrainAdaptation: input.data.terrainAdaptation,
          })
          return success({ id: input.data.id, kind: 'worldgen_structure', ...res })
        }

        return failure(agentError('validation', `Unsupported scaffold kind: ${String(input.data.kind)}`, { retryable: true }))
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'datapack_export',
    description:
      'Export a Data Pack project into a world save (saves/<saveName>/datapacks/ + auto-enable in level.dat) or global instance datapacks/, and optionally export paired Model Studio projects into a Resource Pack in one atomic step.',
    inputSchema: datapackExportSchema,
    async run(raw, deps) {
      const input = parseInput('datapack_export', datapackExportSchema, raw)
      if (!input.ok) return input.result
      const ctx = await resolveInstanceContext(deps, input.data.instanceId)
      if ('ok' in ctx) return ctx

      const dpStore = getDatapackStudioStore(deps.changesRoot)
      const modelStore = getModelStudioStore(deps.changesRoot)
      try {
        const dpRes = await dpStore.exportToInstance({
          id: input.data.id,
          instanceRoot: ctx.instancePath,
          packName: input.data.packName,
          saveName: input.data.saveName,
          enableInSave: input.data.enableInSave,
        })

        const pairedResourcePacks: Array<{
          modelProjectId: string
          packName: string
          packDir: string
          modelResourceId: string
          filesWritten: string[]
          enabled: boolean
        }> = []

        if (input.data.linkedModelProjectIds && input.data.linkedModelProjectIds.length > 0) {
          const sharedRpName = input.data.resourcePackName || `xmcl-${input.data.id}-assets`
          const enableRp = input.data.enableResourcePack !== false
          let enabledOnce = false
          for (const modelProjectId of input.data.linkedModelProjectIds) {
            const rpRes = await modelStore.exportToResourcePack({
              id: modelProjectId,
              instanceRoot: ctx.instancePath,
              packName: sharedRpName,
              minecraftVersion: ctx.minecraftVersion,
            })
            if (enableRp && !enabledOnce && deps.port.toggleResource) {
              await deps.port.toggleResource({
                instanceId: ctx.instanceId,
                kind: 'resourcepack',
                action: 'enable',
                name: rpRes.packName,
              }).then(() => { enabledOnce = true }).catch(() => {})
            }
            pairedResourcePacks.push({
              modelProjectId,
              packName: rpRes.packName,
              packDir: rpRes.packDir,
              modelResourceId: rpRes.modelResourceId,
              filesWritten: rpRes.filesWritten,
              enabled: enabledOnce,
            })
          }
        }

        return success({
          datapack: dpRes,
          pairedResourcePacks: pairedResourcePacks.length > 0 ? pairedResourcePacks : undefined,
          reloadHint: input.data.saveName
            ? 'Run /reload inside the world (or rejoin the world) to load the data pack; press F3+T if a paired resource pack was exported.'
            : 'Copy or load the global data pack (e.g. via OpenLoader/Paxi or world creation), then run /reload.',
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'skin_project',
    description:
      'Create, list, inspect, undo/redo, or import Minecraft Player Skins (Classic 4px Steve arms or Slim 3px Alex arms) with multi-layer non-destructive editing. Supports importing existing skins from XMCL Local Closet, signed-in Minecraft user accounts, any online Minecraft player username (Mojang/Microsoft, LittleSkin, Ely.by, or Yggdrasil), or local PNG files for re-editing.',
    inputSchema: skinProjectSchema,
    async run(raw, deps) {
      const input = parseInput('skin_project', skinProjectSchema, raw)
      if (!input.ok) return input.result
      const store = getSkinStudioStore(deps.changesRoot)
      const { action } = input.data
      try {
        if (action === 'list') {
          return success({ projects: await store.list() })
        }

        if (action === 'list_closet') {
          if (!deps.port.listLocalSkins) {
            return failure(agentError('unavailable', 'Local skin closet is not available in this host.', { retryable: false }))
          }
          const closet = await deps.port.listLocalSkins()
          const accounts = deps.port.getAccountSkinDetails ? await deps.port.getAccountSkinDetails() : []
          return success({
            closetSkins: closet.skins,
            equippedSkinIds: closet.equippedSkinIds,
            accounts,
          })
        }

        const id = input.data.id
        if (!id) {
          return failure(agentError('validation', `skin_project action "${action}" requires "id".`, { retryable: true }))
        }

        if (action === 'create') {
          const project = await store.create({
            id,
            name: input.data.name,
            variant: input.data.variant ?? 'classic',
            description: input.data.description,
            layers: input.data.layers,
            overwrite: input.data.overwrite,
          })
          return success({
            id: project.id,
            name: project.name,
            variant: project.variant,
            armWidth: project.variant === 'slim' ? 3 : 4,
            layers: project.layers.map((l, index) => ({
              index,
              id: l.id,
              name: l.name,
              visible: l.visible,
              opacity: l.opacity,
            })),
          })
        }

        if (action === 'import_closet') {
          if (!deps.port.listLocalSkins) {
            return failure(agentError('unavailable', 'Local skin closet is not available in this host.', { retryable: false }))
          }
          if (!input.data.closetSkinId) {
            return failure(agentError('validation', 'import_closet requires "closetSkinId" (from action="list_closet").', { retryable: true }))
          }
          const closet = await deps.port.listLocalSkins()
          const found = closet.skins.find(s => s.id === input.data.closetSkinId || s.name.toLowerCase() === input.data.closetSkinId!.toLowerCase())
          if (!found) {
            return failure(agentError('not_found', `Local Closet skin not found: "${input.data.closetSkinId}".`, { retryable: false }))
          }
          const pngBytes = await readSkinSourceBytes(found.url)
          const sourceVariant = found.slim ? 'slim' : 'classic'
          const project = await store.create({
            id,
            name: input.data.name ?? found.name,
            variant: sourceVariant,
            description: input.data.description ?? `Imported from Local Closet (${found.id})`,
            initialPng: pngBytes,
            overwrite: input.data.overwrite,
          })
          if (input.data.variant && input.data.variant !== sourceVariant) {
            await store.setMeta(id, { variant: input.data.variant })
          }
          const finalProject = input.data.variant && input.data.variant !== sourceVariant ? await store.load(id) : project
          return success({
            id: finalProject.id,
            name: finalProject.name,
            variant: finalProject.variant,
            importedFromCloset: { id: found.id, name: found.name, slim: found.slim },
            layers: finalProject.layers.map((l, index) => ({
              index,
              id: l.id,
              name: l.name,
              visible: l.visible,
              opacity: l.opacity,
            })),
          })
        }

        if (action === 'import_account') {
          if (!deps.port.getAccountSkinDetails) {
            return failure(agentError('unavailable', 'User account skin lookup is not available in this host.', { retryable: false }))
          }
          const accounts = await deps.port.getAccountSkinDetails({ userId: input.data.userId })
          if (accounts.length === 0) {
            return failure(agentError('not_found', input.data.userId
              ? `Minecraft account not found: "${input.data.userId}".`
              : 'No signed-in Minecraft user account found.', { retryable: false }))
          }
          const target = accounts[0]!
          if (!target.skinUrl) {
            return failure(agentError('not_found', `Account "${target.profileName}" (${target.username}) does not have a custom skin URL set yet.`, { retryable: false }))
          }
          const pngBytes = await readSkinSourceBytes(target.skinUrl)
          const sourceVariant = target.slim ? 'slim' : 'classic'
          const project = await store.create({
            id,
            name: input.data.name ?? `${target.profileName} Skin`,
            variant: sourceVariant,
            description: input.data.description ?? `Imported from account ${target.profileName}`,
            initialPng: pngBytes,
            overwrite: input.data.overwrite,
          })
          if (input.data.variant && input.data.variant !== sourceVariant) {
            await store.setMeta(id, { variant: input.data.variant })
          }
          const finalProject = input.data.variant && input.data.variant !== sourceVariant ? await store.load(id) : project
          return success({
            id: finalProject.id,
            name: finalProject.name,
            variant: finalProject.variant,
            importedFromAccount: {
              userId: target.userId,
              profileName: target.profileName,
              authority: target.authority,
              slim: target.slim,
              uploadable: target.uploadable,
            },
            layers: finalProject.layers.map((l, index) => ({
              index,
              id: l.id,
              name: l.name,
              visible: l.visible,
              opacity: l.opacity,
            })),
          })
        }

        if (action === 'import_player') {
          if (!deps.port.resolvePlayerSkin) {
            return failure(agentError('unavailable', 'Online player skin lookup is not available in this host.', { retryable: false }))
          }
          const playerName = input.data.playerName?.trim()
          if (!playerName) {
            return failure(agentError('validation', 'import_player requires "playerName".', { retryable: true }))
          }
          const resolved = await deps.port.resolvePlayerSkin({
            username: playerName,
            authority: input.data.authority,
          })
          const pngBytes = await readSkinSourceBytes(resolved.url)
          const sourceVariant = resolved.slim ? 'slim' : 'classic'
          const project = await store.create({
            id,
            name: input.data.name ?? `${playerName} Skin`,
            variant: sourceVariant,
            description: input.data.description ?? `Imported from player ${playerName} (${resolved.authority})`,
            initialPng: pngBytes,
            overwrite: input.data.overwrite,
          })
          if (input.data.variant && input.data.variant !== sourceVariant) {
            await store.setMeta(id, { variant: input.data.variant })
          }
          const finalProject = input.data.variant && input.data.variant !== sourceVariant ? await store.load(id) : project
          return success({
            id: finalProject.id,
            name: finalProject.name,
            variant: finalProject.variant,
            armWidth: finalProject.variant === 'slim' ? 3 : 4,
            importedFromPlayer: {
              playerName,
              authority: resolved.authority,
              skinUrl: resolved.url,
              sourceSlim: resolved.slim,
            },
            layers: finalProject.layers.map((l, index) => ({
              index,
              id: l.id,
              name: l.name,
              visible: l.visible,
              opacity: l.opacity,
            })),
          })
        }

        if (action === 'import_file') {
          if (!input.data.filePath) {
            return failure(agentError('validation', 'import_file requires "filePath".', { retryable: true }))
          }
          let absPath = input.data.filePath
          if (!isAbsolute(absPath)) {
            const ctx = await resolveInstanceContext(deps, input.data.instanceId)
            if ('ok' in ctx) return ctx
            absPath = resolve(ctx.instancePath, absPath)
          }
          const pngBytes = new Uint8Array(await readFile(absPath))
          const project = await store.create({
            id,
            name: input.data.name ?? id,
            variant: input.data.variant ?? 'classic',
            description: input.data.description ?? `Imported from ${absPath}`,
            initialPng: pngBytes,
            overwrite: input.data.overwrite,
          })
          return success({
            id: project.id,
            name: project.name,
            variant: project.variant,
            importedFromFile: absPath,
            layers: project.layers.map((l, index) => ({
              index,
              id: l.id,
              name: l.name,
              visible: l.visible,
              opacity: l.opacity,
            })),
          })
        }

        if (action === 'inspect') {
          const project = await store.load(id)
          return success({
            id: project.id,
            name: project.name,
            variant: project.variant,
            armWidth: project.variant === 'slim' ? 3 : 4,
            description: project.description,
            layers: project.layers.map((l, index) => ({
              index,
              id: l.id,
              name: l.name,
              visible: l.visible,
              opacity: l.opacity,
            })),
            updatedAt: project.updatedAt,
          })
        }

        if (action === 'inspect_part') {
          if (!input.data.part || !input.data.face) {
            return failure(agentError('validation', 'inspect_part requires "part" and "face".', { retryable: true }))
          }
          const grid = await store.inspectPart(id, {
            part: input.data.part,
            partLayer: input.data.partLayer,
            face: input.data.face,
            layerId: input.data.layerId,
          })
          return success({
            id,
            part: input.data.part,
            partLayer: input.data.partLayer ?? 'base',
            face: input.data.face,
            layerId: input.data.layerId ?? '(flattened)',
            ...grid,
          })
        }

        if (action === 'set_meta') {
          const project = await store.setMeta(id, {
            name: input.data.name,
            variant: input.data.variant,
            description: input.data.description,
          })
          return success({
            id: project.id,
            name: project.name,
            variant: project.variant,
            armWidth: project.variant === 'slim' ? 3 : 4,
            description: project.description,
          })
        }

        if (action === 'undo' || action === 'redo') {
          const project = action === 'undo' ? await store.undo(id) : await store.redo(id)
          return success({
            id: project.id,
            action,
            variant: project.variant,
            layerCount: project.layers.length,
          })
        }

        if (action === 'delete') {
          return success({ id, deleted: await store.remove(id) })
        }

        return failure(agentError('validation', `Unsupported action: ${String(action)}`, { retryable: true }))
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'skin_layer',
    description:
      'Manage the non-destructive multi-layer editing stack of a Player Skin project (add, remove, update visibility/opacity/name, reorder, duplicate, merge_down, flatten).',
    inputSchema: skinLayerSchema,
    async run(raw, deps) {
      const input = parseInput('skin_layer', skinLayerSchema, raw)
      if (!input.ok) return input.result
      const store = getSkinStudioStore(deps.changesRoot)
      const { id, action } = input.data
      try {
        let project
        switch (action) {
          case 'add':
            if (!input.data.layerId) {
              return failure(agentError('validation', 'skin_layer action "add" requires "layerId".', { retryable: true }))
            }
            project = await store.manageLayer(id, {
              action: 'add',
              layerId: input.data.layerId,
              name: input.data.name,
              index: input.data.index,
              opacity: input.data.opacity,
            })
            break
          case 'remove':
            if (!input.data.layerId) {
              return failure(agentError('validation', 'skin_layer action "remove" requires "layerId".', { retryable: true }))
            }
            project = await store.manageLayer(id, { action: 'remove', layerId: input.data.layerId })
            break
          case 'update':
            if (!input.data.layerId) {
              return failure(agentError('validation', 'skin_layer action "update" requires "layerId".', { retryable: true }))
            }
            project = await store.manageLayer(id, {
              action: 'update',
              layerId: input.data.layerId,
              name: input.data.name,
              visible: input.data.visible,
              opacity: input.data.opacity,
            })
            break
          case 'reorder':
            if (!input.data.order?.length) {
              return failure(agentError('validation', 'skin_layer action "reorder" requires "order".', { retryable: true }))
            }
            project = await store.manageLayer(id, { action: 'reorder', order: input.data.order })
            break
          case 'duplicate':
            if (!input.data.layerId || !input.data.newLayerId) {
              return failure(agentError('validation', 'skin_layer action "duplicate" requires "layerId" and "newLayerId".', { retryable: true }))
            }
            project = await store.manageLayer(id, {
              action: 'duplicate',
              layerId: input.data.layerId,
              newLayerId: input.data.newLayerId,
              name: input.data.name,
            })
            break
          case 'merge_down':
            if (!input.data.layerId) {
              return failure(agentError('validation', 'skin_layer action "merge_down" requires "layerId".', { retryable: true }))
            }
            project = await store.manageLayer(id, { action: 'merge_down', layerId: input.data.layerId })
            break
          case 'flatten':
            project = await store.manageLayer(id, { action: 'flatten', name: input.data.name })
            break
        }
        return success({
          id: project.id,
          action,
          layers: project.layers.map((l, index) => ({
            index,
            id: l.id,
            name: l.name,
            visible: l.visible,
            opacity: l.opacity,
          })),
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'skin_edit',
    description:
      'Paint pixels onto a specific canvas layer of a Player Skin project using semantic body-part targeting (head/body/right_arm/left_arm/right_leg/left_leg × base/overlay 2nd layer × faces), automatic arm/leg mirroring, region clearing, or raw 64×64 grids/ops. Automatically adapts UV rectangles to Classic (4px) or Slim (3px) arms.',
    inputSchema: skinEditSchema,
    async run(raw, deps) {
      const input = parseInput('skin_edit', skinEditSchema, raw)
      if (!input.ok) return input.result
      const store = getSkinStudioStore(deps.changesRoot)
      try {
        const res = await store.editPixels(input.data.id, {
          layerId: input.data.layerId,
          paintParts: input.data.paintParts as SkinPaintTarget[] | undefined,
          mirrorLimbs: input.data.mirrorLimbs,
          clear: input.data.clear,
          grid: input.data.grid,
          ops: input.data.ops as unknown as PixelOp[] | undefined,
        })

        const data: StudioVisualToolData = {
          id: res.project.id,
          variant: res.project.variant,
          layerId: res.layerId,
          paintedPixels: res.paintedPixels,
          paintedFaceCount: res.paintedFaceCount,
          layers: res.project.layers.map((l, index) => ({
            index,
            id: l.id,
            name: l.name,
            visible: l.visible,
            opacity: l.opacity,
          })),
          __images: [{
            mimeType: 'image/png',
            data: res.previewPngBase64,
            label: `${res.project.name} (${res.project.variant}) · UV Sheet`,
            width: res.previewWidth,
            height: res.previewHeight,
          }],
          presentation: {
            type: 'image-preview',
            title: `${res.project.name} · ${res.project.variant === 'slim' ? 'Slim (Alex 3px)' : 'Classic (Steve 4px)'}`,
            subtitle: `Layer "${res.layerId}" · ${res.paintedFaceCount} faces / ${res.paintedPixels} px`,
            images: [{
              label: `${res.project.name} UV Sheet`,
              src: `data:image/png;base64,${res.previewPngBase64}`,
              width: res.previewWidth,
              height: res.previewHeight,
            }],
            skinPreview: {
              skinUrl: res.skinDataUrl,
              slim: res.project.variant === 'slim',
            },
          },
        }
        return success(data)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'skin_render',
    description:
      'Render a Minecraft Player Skin project into a 3D multi-angle character sheet (ISO Front-Right, ISO Back-Left, Front, Back) or single view / UV map, with interactive 3D preview support in chat.',
    inputSchema: skinRenderSchema,
    async run(raw, deps) {
      const input = parseInput('skin_render', skinRenderSchema, raw)
      if (!input.ok) return input.result
      const store = getSkinStudioStore(deps.changesRoot)
      const mode = input.data.mode ?? 'sheet'
      try {
        const { project, dataUrl } = await store.getFlattenedPng(input.data.id)
        const slim = project.variant === 'slim'
        const variantLabel = slim ? 'Slim (Alex 3px)' : 'Classic (Steve 4px)'

        if (mode === 'uv_map') {
          const { renderSkinSheetPreviewPng } = await import('@xmcl/model-studio')
          const uv = renderSkinSheetPreviewPng(project, true)
          const uvBase64 = Buffer.from(uv.png).toString('base64')
          const data: StudioVisualToolData = {
            id: project.id,
            name: project.name,
            variant: project.variant,
            mode: 'uv_map',
            width: uv.width,
            height: uv.height,
            __images: [{
              mimeType: 'image/png',
              data: uvBase64,
              label: `${project.name} (${variantLabel}) · UV Map`,
              width: uv.width,
              height: uv.height,
            }],
            presentation: {
              type: 'image-preview',
              title: `${project.name} · ${variantLabel}`,
              subtitle: `64×64 UV Map · ${project.layers.length} layers`,
              images: [{
                label: 'UV Map',
                src: `data:image/png;base64,${uvBase64}`,
                width: uv.width,
                height: uv.height,
              }],
              skinPreview: {
                skinUrl: dataUrl,
                slim,
              },
            },
          }
          return success(data)
        }

        if (!deps.renderModelPreview) {
          return failure(
            agentError(
              'unavailable',
              '3D skin preview renderer bridge is not attached in this host. Use mode="uv_map" or open the XMCL UI window.',
              { retryable: true },
            ),
          )
        }

        const rendered = await deps.renderModelPreview(
          {
            kind: 'skin',
            skinUrl: dataUrl,
            slim,
            mode,
            view: input.data.view,
            sizePx: input.data.size ?? 512,
            showOverlay: input.data.showOverlay ?? true,
          },
          deps.signal,
        )

        const data: StudioVisualToolData = {
          id: project.id,
          name: project.name,
          variant: project.variant,
          mode,
          views: rendered.views,
          width: rendered.width,
          height: rendered.height,
          layerCount: project.layers.length,
          __images: [{
            mimeType: 'image/png',
            data: rendered.data,
            label: `${project.name} (${variantLabel}) · ${rendered.views.join(', ')}`,
            width: rendered.width,
            height: rendered.height,
          }],
          presentation: {
            type: 'image-preview',
            title: `${project.name} · ${variantLabel}`,
            subtitle: `${rendered.views.join(' · ')} · ${project.layers.length} layers`,
            images: [{
              label: `${project.name} (${mode})`,
              src: `data:image/png;base64,${rendered.data}`,
              width: rendered.width,
              height: rendered.height,
            }],
            skinPreview: {
              skinUrl: dataUrl,
              slim,
            },
          },
        }
        return success(data)
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
  {
    name: 'skin_save',
    description:
      'Save a flattened 64×64 Player Skin PNG to XMCL Local Closet (for local browsing & re-editing), export to a local PNG file, and/or upload directly to a signed-in Minecraft user account (Microsoft / Yggdrasil / Offline) with the correct Classic or Slim arm variant.',
    inputSchema: skinSaveSchema,
    async run(raw, deps) {
      const input = parseInput('skin_save', skinSaveSchema, raw)
      if (!input.ok) return input.result
      const store = getSkinStudioStore(deps.changesRoot)
      const { id, target } = input.data
      try {
        const { project, filePath, png, dataUrl } = await store.writeTempPng(id)
        const slim = project.variant === 'slim'
        const displayName = input.data.name?.trim() || project.name

        if (target === 'file') {
          if (!input.data.outputPath) {
            return failure(agentError('validation', 'skin_save target="file" requires "outputPath".', { retryable: true }))
          }
          let dest = input.data.outputPath
          if (!isAbsolute(dest)) {
            const ctx = await resolveInstanceContext(deps, input.data.instanceId)
            if ('ok' in ctx) return ctx
            dest = resolve(ctx.instancePath, dest)
          }
          if (!dest.toLowerCase().endsWith('.png')) dest += '.png'
          await ensureDir(dirname(dest))
          await writeFile(dest, Buffer.from(png))
          return success({
            id: project.id,
            target: 'file',
            variant: project.variant,
            slim,
            outputPath: dest,
            bytes: png.byteLength,
          })
        }

        let closetResult: Record<string, unknown> | undefined
        let uploadResult: Record<string, unknown> | undefined

        if (target === 'closet' || target === 'closet_and_upload') {
          if (!deps.port.saveLocalSkin) {
            return failure(agentError('unavailable', 'Local skin closet is not available in this host.', { retryable: false }))
          }
          const saved = await deps.port.saveLocalSkin({
            name: displayName,
            source: filePath,
            slim,
          })
          let replacedOldId: string | undefined
          if (input.data.replaceClosetSkinId && deps.port.removeLocalSkin) {
            await deps.port.removeLocalSkin({ id: input.data.replaceClosetSkinId }).catch(() => undefined)
            replacedOldId = input.data.replaceClosetSkinId
          }
          let equippedAccount: string | undefined
          if (input.data.equipInCloset !== false && deps.port.setEquippedLocalSkin && deps.port.getAccountSkinDetails) {
            const accounts = await deps.port.getAccountSkinDetails({ userId: input.data.userId }).catch(() => [])
            const acct = accounts[0]
            if (acct) {
              await deps.port.setEquippedLocalSkin({ account: acct.userId, id: saved.id }).catch(() => undefined)
              equippedAccount = acct.userId
            }
          }
          closetResult = {
            closetSkinId: saved.id,
            name: saved.name,
            slim: saved.slim,
            url: saved.url,
            replacedOldId,
            equippedAccount,
          }
        }

        if (target === 'upload' || target === 'closet_and_upload') {
          if (!deps.port.uploadAccountSkin) {
            return failure(agentError('unavailable', 'Account skin upload is not available in this host.', { retryable: false }))
          }
          const uploaded = await deps.port.uploadAccountSkin({
            userId: input.data.userId,
            gameProfileId: input.data.gameProfileId,
            skinUrl: dataUrl,
            slim,
          })
          if (closetResult && typeof closetResult.closetSkinId === 'string' && deps.port.setEquippedLocalSkin) {
            await deps.port.setEquippedLocalSkin({ account: uploaded.userId, id: closetResult.closetSkinId }).catch(() => undefined)
            closetResult.equippedAccount = uploaded.userId
          }
          uploadResult = uploaded
        }

        return success({
          id: project.id,
          name: displayName,
          target,
          variant: project.variant,
          slim,
          closet: closetResult,
          upload: uploadResult,
          tip: target === 'closet'
            ? 'Saved to XMCL Local Closet. You can open the User / Skin page to preview it or call skin_save with target="upload" to apply it to your Minecraft account.'
            : 'Uploaded to the Minecraft account! Restart or rejoin the game to see the updated skin in-world.',
        })
      } catch (error) {
        return caughtStudioError(error)
      }
    },
  },
]
