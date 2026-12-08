import { ShaderPackLangEntry } from '@xmcl/runtime-api'
import { Type } from '@earendil-works/pi-ai'
import {
  SHADER_LANG_MAX_PARALLELISM,
  SHADER_LANG_SUBMIT_TOOL,
  ShaderLangBatch,
  applyShaderLangTranslations,
  buildShaderLangPrompt,
  createShaderLangBatches,
  prepareShaderLangEntries,
  readShaderLangTranslations,
} from '@/util/shaderPackLangClient'
import { computed } from 'vue'
import { runOneShotToolCall } from './oneShot'
import { useAgentSettings } from './settings'

export interface ShaderLangTranslateOptions {
  /** 用于标识光影包上下文的稳定键，通常是光影包路径 */
  scopeKey: string
  entries: ShaderPackLangEntry[]
  sourceLocale: string
  targetLocale: string
  /** 并行 worker 数，1–5 */
  parallelism: number
  /** 每批条数上限，实际还会受字符量上限约束 */
  batchSize: number
  onProgress?: (done: number, total: number) => void
}

export interface ShaderLangTranslateResult {
  /** 与输入顺序、键完全一致的条目 */
  entries: ShaderPackLangEntry[]
  /** 实际送去翻译的条目数 */
  translated: number
  /** 无需翻译而原样保留的条目数 */
  skipped: number
}

const SHADER_LANG_TOOL = {
  name: SHADER_LANG_SUBMIT_TOOL,
  description: 'Submit the translated entries of this batch. Call this exactly once, as the last step.',
  parameters: Type.Object({
    entries: Type.Array(
      Type.Object({
        key: Type.String({ description: 'The original key, unchanged.' }),
        value: Type.String({ description: 'The translated value. Keep ⟦XMCLn⟧ tokens untouched.' }),
      }),
      { description: 'Every input entry of this batch, translated, with the key unchanged.' },
    ),
  }),
}

function createCancelledError() {
  const error = new Error('Translation cancelled')
  error.name = 'ShaderLangTranslationCancelled'
  return error
}

/**
 * 光影语言文件 AI 翻译调度器。
 *
 * 使用无状态的 `runOneShotToolCall` 并行处理批次（最多 `min(并行数, 批次数, 5)` 并发），
 * 不创建持久化会话也不写历史。结果只通过 `submit_translated_lang` 工具获取。
 */
export function useShaderLangTranslateAgent() {
  const settings = useAgentSettings()
  let active: AbortController | undefined

  /**
   * 翻译单批；失败时重试一次，两次都失败则抛出最后一次错误。
   */
  async function translateBatch(
    workerIndex: number,
    options: ShaderLangTranslateOptions,
    batch: ShaderLangBatch,
    signal: AbortSignal,
  ): Promise<ShaderPackLangEntry[]> {
    const prompt = buildShaderLangPrompt({
      sourceLocale: options.sourceLocale,
      targetLocale: options.targetLocale,
      batch,
    })

    let lastError: unknown
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw createCancelledError()
      try {
        const args = await runOneShotToolCall<{ entries?: { key?: unknown; value?: unknown }[] }>({
          agentId: 'shader-lang',
          role: 'shader-lang-main',
          locale: 'en',
          sessionContext: {
            shaderLangContext: [
              `Shader pack: ${options.scopeKey}`,
              `Parallel worker: ${workerIndex + 1}/${SHADER_LANG_MAX_PARALLELISM}`,
              'You translate Minecraft shader pack .lang values. Only the provided tool result is used by the launcher.',
            ].join('\n'),
          },
          tool: SHADER_LANG_TOOL,
          userPrompt: prompt,
          settings,
          signal,
        })
        if (signal.aborted) throw createCancelledError()
        const captured = Array.isArray(args?.entries)
          ? args.entries.map(entry => ({ key: String(entry?.key ?? ''), value: String(entry?.value ?? '') }))
          : undefined
        if (!captured) {
          lastError = new Error('The AI did not submit any translation')
          continue
        }
        return readShaderLangTranslations(captured, batch.entries)
      } catch (e) {
        if (signal.aborted) throw createCancelledError()
        lastError = e
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Translation batch failed')
  }

  /**
   * 并行翻译全部条目。
   */
  async function translateAll(options: ShaderLangTranslateOptions): Promise<ShaderLangTranslateResult> {
    if (active) throw new Error('A shader translation is still running')
    const controller = new AbortController()
    active = controller
    try {
      return await runTranslation(options, controller.signal)
    } finally {
      active = undefined
    }
  }

  async function runTranslation(options: ShaderLangTranslateOptions, signal: AbortSignal): Promise<ShaderLangTranslateResult> {
    const prepared = prepareShaderLangEntries(options.entries)
    if (prepared.items.length === 0) {
      return { entries: options.entries, translated: 0, skipped: prepared.skipped }
    }

    const batches = createShaderLangBatches(prepared.items, options.batchSize)
    const workerCount = Math.max(1, Math.min(options.parallelism, batches.length, SHADER_LANG_MAX_PARALLELISM))
    const total = prepared.items.length
    const translations = new Map<string, string>()
    let done = 0
    let nextBatch = 0
    let failure: unknown

    // JS 单线程保证 `nextBatch++` 不会重复分配同一批
    const runWorker = async (workerIndex: number) => {
      while (!signal.aborted && !failure) {
        const cursor = nextBatch++
        if (cursor >= batches.length) return
        const batch = batches[cursor]
        try {
          const result = await translateBatch(workerIndex, options, batch, signal)
          if (signal.aborted) return
          for (const entry of result) translations.set(entry.key, entry.value)
          done += batch.entries.length
          options.onProgress?.(done, total)
        } catch (e) {
          failure = e
          return
        }
      }
    }

    await Promise.all(Array.from({ length: workerCount }, (_, index) => runWorker(index)))
    if (signal.aborted) throw createCancelledError()
    if (failure) throw failure
    if (translations.size !== prepared.items.length) {
      throw new Error('The AI returned an incomplete translation')
    }

    return {
      entries: applyShaderLangTranslations(options.entries, translations),
      translated: prepared.items.length,
      skipped: prepared.skipped,
    }
  }

  /** 取消所有进行中的请求；不写回任何内容 */
  function abort() {
    active?.abort()
  }

  return {
    available: computed(() => settings.configured.value),
    translateAll,
    abort,
  }
}
