import { NativeModule, requireOptionalNativeModule } from 'expo'

declare class CurbDeviceCheckModule extends NativeModule {
  isSupported(): boolean
  generateToken(): Promise<string>
}

export default requireOptionalNativeModule<CurbDeviceCheckModule>('CurbDeviceCheck')
