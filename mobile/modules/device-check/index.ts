import CurbDeviceCheck from './src/CurbDeviceCheckModule'

function nativeModule() {
  if (!CurbDeviceCheck) throw new Error('DeviceCheck is only available on iOS')
  return CurbDeviceCheck
}

export function isSupported(): boolean {
  return nativeModule().isSupported()
}

export async function generateToken(): Promise<string> {
  return await nativeModule().generateToken()
}
