import type { AttestationResult, DeviceAttestation } from './contracts.ts'

export function verifyAttestation(_input: {
  action: 'register' | 'create-post'
  parts: string[]
  attestation: DeviceAttestation
  device: { devicecheck_pending_ban: boolean } | null
}): Promise<AttestationResult> {
  throw new Error('not implemented')
}
