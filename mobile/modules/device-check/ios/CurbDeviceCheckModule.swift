import DeviceCheck
import ExpoModulesCore

public class CurbDeviceCheckModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CurbDeviceCheck")

    Function("isSupported") { () -> Bool in
      return DCDevice.current.isSupported
    }

    AsyncFunction("generateToken") { () -> String in
      let token = try await DCDevice.current.generateToken()
      return token.base64EncodedString()
    }
  }
}
