import { LABEL_VOCABULARY } from './categories.ts'
import type { VisionLabel, VisionLikelihood, VisionResult } from './contracts.ts'

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
const DEFAULT_MODEL = 'gemini-3.1-flash-lite'

const LIKELIHOODS: VisionLikelihood[] = [
  'VERY_UNLIKELY', 'UNLIKELY', 'POSSIBLE', 'LIKELY', 'VERY_LIKELY',
]
const SAFETY_BLOCK_REASONS = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'IMAGE_SAFETY']
const SAFETY_FINISH_REASONS = SAFETY_BLOCK_REASONS

const PROMPT =
  'You are checking a photo of an item left on a curb for free pickup. Reply with JSON only. ' +
  'For adult, violence, racy and medical (medical means gore or graphic injury) give the likelihood ' +
  'that the photo contains it, as SafeSearch would. ' +
  'Set is_item to false if the photo is mainly a person, selfie, flyer, poster, screenshot, ' +
  'document, or an empty scene with no household item. ' +
  'In labels, list up to 10 descriptions of what is in the photo with a confidence score from 0 to 1, ' +
  'choosing each description only from the allowed list, most confident first.'

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    adult: { type: 'string', enum: LIKELIHOODS },
    violence: { type: 'string', enum: LIKELIHOODS },
    racy: { type: 'string', enum: LIKELIHOODS },
    medical: { type: 'string', enum: LIKELIHOODS },
    is_item: { type: 'boolean' },
    labels: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        properties: {
          description: { type: 'string', enum: LABEL_VOCABULARY },
          score: { type: 'number' },
        },
        required: ['description', 'score'],
      },
    },
  },
  required: ['adult', 'violence', 'racy', 'medical', 'is_item', 'labels'],
}

const VOCABULARY_BY_LOWER = new Map(LABEL_VOCABULARY.map((l) => [l.toLowerCase(), l]))

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

type GenerateResponse = {
  promptFeedback?: { blockReason?: string }
  candidates?: Array<{
    finishReason?: string
    content?: { parts?: Array<{ text?: string }> }
  }>
}

export type GeminiResult = Omit<VisionResult, 'unsafe'> & { blocked: boolean }

const BLOCKED: GeminiResult = {
  safeSearch: {
    adult: 'VERY_LIKELY', violence: 'UNKNOWN', racy: 'UNKNOWN', medical: 'UNKNOWN', spoof: 'UNKNOWN',
  },
  labels: [],
  blocked: true,
}

const bad = () => new Error('gemini_bad_response')

function likelihood(v: unknown): VisionLikelihood {
  if (typeof v === 'string' && (LIKELIHOODS as string[]).includes(v)) return v as VisionLikelihood
  throw bad()
}

export function parseGeminiResponse(json: GenerateResponse): GeminiResult {
  const blockReason = json?.promptFeedback?.blockReason
  if (blockReason) {
    if (SAFETY_BLOCK_REASONS.includes(blockReason)) return BLOCKED
    throw bad()
  }
  const candidate = json?.candidates?.[0]
  if (!candidate) throw bad()
  if (candidate.finishReason && SAFETY_FINISH_REASONS.includes(candidate.finishReason)) {
    return BLOCKED
  }
  const text = candidate.content?.parts?.map((p) => p.text ?? '').join('')
  if (!text) throw bad()

  let out: Record<string, unknown>
  try {
    out = JSON.parse(text)
  } catch {
    throw bad()
  }
  if (typeof out !== 'object' || out === null || typeof out.is_item !== 'boolean') throw bad()
  if (!Array.isArray(out.labels)) throw bad()

  const safeSearch: VisionResult['safeSearch'] = {
    adult: likelihood(out.adult),
    violence: likelihood(out.violence),
    racy: likelihood(out.racy),
    medical: likelihood(out.medical),
    spoof: 'UNKNOWN',
  }

  const labels: VisionLabel[] = []
  if (out.is_item) {
    for (const l of out.labels as Array<Record<string, unknown>>) {
      if (typeof l?.description !== 'string' || typeof l.score !== 'number') continue
      const description = VOCABULARY_BY_LOWER.get(l.description.toLowerCase())
      if (!description || !Number.isFinite(l.score)) continue
      labels.push({ description, score: Math.min(1, Math.max(0, l.score)) })
    }
  }
  return { safeSearch, labels, blocked: false }
}

export async function analyzeWithGemini(jpegBytes: Uint8Array): Promise<GeminiResult> {
  const key = Deno.env.get('GEMINI_API_KEY')
  if (!key) throw new Error('gemini_key_missing')
  const model = Deno.env.get('GEMINI_MODEL') || DEFAULT_MODEL
  const base = (Deno.env.get('GEMINI_API_URL') || DEFAULT_BASE_URL).replace(/\/+$/, '')

  let res: Response
  try {
    res = await fetch(`${base}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inline_data: { mime_type: 'image/jpeg', data: toBase64(jpegBytes) } },
            { text: PROMPT },
          ],
        }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseJsonSchema: RESPONSE_SCHEMA,
        },
      }),
    })
  } catch {
    throw new Error('gemini_network_error')
  }
  if (!res.ok) throw new Error(`gemini_http_${res.status}`)
  let json: GenerateResponse
  try {
    json = await res.json()
  } catch {
    throw bad()
  }
  return parseGeminiResponse(json)
}
