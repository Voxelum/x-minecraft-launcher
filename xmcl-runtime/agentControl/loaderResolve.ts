export interface LoaderVersion {
  version: string
  stable?: boolean
  type?: string
}

export interface LoaderCatalog {
  fabric(): Promise<LoaderVersion[]>
  quilt(): Promise<LoaderVersion[]>
  forge(minecraft: string): Promise<LoaderVersion[]>
  neoForged(minecraft: string): Promise<string[]>
}

export interface ResolvedLoader {
  field: 'fabricLoader' | 'quiltLoader' | 'forge' | 'neoForged'
  from: string
  version: string
}

const sentinels = new Set(['latest', '*', 'stable'])

export function isLoaderSentinel(value: string | undefined) {
  return !!value && sentinels.has(value.trim().toLowerCase())
}

function fail(code: 'validation' | 'unavailable', message: string): never {
  throw Object.assign(new Error(message), { code, retryable: true })
}

function choose(versions: LoaderVersion[], label: string, example: string) {
  const chosen = versions.find((version) => version.stable || version.type === 'latest' || version.type === 'recommended') ?? versions[0]
  if (!chosen?.version) {
    fail(
      'unavailable',
      `No ${label} versions were returned, so "latest" was not stored. Send a concrete version such as "${example}".`,
    )
  }
  return chosen.version
}

export async function resolveLoaderSentinels<T extends {
  minecraft?: string
  fabricLoader?: string
  quiltLoader?: string
  forge?: string
  neoForged?: string
}>(input: T, catalog: LoaderCatalog | undefined): Promise<{ input: T; resolved: ResolvedLoader[] }> {
  const next = { ...input }
  const resolved: ResolvedLoader[] = []
  const needs = [
    isLoaderSentinel(input.fabricLoader),
    isLoaderSentinel(input.quiltLoader),
    isLoaderSentinel(input.forge),
    isLoaderSentinel(input.neoForged),
  ].some(Boolean)
  if (!needs) return { input, resolved }
  if (!catalog) {
    fail(
      'validation',
      'A loader value of "latest" cannot be resolved in this process. Send a concrete version such as fabricLoader "0.16.14".',
    )
  }

  if (isLoaderSentinel(input.fabricLoader)) {
    let versions: LoaderVersion[]
    try {
      versions = await catalog.fabric()
    } catch (error) {
      fail(
        'unavailable',
        `fabricLoader "${input.fabricLoader}" could not be resolved (${error instanceof Error ? error.message : String(error)}). Send a concrete version such as "0.16.14".`,
      )
    }
    const version = choose(versions, 'Fabric loader', '0.16.14')
    next.fabricLoader = version
    resolved.push({ field: 'fabricLoader', from: input.fabricLoader!, version })
  }
  if (isLoaderSentinel(input.quiltLoader)) {
    let versions: LoaderVersion[]
    try {
      versions = await catalog.quilt()
    } catch (error) {
      fail(
        'unavailable',
        `quiltLoader "${input.quiltLoader}" could not be resolved (${error instanceof Error ? error.message : String(error)}). Send a concrete Quilt loader version.`,
      )
    }
    const version = choose(versions, 'Quilt loader', '0.26.1')
    next.quiltLoader = version
    resolved.push({ field: 'quiltLoader', from: input.quiltLoader!, version })
  }
  if (isLoaderSentinel(input.forge)) {
    if (!input.minecraft) {
      fail(
        'validation',
        'forge "latest" needs minecraft, for example "1.20.1", because Forge versions belong to one Minecraft version. Send both, or send a concrete forge version.',
      )
    }
    let versions: LoaderVersion[]
    try {
      versions = await catalog.forge(input.minecraft)
    } catch (error) {
      fail(
        'unavailable',
        `forge "${input.forge}" for Minecraft ${input.minecraft} could not be resolved (${error instanceof Error ? error.message : String(error)}). Send a concrete Forge version.`,
      )
    }
    const version = choose(versions, 'Forge', '47.3.0')
    next.forge = version
    resolved.push({ field: 'forge', from: input.forge!, version })
  }
  if (isLoaderSentinel(input.neoForged)) {
    if (!input.minecraft) {
      fail(
        'validation',
        'neoForged "latest" needs minecraft, for example "1.21.1". Send both, or send a concrete NeoForge version.',
      )
    }
    let versions: string[]
    try {
      versions = await catalog.neoForged(input.minecraft)
    } catch (error) {
      fail(
        'unavailable',
        `neoForged "${input.neoForged}" for Minecraft ${input.minecraft} could not be resolved (${error instanceof Error ? error.message : String(error)}). Send a concrete NeoForge version.`,
      )
    }
    const version = versions.find((item) => item.length > 0)
    if (!version) {
      fail(
        'unavailable',
        `No NeoForge versions were returned for Minecraft ${input.minecraft}. Send a concrete neoForged version.`,
      )
    }
    next.neoForged = version
    resolved.push({ field: 'neoForged', from: input.neoForged!, version })
  }
  return { input: next, resolved }
}
