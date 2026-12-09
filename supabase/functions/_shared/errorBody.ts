import type { FunctionErrorBody, FunctionErrorCode } from './contracts.ts'

const PASS_THROUGH: readonly string[] = [
  'vision_key_missing',
  'gemini_key_missing',
  'vision_provider_invalid',
] satisfies FunctionErrorCode[]

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) return String(error.message)
  return String(error)
}

// Only fixed codes leave the server; the rest of an error message stays in the logs.
export function errorCodeFor(error: unknown): FunctionErrorCode {
  const message = messageOf(error)
  if (PASS_THROUGH.includes(message)) return message as FunctionErrorCode
  if (/^(vision|gemini)_/.test(message)) return 'vision_unavailable'
  return 'internal_error'
}

export function errorBody(code: FunctionErrorCode, status: number): Response {
  return Response.json({ error: code } satisfies FunctionErrorBody, { status })
}

export function withErrorBody<A extends unknown[]>(
  name: string,
  run: (...args: A) => Promise<Response>,
): (...args: A) => Promise<Response> {
  return async (...args) => {
    try {
      return await run(...args)
    } catch (error) {
      console.error(`${name} failed: ${messageOf(error)}`)
      return errorBody(errorCodeFor(error), 500)
    }
  }
}
