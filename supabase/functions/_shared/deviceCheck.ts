import { importPKCS8, SignJWT } from 'npm:jose@6'

const PRODUCTION_URL = 'https://api.devicecheck.apple.com'
const DEVELOPMENT_URL = 'https://api.development.devicecheck.apple.com'

export type TwoBits =
  | { found: true; bit0: boolean; bit1: boolean; lastUpdateTime: string | null }
  | { found: false }

function requireEnv(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not set`)
  return value
}

function baseUrl(): string {
  return Deno.env.get('APPLE_DEVICECHECK_ENV') === 'production' ? PRODUCTION_URL : DEVELOPMENT_URL
}

export async function makeAppleJwt(): Promise<string> {
  const pem = requireEnv('APPLE_DEVICECHECK_PRIVATE_KEY').replaceAll('\\n', '\n')
  const key = await importPKCS8(pem, 'ES256')
  return await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: requireEnv('APPLE_DEVICECHECK_KEY_ID') })
    .setIssuer(requireEnv('APPLE_TEAM_ID'))
    .setIssuedAt()
    .sign(key)
}

async function post(path: string, body: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${baseUrl()}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await makeAppleJwt()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      ...body,
      transaction_id: crypto.randomUUID(),
      timestamp: Date.now(),
    }),
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`DeviceCheck ${path} failed with HTTP ${res.status}: ${text.slice(0, 120)}`)
  }
  return text
}

export async function validateDeviceToken(token: string): Promise<void> {
  await post('/v1/validate_device_token', { device_token: token })
}

export function parseTwoBits(text: string): TwoBits {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { found: false }
  }
  if (typeof parsed !== 'object' || parsed === null || !('bit0' in parsed)) {
    return { found: false }
  }
  const bits = parsed as { bit0?: unknown; bit1?: unknown; last_update_time?: unknown }
  return {
    found: true,
    bit0: bits.bit0 === true,
    bit1: bits.bit1 === true,
    lastUpdateTime: typeof bits.last_update_time === 'string' ? bits.last_update_time : null,
  }
}

export async function queryTwoBits(token: string): Promise<TwoBits> {
  return parseTwoBits(await post('/v1/query_two_bits', { device_token: token }))
}

export async function updateTwoBits(token: string, bits: { bit0: boolean }): Promise<void> {
  await post('/v1/update_two_bits', { device_token: token, bit0: bits.bit0 })
}
