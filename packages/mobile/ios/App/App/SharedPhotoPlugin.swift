import Capacitor
import Foundation

@objc(SharedPhotoPlugin)
public class SharedPhotoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SharedPhotoPlugin"
    public let jsName = "SharedPhoto"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise)]
    private let queue = DispatchQueue(label: "app.trizum.sharedPhoto")

    @objc public func take(_ call: CAPPluginCall) {
        queue.async {
            do {
                guard let photo = try PhotoHandoff.take() else {
                    call.resolve([:])
                    return
                }
                call.resolve(["data": photo.base64EncodedString(), "type": "image/jpeg"])
            } catch {
                call.reject("Could not read the shared photo")
            }
        }
    }
}
