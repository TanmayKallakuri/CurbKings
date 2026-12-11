import Constants from 'expo-constants'
import type { RegisterDeviceResponse } from '@/contracts'
import { registerDevice } from './api'
import { getAttestation } from './deviceTrust'

export async function registerWithPushToken(
  authUserId: string,
  pushToken: string | null,
): Promise<RegisterDeviceResponse> {
  const attestation = await getAttestation('register', [authUserId])
  return await registerDevice({
    platform: attestation.platform,
    pushToken,
    appVersion: Constants.expoConfig?.version ?? '0',
    attestation,
  })
}
