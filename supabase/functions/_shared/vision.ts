import { analyzeWithGemini } from './gemini.ts'
import type { VisionLabel, VisionLikelihood, VisionResult } from './contracts.ts'

const ANNOTATE_URL = 'https://vision.googleapis.com/v1/images:annotate'
const LIKELY: VisionLikelihood[] = ['LIKELY', 'VERY_LIKELY']

export function isUnsafe(s: VisionResult['safeSearch']): boolean {
  return LIKELY.includes(s.adult) || LIKELY.includes(s.violence) ||
    LIKELY.includes(s.medical) || s.racy === 'VERY_LIKELY'
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

type AnnotateResponse = {
  responses?: Array<{
    error?: { code?: number; message?: string }
    safeSearchAnnotation?: Partial<Record<keyof VisionResult['safeSearch'], VisionLikelihood>>
    labelAnnotations?: Array<{ description?: string; score?: number }>
  }>
}

export function parseVisionResponse(json: AnnotateResponse): VisionResult {
  const r = json.responses?.[0]
  if (!r) throw new Error('vision_empty_response')
  if (r.error) throw new Error(`vision_error_${r.error.code ?? 'unknown'}: ${r.error.message ?? ''}`)
  const s = r.safeSearchAnnotation
  if (!s) throw new Error('vision_missing_safe_search')

  const safeSearch: VisionResult['safeSearch'] = {
    adult: s.adult ?? 'UNKNOWN',
    violence: s.violence ?? 'UNKNOWN',
    racy: s.racy ?? 'UNKNOWN',
    medical: s.medical ?? 'UNKNOWN',
    spoof: s.spoof ?? 'UNKNOWN',
  }
  const labels: VisionLabel[] = (r.labelAnnotations ?? [])
    .filter((l) => typeof l.description === 'string')
    .map((l) => ({ description: l.description as string, score: l.score ?? 0 }))

  return { safeSearch, labels, unsafe: isUnsafe(safeSearch) }
}

async function analyzeWithGoogleVision(jpegBytes: Uint8Array): Promise<VisionResult> {
  const key = Deno.env.get('GOOGLE_VISION_API_KEY')
  if (!key) throw new Error('vision_key_missing')

  const url = Deno.env.get('GOOGLE_VISION_API_URL') || ANNOTATE_URL
  let res: Response
  try {
    res = await fetch(`${url}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [{
          image: { content: toBase64(jpegBytes) },
          features: [
            { type: 'SAFE_SEARCH_DETECTION' },
            { type: 'LABEL_DETECTION', maxResults: 10 },
          ],
        }],
      }),
    })
  } catch {
    // The runtime's fetch error text can include the request URL, which carries the key.
    throw new Error('vision_network_error')
  }
  if (!res.ok) throw new Error(`vision_http_${res.status}`)
  return parseVisionResponse(await res.json())
}

export async function analyzePhoto(jpegBytes: Uint8Array): Promise<VisionResult> {
  const provider = Deno.env.get('VISION_PROVIDER') || 'google_vision'
  if (provider === 'google_vision') return await analyzeWithGoogleVision(jpegBytes)
  if (provider === 'gemini') {
    const result = await analyzeWithGemini(jpegBytes)
    return { ...result, unsafe: result.blocked || isUnsafe(result.safeSearch) }
  }
  throw new Error('vision_provider_invalid')
}
