import { assertEquals, assertMatch } from 'jsr:@std/assert@1'
import { requestHashInput } from '../_shared/contracts.ts'
import { expectedRequestHash, hmacSha256Hex, sha256Hex } from '../_shared/attestation.ts'

Deno.test('requestHashInput joins the action and parts with pipes', () => {
  assertEquals(requestHashInput('register', ['user-1']), 'register|user-1')
  assertEquals(
    requestHashInput('create-post', ['user-1', 'user-1/p.jpg', '2026-12-06T18:00:00.000Z']),
    'create-post|user-1|user-1/p.jpg|2026-12-06T18:00:00.000Z',
  )
})

Deno.test('sha256Hex matches the FIPS 180-2 vector and is lowercase hex', async () => {
  assertEquals(
    await sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
})

Deno.test('expectedRequestHash is the SHA-256 of the request hash input', async () => {
  const hash = await expectedRequestHash('register', ['8a1f0c2e-0000-4000-8000-000000000001'])
  assertMatch(hash, /^[0-9a-f]{64}$/)
  assertEquals(hash, await sha256Hex('register|8a1f0c2e-0000-4000-8000-000000000001'))
})

Deno.test('hmacSha256Hex matches RFC 4231 test case 2', async () => {
  assertEquals(
    await hmacSha256Hex('Jefe', 'what do ya want for nothing?'),
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  )
})
