import * as AppIntegrity from '@expo/app-integrity'
import * as Application from 'expo-application'
import * as Crypto from 'expo-crypto'
import { Platform } from 'react-native'

import { requestHashInput, type DeviceAttestation } from '@/contracts'
import * as DeviceCheck from '../../modules/device-check'

const cloudProjectNumber = process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER ?? ''

let providerReady: Promise<boolean> | null = null

function warn(what: string, error: unknown) {
  console.warn(`${what} unavailable: ${error instanceof Error ? error.message : String(error)}`)
}

function prepareProvider(): Promise<boolean> {
  providerReady ??= AppIntegrity.prepareIntegrityTokenProviderAsync(cloudProjectNumber).then(
    () => true,
    (error: unknown) => {
      warn('Play Integrity', error)
      providerReady = null
      return false
    },
  )
  return providerReady
}

export async function prepareDeviceTrust(): Promise<void> {
  if (Platform.OS !== 'android') return
  await prepareProvider()
}

async function iosAttestation(): Promise<DeviceAttestation> {
  let deviceCheckToken = ''
  try {
    if (DeviceCheck.isSupported()) deviceCheckToken = await DeviceCheck.generateToken()
  } catch (error) {
    warn('DeviceCheck', error)
  }
  return { platform: 'ios', deviceCheckToken }
}

function androidId(): string {
  try {
    return Application.getAndroidId() ?? ''
  } catch {
    return ''
  }
}

async function androidAttestation(
  action: 'register' | 'create-post',
  parts: string[],
): Promise<DeviceAttestation> {
  const requestHash = (
    await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      requestHashInput(action, parts),
      { encoding: Crypto.CryptoEncoding.HEX },
    )
  ).toLowerCase()

  let integrityToken = ''
  if (await prepareProvider()) {
    try {
      integrityToken = await AppIntegrity.requestIntegrityCheckAsync(requestHash)
    } catch (error) {
      warn('Play Integrity', error)
      providerReady = null
    }
  }
  return { platform: 'android', integrityToken, androidId: androidId() }
}

export async function getAttestation(
  action: 'register' | 'create-post',
  parts: string[],
): Promise<DeviceAttestation> {
  if (Platform.OS === 'web') return { platform: 'web' }
  if (Platform.OS === 'ios') return await iosAttestation()
  return await androidAttestation(action, parts)
}
