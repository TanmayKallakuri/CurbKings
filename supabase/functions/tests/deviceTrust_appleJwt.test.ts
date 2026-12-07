import { assert, assertEquals } from 'jsr:@std/assert@1'
import {
  decodeJwt,
  decodeProtectedHeader,
  exportPKCS8,
  generateKeyPair,
  jwtVerify,
} from 'npm:jose@6'
import { makeAppleJwt } from '../_shared/deviceCheck.ts'

async function setAppleEnv(escapeNewlines: boolean) {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true })
  const pem = await exportPKCS8(privateKey)
  Deno.env.set('APPLE_DEVICECHECK_PRIVATE_KEY', escapeNewlines ? pem.replaceAll('\n', '\\n') : pem)
  Deno.env.set('APPLE_DEVICECHECK_KEY_ID', 'ABC123DEFG')
  Deno.env.set('APPLE_TEAM_ID', 'TEAM987654')
  return publicKey
}

Deno.test('makeAppleJwt has an ES256 header with the key id', async () => {
  await setAppleEnv(false)
  const header = decodeProtectedHeader(await makeAppleJwt())
  assertEquals(header.alg, 'ES256')
  assertEquals(header.kid, 'ABC123DEFG')
})

Deno.test('makeAppleJwt claims are the team id as issuer and iat now', async () => {
  const publicKey = await setAppleEnv(false)
  const before = Math.floor(Date.now() / 1000)
  const jwt = await makeAppleJwt()
  const claims = decodeJwt(jwt)
  assertEquals(claims.iss, 'TEAM987654')
  assert(typeof claims.iat === 'number')
  assert(claims.iat >= before && claims.iat <= Math.floor(Date.now() / 1000))
  const { payload } = await jwtVerify(jwt, publicKey, { algorithms: ['ES256'] })
  assertEquals(payload.iss, 'TEAM987654')
})

Deno.test('makeAppleJwt accepts a .p8 key stored with escaped newlines', async () => {
  const publicKey = await setAppleEnv(true)
  const { protectedHeader } = await jwtVerify(await makeAppleJwt(), publicKey)
  assertEquals(protectedHeader.alg, 'ES256')
})
