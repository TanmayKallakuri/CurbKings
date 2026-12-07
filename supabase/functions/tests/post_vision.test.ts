import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { categoryFromLabels } from '../_shared/categories.ts'
import { analyzePhoto, isUnsafe, parseVisionResponse } from '../_shared/vision.ts'
import type { VisionLikelihood, VisionResult } from '../_shared/contracts.ts'

const fixture = async (name: string) =>
  JSON.parse(await Deno.readTextFile(new URL(`./fixtures/vision_${name}.json`, import.meta.url)))
const categoryFor = async (name: string) =>
  categoryFromLabels(parseVisionResponse(await fixture(name)).labels)

Deno.test('fixtures map to categories', async () => {
  assertEquals(await categoryFor('couch'), 'furniture')
  assertEquals(await categoryFor('lamp'), 'decor')
  assertEquals(await categoryFor('bicycle'), 'sports')
  assertEquals(await categoryFor('plant_on_curb'), 'plants')
})

Deno.test('flyer and selfie are not items', async () => {
  assertEquals(await categoryFor('flyer'), null)
  assertEquals(await categoryFor('selfie'), null)
})

Deno.test('labels under the score floor are skipped, next match wins', async () => {
  assertEquals(await categoryFor('low_score_then_match'), 'furniture') // Table 0.61, Chair 0.59 skipped
  assertEquals(categoryFromLabels([{ description: 'Couch', score: 0.59 }]), null)
  assertEquals(categoryFromLabels([{ description: 'Couch', score: 0.6 }]), 'furniture')
})

Deno.test('first match in Vision order wins, matching is case insensitive', () => {
  assertEquals(
    categoryFromLabels([
      { description: 'bicycle', score: 0.9 },
      { description: 'FURNITURE', score: 0.99 },
    ]),
    'sports',
  )
  assertEquals(categoryFromLabels([{ description: 'chest OF drawers', score: 0.9 }]), 'furniture')
  assertEquals(categoryFromLabels([]), null)
})

const safe = (over: Partial<VisionResult['safeSearch']> = {}): VisionResult['safeSearch'] => ({
  adult: 'VERY_UNLIKELY',
  violence: 'VERY_UNLIKELY',
  racy: 'VERY_UNLIKELY',
  medical: 'VERY_UNLIKELY',
  spoof: 'VERY_UNLIKELY',
  ...over,
})

Deno.test('adult, violence, medical block at LIKELY and above only', () => {
  for (const field of ['adult', 'violence', 'medical'] as const) {
    const below: VisionLikelihood[] = ['UNKNOWN', 'VERY_UNLIKELY', 'UNLIKELY', 'POSSIBLE']
    for (const level of below) assertEquals(isUnsafe(safe({ [field]: level })), false, `${field} ${level}`)
    for (const level of ['LIKELY', 'VERY_LIKELY'] as const) {
      assertEquals(isUnsafe(safe({ [field]: level })), true, `${field} ${level}`)
    }
  }
})

Deno.test('racy blocks only at VERY_LIKELY', () => {
  for (const level of ['UNKNOWN', 'VERY_UNLIKELY', 'UNLIKELY', 'POSSIBLE', 'LIKELY'] as const) {
    assertEquals(isUnsafe(safe({ racy: level })), false, `racy ${level}`)
  }
  assertEquals(isUnsafe(safe({ racy: 'VERY_LIKELY' })), true)
})

Deno.test('spoof never blocks', () => {
  assertEquals(isUnsafe(safe({ spoof: 'VERY_LIKELY' })), false)
})

Deno.test('unsafe fixture sets unsafe', async () => {
  assertEquals(parseVisionResponse(await fixture('unsafe_adult')).unsafe, true)
  assertEquals(parseVisionResponse(await fixture('couch')).unsafe, false)
})

Deno.test('parse rejects an error or missing safe search instead of passing', () => {
  assert(
    (() => {
      try {
        parseVisionResponse({ responses: [{ error: { code: 3, message: 'bad image' } }] })
      } catch (e) {
        return String(e).includes('vision_error_3')
      }
      return false
    })(),
  )
  assertEquals(
    (() => {
      try {
        parseVisionResponse({ responses: [{ labelAnnotations: [] }] })
      } catch (e) {
        return (e as Error).message
      }
      return null
    })(),
    'vision_missing_safe_search',
  )
})

Deno.test('analyzePhoto sends one annotate request with both features', async () => {
  const realFetch = globalThis.fetch
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const canned = await fixture('couch')
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body)) })
    return Promise.resolve(Response.json(canned))
  }) as typeof fetch
  Deno.env.set('GOOGLE_VISION_API_KEY', 'test-key')
  try {
    const result = await analyzePhoto(new Uint8Array([1, 2, 3]))
    assertEquals(calls.length, 1)
    assert(calls[0].url.startsWith('https://vision.googleapis.com/v1/images:annotate?key='))
    const req = (calls[0].body.requests as Array<Record<string, unknown>>)[0]
    assertEquals(req.image, { content: 'AQID' })
    assertEquals(req.features, [
      { type: 'SAFE_SEARCH_DETECTION' },
      { type: 'LABEL_DETECTION', maxResults: 10 },
    ])
    assertEquals(result.unsafe, false)
    assertEquals(result.labels[0], { description: 'Couch', score: 0.97 })
  } finally {
    globalThis.fetch = realFetch
    Deno.env.delete('GOOGLE_VISION_API_KEY')
  }
})

Deno.test('analyzePhoto throws on HTTP failure without leaking the key', async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (() => Promise.resolve(new Response('nope', { status: 403 }))) as typeof fetch
  Deno.env.set('GOOGLE_VISION_API_KEY', 'secret-key-123')
  try {
    const err = await assertRejects(() => analyzePhoto(new Uint8Array([1])))
    assertEquals((err as Error).message, 'vision_http_403')
  } finally {
    globalThis.fetch = realFetch
    Deno.env.delete('GOOGLE_VISION_API_KEY')
  }
})

Deno.test('analyzePhoto hides the request URL when the network call fails', async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = ((input: string | URL | Request) =>
    Promise.reject(new TypeError(`error sending request for url (${String(input)})`))) as typeof fetch
  Deno.env.set('GOOGLE_VISION_API_KEY', 'secret-key-123')
  try {
    const err = await assertRejects(() => analyzePhoto(new Uint8Array([1])))
    assertEquals((err as Error).message, 'vision_network_error')
    assert(!String((err as Error).stack).includes('secret-key-123'))
  } finally {
    globalThis.fetch = realFetch
    Deno.env.delete('GOOGLE_VISION_API_KEY')
  }
})
