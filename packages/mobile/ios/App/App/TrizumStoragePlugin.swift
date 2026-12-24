import Capacitor
import Foundation

@objc(TrizumStoragePlugin)
public class TrizumStoragePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TrizumStoragePlugin"
    public let jsName = "TrizumStorage"
    public let pluginMethods: [CAPPluginMethod] = ["read", "write", "remove", "readSession", "writeSession"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private let queue = DispatchQueue(label: "app.trizum.storage")

    private func perform(_ call: CAPPluginCall, _ operation: @escaping () throws -> [String: Any]) {
        queue.async {
            do {
                call.resolve(try operation())
            } catch {
                call.reject("Native storage operation failed", nil, error)
            }
        }
    }

    private func execute(_ call: CAPPluginCall, _ operation: String) {
        perform(call) {
            var request: [String: Any] = call.jsObjectRepresentation
            request["operation"] = operation
            return ["entries": try TrizumStore.execute(request)]
        }
    }

    @objc public func read(_ call: CAPPluginCall) { execute(call, "read") }
    @objc public func write(_ call: CAPPluginCall) { execute(call, "write") }
    @objc public func remove(_ call: CAPPluginCall) { execute(call, "remove") }

    @objc public func readSession(_ call: CAPPluginCall) {
        perform(call) {
            guard let token = try TrizumStore.readSession() else { return [:] }
            return ["token": token]
        }
    }

    @objc public func writeSession(_ call: CAPPluginCall) {
        perform(call) {
            try TrizumStore.writeSession(call.getString("token"))
            return [:]
        }
    }
}
