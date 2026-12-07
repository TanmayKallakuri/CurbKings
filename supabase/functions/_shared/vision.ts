import type { VisionResult } from './contracts.ts'

export function analyzePhoto(_jpegBytes: Uint8Array): Promise<VisionResult> {
  throw new Error('not implemented')
}
