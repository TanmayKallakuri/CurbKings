import { assertEquals } from 'jsr:@std/assert@1'
import type { PushMessage } from '../_shared/contracts.ts'
import { fetchReceipts, sendPush } from '../_shared/push.ts'

type Call = { url: string; body: unknown }

function stubFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const original = globalThis.fetch
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), body: JSON.parse(String(init?.body)) }
    calls.push(call)
    return await handler(call)
  }
  return { calls, restore: () => (globalThis.fetch = original) }
}

const messages = (n: number): PushMessage[] =>
  Array.from({ length: n }, (_, i) => ({
    to: `token-${i}`,
    title: 't',
    body: 'b',
    data: { type: 'nudge', postId: `post-${i}` },
    channelId: 'nudges',
  }))

const echoTickets = (call: Call) =>
  Response.json({
    data: (call.body as PushMessage[]).map((m) => ({ status: 'ok', id: `id-${m.to}` })),
  })

Deno.test('sendPush chunks at 100 and keeps order', async () => {
  const stub = stubFetch(echoTickets)
  try {
    const results = await sendPush(messages(250))
    assertEquals(stub.calls.map((c) => (c.body as unknown[]).length), [100, 100, 50])
    assertEquals(results.length, 250)
    results.forEach((r, i) => assertEquals(r, { status: 'ok', id: `id-token-${i}` }))
  } finally {
    stub.restore()
  }
})

Deno.test('sendPush with no messages makes no request', async () => {
  const stub = stubFetch(echoTickets)
  try {
    assertEquals(await sendPush([]), [])
    assertEquals(stub.calls.length, 0)
  } finally {
    stub.restore()
  }
})

Deno.test('sendPush maps per-message errors and details.error', async () => {
  const stub = stubFetch(() =>
    Response.json({
      data: [
        { status: 'ok', id: 'a' },
        { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', message: 'no details' },
      ],
    })
  )
  try {
    assertEquals(await sendPush(messages(3)), [
      { status: 'ok', id: 'a' },
      { status: 'error', message: 'gone', error: 'DeviceNotRegistered' },
      { status: 'error', message: 'no details', error: null },
    ])
  } finally {
    stub.restore()
  }
})

Deno.test('sendPush turns a failed HTTP chunk into errors and carries on', async () => {
  let n = 0
  const stub = stubFetch((call) => (++n === 1 ? new Response('boom', { status: 503 }) : echoTickets(call)))
  try {
    const results = await sendPush(messages(150))
    assertEquals(results.length, 150)
    for (let i = 0; i < 100; i++) {
      assertEquals(results[i], { status: 'error', message: 'Expo responded with HTTP 503', error: null })
    }
    assertEquals(results[100], { status: 'ok', id: 'id-token-100' })
  } finally {
    stub.restore()
  }
})

Deno.test('sendPush turns a thrown fetch into errors', async () => {
  const stub = stubFetch(() => {
    throw new Error('network down')
  })
  try {
    assertEquals(await sendPush(messages(2)), [
      { status: 'error', message: 'network down', error: null },
      { status: 'error', message: 'network down', error: null },
    ])
  } finally {
    stub.restore()
  }
})

Deno.test('sendPush marks tickets missing from a short response as errors', async () => {
  const stub = stubFetch(() => Response.json({ data: [{ status: 'ok', id: 'only' }] }))
  try {
    const results = await sendPush(messages(2))
    assertEquals(results[0], { status: 'ok', id: 'only' })
    assertEquals(results[1].status, 'error')
  } finally {
    stub.restore()
  }
})

const echoReceipts = (call: Call) =>
  Response.json({
    data: Object.fromEntries(
      (call.body as { ids: string[] }).ids.map((id) => [id, { status: 'ok' }]),
    ),
  })

Deno.test('fetchReceipts chunks at 1000 and merges results', async () => {
  const stub = stubFetch(echoReceipts)
  try {
    const ids = Array.from({ length: 2100 }, (_, i) => `t${i}`)
    const receipts = await fetchReceipts(ids)
    assertEquals(stub.calls.map((c) => (c.body as { ids: string[] }).ids.length), [1000, 1000, 100])
    assertEquals(Object.keys(receipts).length, 2100)
    assertEquals(receipts['t2099'], { status: 'ok' })
  } finally {
    stub.restore()
  }
})

Deno.test('fetchReceipts maps errors and skips a failed chunk', async () => {
  let n = 0
  const stub = stubFetch((call) => {
    if (++n === 2) return new Response('nope', { status: 500 })
    if (n === 1) {
      return Response.json({
        data: {
          bad: { status: 'error', message: 'unregistered', details: { error: 'DeviceNotRegistered' } },
        },
      })
    }
    return echoReceipts(call)
  })
  try {
    const ids = ['bad', ...Array.from({ length: 1000 }, (_, i) => `x${i}`)]
    const receipts = await fetchReceipts(ids)
    assertEquals(receipts, {
      bad: { status: 'error', message: 'unregistered', error: 'DeviceNotRegistered' },
    })
  } finally {
    stub.restore()
  }
})
