import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { FUNCTION_ERROR_CODES, type FunctionErrorCode } from '@/contracts'

export class ApiError extends Error {
  constructor(
    readonly kind: 'network' | 'server',
    readonly code: FunctionErrorCode | null,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const CONNECTION_MESSAGE = 'Something went wrong. Check your connection and try again.'
const GENERIC_MESSAGE = 'Something went wrong on our side. Try again in a minute.'
const NOT_SET_UP_MESSAGE = "Photo checks aren't set up yet, so posting is off for now."

const SERVER_MESSAGES: Record<FunctionErrorCode, string> = {
  bad_request: "Curb couldn't send that. Update the app and try again.",
  unauthorized: 'Your session ended. Close Curb, open it again, then try once more.',
  device_not_found: "This device isn't set up yet. Close Curb, open it again, then try once more.",
  integrity_failed: "This device couldn't be verified.",
  internal_error: GENERIC_MESSAGE,
  vision_key_missing: NOT_SET_UP_MESSAGE,
  gemini_key_missing: NOT_SET_UP_MESSAGE,
  vision_provider_invalid: NOT_SET_UP_MESSAGE,
  vision_unavailable: "We couldn't check your photo just now. Try again in a minute.",
}

function isKnownCode(value: unknown): value is FunctionErrorCode {
  return typeof value === 'string' && (FUNCTION_ERROR_CODES as readonly string[]).includes(value)
}

async function readCode(context: unknown): Promise<FunctionErrorCode | null> {
  const response = context as Partial<Response> | null | undefined
  let code: unknown = null
  try {
    // text() then parse: an HTML or empty body from a gateway must not throw here.
    const body: unknown = JSON.parse((await response?.text?.()) ?? '')
    if (typeof body === 'object' && body !== null) code = (body as { error?: unknown }).error
  } catch {
    code = null
  }
  if (isKnownCode(code)) return code
  // The auth layer in front of the functions answers 401 with its own body shape.
  return response?.status === 401 ? 'unauthorized' : null
}

export async function toApiError(error: unknown): Promise<ApiError> {
  const message = error instanceof Error ? error.message : String(error)
  if (error instanceof FunctionsFetchError) return new ApiError('network', null, message)
  if (error instanceof FunctionsHttpError) {
    return new ApiError('server', await readCode(error.context), message)
  }
  return new ApiError('server', null, message)
}

export function isServerError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.kind === 'server'
}

export function errorMessage(error: unknown): string {
  if (!isServerError(error)) return CONNECTION_MESSAGE
  return error.code ? SERVER_MESSAGES[error.code] : GENERIC_MESSAGE
}
