import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { analyzePhoto } from '../_shared/vision.ts'
import { categoryFromLabels } from '../_shared/categories.ts'

const fixture = async (name: string) =>
  JSON.parse(await Deno.readTextFile(new URL(`./fixtures/gemini_${name}.json`, import.meta.url)))

const KEY = 'gem-secret-key-123'
type Call = { url: string; headers: Headers; body: Record<string, unknown> }

async function withEnv<T>(env: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const names = ['VISION_PROVIDER', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_API_URL',
    'GOOGLE_VISION_API_KEY', 'GOOGLE_VISION_API_URL']
  const saved = names.map((n) => [n, Deno.env.get(n)] as const)
  for (const n of names) Deno.env.delete(n)
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v)
  try {
    return await fn()
  } finally {
    for (const [n, v] of saved) v === undefined ? Deno.env.delete(n) : Deno.env.set(n, v)
  }
}

async function stubFetch<T>(
  respond: (call: Call) => Response | Promise<Response>,
  fn: (calls: Call[]) => Promise<T>,
): Promise<T> {
  const real = globalThis.fetch
  const calls: Call[] = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = {
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    }
    calls.push(call)
    return await respond(call)
  }) as typeof fetch
  try {
    return await fn(calls)
  } finally {
    globalThis.fetch = real
  }
}

const gemini = (extra: Record<string, string> = {}) => ({
  VISION_PROVIDER: 'gemini', GEMINI_API_KEY: KEY, ...extra,
})
const photo = new Uint8Array([1, 2, 3])

Deno.test('couch becomes furniture', async () => {
  const canned = await fixture('couch')
  await withEnv(gemini(), () =>
    stubFetch(() => Response.json(canned), async () => {
      const r = await analyzePhoto(photo)
      assertEquals(r.unsafe, false)
      assertEquals(r.safeSearch.spoof, 'UNKNOWN')
      assertEquals(categoryFromLabels(r.labels), 'furniture')
    }))
})

Deno.test('selfie (is_item false) yields no labels, so not an item', async () => {
  const canned = await fixture('selfie')
  await withEnv(gemini(), () =>
    stubFetch(() => Response.json(canned), async () => {
      const r = await analyzePhoto(photo)
      assertEquals(r.labels, [])
      assertEquals(categoryFromLabels(r.labels), null)
      assertEquals(r.unsafe, false)
    }))
})

Deno.test('unsafe likelihoods mark unsafe', async () => {
  const canned = await fixture('unsafe')
  await withEnv(gemini(), () =>
    stubFetch(() => Response.json(canned), async () => {
      assertEquals((await analyzePhoto(photo)).unsafe, true)
    }))
})

Deno.test('prompt-level and candidate-level safety blocks are unsafe', async () => {
  for (const name of ['blocked_prompt', 'blocked_finish']) {
    const canned = await fixture(name)
    await withEnv(gemini(), () =>
      stubFetch(() => Response.json(canned), async () => {
        const r = await analyzePhoto(photo)
        assertEquals(r.unsafe, true, name)
        assertEquals(r.labels, [])
      }))
  }
})

Deno.test('HTTP 429 and 500 throw fixed messages', async () => {
  for (const status of [429, 500]) {
    await withEnv(gemini(), () =>
      stubFetch(() => new Response(`quota text ${KEY}`, { status }), async () => {
        const err = await assertRejects(() => analyzePhoto(photo))
        assertEquals((err as Error).message, `gemini_http_${status}`)
      }))
  }
})

Deno.test('network failure message carries neither key nor URL', async () => {
  await withEnv(gemini(), () =>
    stubFetch(
      (call) => {
        throw new TypeError(`error sending request for url (${call.url}) key ${KEY}`)
      },
      async () => {
        const err = await assertRejects(() => analyzePhoto(photo))
        const msg = (err as Error).message
        assertEquals(msg, 'gemini_network_error')
        assert(!msg.includes(KEY) && !msg.includes('http'))
      },
    ))
})

Deno.test('malformed, empty and non-JSON replies throw gemini_bad_response', async () => {
  const bodies: unknown[] = [
    await fixture('malformed'),
    await fixture('no_candidates'),
    { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"is_item":true}' }] } }] },
    { promptFeedback: { blockReason: 'OTHER' } },
  ]
  for (const b of bodies) {
    await withEnv(gemini(), () =>
      stubFetch(() => Response.json(b), async () => {
        const err = await assertRejects(() => analyzePhoto(photo))
        assertEquals((err as Error).message, 'gemini_bad_response')
      }))
  }
  await withEnv(gemini(), () =>
    stubFetch(() => new Response('<html>', { status: 200 }), async () => {
      const err = await assertRejects(() => analyzePhoto(photo))
      assertEquals((err as Error).message, 'gemini_bad_response')
    }))
})

