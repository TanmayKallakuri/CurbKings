import { assertEquals } from 'jsr:@std/assert@1'
import { errorBody, errorCodeFor, withErrorBody } from '../_shared/errorBody.ts'
import { FUNCTION_ERROR_CODES } from '../_shared/contracts.ts'

async function quietly<T>(run: () => Promise<T>): Promise<{ value: T; logged: string[] }> {
  const original = console.error
  const logged: string[] = []
  console.error = (...args: unknown[]) => logged.push(args.join(' '))
  try {
    return { value: await run(), logged }
  } finally {
    console.error = original
  }
}

Deno.test('setup errors keep their own code', () => {
  assertEquals(errorCodeFor(new Error('vision_key_missing')), 'vision_key_missing')
  assertEquals(errorCodeFor(new Error('gemini_key_missing')), 'gemini_key_missing')
  assertEquals(errorCodeFor(new Error('vision_provider_invalid')), 'vision_provider_invalid')
})

Deno.test('every other photo check failure becomes vision_unavailable', () => {
  for (
    const message of [
      'vision_network_error',
      'vision_http_429',
      'vision_empty_response',
      'vision_missing_safe_search',
      'vision_error_7: API key not valid. Please pass a valid API key.',
      'gemini_network_error',
      'gemini_http_503',
      'gemini_bad_response',
    ]
  ) {
    assertEquals(errorCodeFor(new Error(message)), 'vision_unavailable', message)
  }
})

Deno.test('anything else becomes internal_error', () => {
  assertEquals(errorCodeFor(new Error('Missing secrets: ANDROID_ID_PEPPER')), 'internal_error')
  assertEquals(errorCodeFor(new Error('')), 'internal_error')
  assertEquals(errorCodeFor({ message: 'relation "posts" does not exist', code: '42P01' }), 'internal_error')
  assertEquals(errorCodeFor({ message: 'gemini_key_missing' }), 'gemini_key_missing')
  assertEquals(errorCodeFor('a thrown string'), 'internal_error')
  assertEquals(errorCodeFor(null), 'internal_error')
  assertEquals(errorCodeFor(undefined), 'internal_error')
  assertEquals(errorCodeFor(new Error('not_a_vision_error but mentions vision_key_missing')), 'internal_error')
})

Deno.test('errorCodeFor only returns codes from the contract', () => {
  const codes: readonly string[] = FUNCTION_ERROR_CODES
  for (const message of ['vision_key_missing', 'gemini_http_500', 'boom', 'vision_provider_invalid']) {
    assertEquals(codes.includes(errorCodeFor(new Error(message))), true, message)
  }
})

Deno.test('errorBody is a JSON response with the code and status', async () => {
  const res = errorBody('device_not_found', 403)
  assertEquals(res.status, 403)
  assertEquals(res.headers.get('content-type'), 'application/json')
  assertEquals(await res.json(), { error: 'device_not_found' })
})

Deno.test('withErrorBody passes a normal response and its arguments through', async () => {
  const handler = withErrorBody('fn', (a: number, b: string) => Promise.resolve(Response.json({ a, b })))
  const res = await handler(1, 'two')
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { a: 1, b: 'two' })
})

Deno.test('withErrorBody turns a throw into a 500 with a code and logs the message once', async () => {
  const handler = withErrorBody('create-post', () => Promise.reject(new Error('gemini_key_missing')))
  const { value: res, logged } = await quietly(() => handler())
  assertEquals(res.status, 500)
  assertEquals(await res.json(), { error: 'gemini_key_missing' })
  assertEquals(logged, ['create-post failed: gemini_key_missing'])
})

Deno.test('withErrorBody does not send the error text to the client', async () => {
  const handler = withErrorBody('create-post', () => {
    throw new Error('vision_error_7: API key AIza-not-a-real-key is not valid')
  })
  const { value: res } = await quietly(() => Promise.resolve(handler()))
  const text = await res.text()
  assertEquals(text, '{"error":"vision_unavailable"}')
})
