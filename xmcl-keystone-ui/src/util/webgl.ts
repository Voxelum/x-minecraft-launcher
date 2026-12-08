export function isWebGLContextCreationError(error: unknown): boolean {
  return error instanceof Error && /^Error creating WebGL context(?: with your selected attributes)?\.$/.test(error.message)
}