Deno.test('labels outside the vocabulary are dropped and scores clamped', async () => {
  const canned = await fixture('out_of_vocab')
  await withEnv(gemini(), () =>
    stubFetch(() => Response.json(canned), async () => {
      const r = await analyzePhoto(photo)
      assertEquals(r.labels, [{ description: 'Lamp', score: 1 }])
    }))
})

Deno.test('key goes in the header, not the URL; request shape', async () => {
  const canned = await fixture('couch')
  await withEnv(gemini({ GEMINI_MODEL: 'test-model', GEMINI_API_URL: 'http://stub.local/models/' }), () =>
    stubFetch(() => Response.json(canned), async (calls) => {
      await analyzePhoto(photo)
      assertEquals(calls.length, 1)
      const c = calls[0]
      assertEquals(c.url, 'http://stub.local/models/test-model:generateContent')
      assert(!c.url.includes(KEY))
      assertEquals(c.headers.get('x-goog-api-key'), KEY)
      const body = c.body as {
        contents: Array<{ parts: Array<Record<string, unknown>> }>
        generationConfig: Record<string, unknown>
      }
      assertEquals(body.contents[0].parts[0], { inline_data: { mime_type: 'image/jpeg', data: 'AQID' } })
      assertEquals(body.generationConfig.temperature, 0)
      assertEquals(body.generationConfig.responseMimeType, 'application/json')
      assert(!JSON.stringify(body).includes(KEY))
    }))
})

Deno.test('missing Gemini key throws gemini_key_missing', async () => {
  await withEnv({ VISION_PROVIDER: 'gemini' }, async () => {
    const err = await assertRejects(() => analyzePhoto(photo))
    assertEquals((err as Error).message, 'gemini_key_missing')
  })
})

Deno.test('VISION_PROVIDER unset or google_vision still calls Google Vision', async () => {
  const vision = await Deno.readTextFile(new URL('./fixtures/vision_couch.json', import.meta.url))
  for (const env of [{} as Record<string, string>, { VISION_PROVIDER: 'google_vision' }]) {
    await withEnv({ ...env, GOOGLE_VISION_API_KEY: 'g-key' }, () =>
      stubFetch(() => Response.json(JSON.parse(vision)), async (calls) => {
        const r = await analyzePhoto(photo)
        assert(calls[0].url.startsWith('https://vision.googleapis.com/v1/images:annotate?key='))
        assertEquals(categoryFromLabels(r.labels), 'furniture')
      }))
  }
})

Deno.test('unknown provider throws', async () => {
  await withEnv({ VISION_PROVIDER: 'openai' }, async () => {
    const err = await assertRejects(() => analyzePhoto(photo))
    assertEquals((err as Error).message, 'vision_provider_invalid')
  })
})

Deno.test('every confirmed safety block reason and finish reason is unsafe', async () => {
  const bodies: unknown[] = []
  for (const r of ['SAFETY', 'PROHIBITED_CONTENT', 'IMAGE_SAFETY', 'BLOCKLIST']) {
    bodies.push({ promptFeedback: { blockReason: r } })
    bodies.push({ candidates: [{ finishReason: r }] })
  }
  for (const b of bodies) {
    await withEnv(gemini(), () =>
      stubFetch(() => Response.json(b), async () => {
        assertEquals((await analyzePhoto(photo)).unsafe, true, JSON.stringify(b))
      }))
  }
})

Deno.test('non-safety finish reasons fail closed with no unsafe verdict', async () => {
  for (const r of ['MAX_TOKENS', 'RECITATION', 'LANGUAGE', 'OTHER', 'SPII']) {
    await withEnv(gemini(), () =>
      stubFetch(() => Response.json({ candidates: [{ finishReason: r }] }), async () => {
        const err = await assertRejects(() => analyzePhoto(photo))
        assertEquals((err as Error).message, 'gemini_bad_response', r)
      }))
  }
  await withEnv(gemini(), () =>
    stubFetch(() => Response.json({ promptFeedback: { blockReason: 'BLOCK_REASON_UNSPECIFIED' } }), async () => {
      const err = await assertRejects(() => analyzePhoto(photo))
      assertEquals((err as Error).message, 'gemini_bad_response')
    }))
})
