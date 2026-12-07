import type { DeviceAttestation } from '@/contracts'

export async function prepareDeviceTrust(): Promise<void> {
  throw new Error('not implemented')
}

export async function getAttestation(
  _action: 'register' | 'create-post',
  _parts: string[],
): Promise<DeviceAttestation> {
  throw new Error('not implemented')
}
