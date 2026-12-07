import { importPKCS8, SignJWT } from 'npm:jose@6'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REFRESH_MARGIN_MS = 60_000
const DEFAULT_EXPIRES_IN_SEC = 3600

type ServiceAccount = { client_email: string; private_key: string }
type CachedToken = { token: string; expiresAt: number }

const cache = new Map<string, CachedToken>()

function readServiceAccount(): ServiceAccount {
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON')
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set')
  let account: Partial<ServiceAccount>
  try {
    account = JSON.parse(raw)
  } catch {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON')
  }
  if (!account.client_email || !account.private_key) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON needs client_email and private_key')
  }
  return { client_email: account.client_email, private_key: account.private_key }
}

export async function getGoogleAccessToken(scope: string): Promise<string> {
  const cached = cache.get(scope)
  if (cached && Date.now() < cached.expiresAt - REFRESH_MARGIN_MS) return cached.token

  const account = readServiceAccount()
  const key = await importPKCS8(account.private_key, 'RS256')
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(account.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key)

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`Google token exchange failed with HTTP ${res.status}`)
  }
  const body = (await res.json()) as { access_token?: unknown; expires_in?: unknown }
  if (typeof body.access_token !== 'string' || !body.access_token) {
    throw new Error('Google token exchange returned no access_token')
  }
  const expiresInSec = typeof body.expires_in === 'number' && body.expires_in > 0
    ? body.expires_in
    : DEFAULT_EXPIRES_IN_SEC
  cache.set(scope, {
    token: body.access_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  })
  return body.access_token
}
