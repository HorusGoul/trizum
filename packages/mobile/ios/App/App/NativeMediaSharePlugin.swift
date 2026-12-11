import Capacitor
import Foundation
import Photos
import UIKit

@objc(NativeMediaSharePlugin)
public class NativeMediaSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeMediaSharePlugin"
    public let jsName = "NativeMediaShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "writeShareImage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveImageToGallery", returnType: CAPPluginReturnPromise),
    ]

    private static let shareSubdir = "wrapped-share"
    private static let defaultFileName = "trizum-wrapped.png"

    @objc public func writeShareImage(_ call: CAPPluginCall) {
        guard let base64 = call.getString("base64"), !base64.isEmpty,
              let data = Data(base64Encoded: base64), !data.isEmpty
        else {
            call.reject("Invalid base64 image data")
            return
        }

        let fileName = Self.sanitizeFileName(call.getString("fileName"))

        DispatchQueue.global(qos: .userInitiated).async {
            let fileManager = FileManager.default
            let shareDir = fileManager.temporaryDirectory.appendingPathComponent(
                Self.shareSubdir,
                isDirectory: true
            )

            do {
                try fileManager.createDirectory(at: shareDir, withIntermediateDirectories: true)

                if let existing = try? fileManager.contentsOfDirectory(
                    at: shareDir,
                    includingPropertiesForKeys: nil
                ) {
                    for fileUrl in existing {
                        try? fileManager.removeItem(at: fileUrl)
                    }
                }

                let outputUrl = shareDir.appendingPathComponent(fileName)
                try data.write(to: outputUrl, options: .atomic)
                call.resolve(["uri": outputUrl.absoluteString])
            } catch {
                call.reject("Could not prepare image for sharing: \(error.localizedDescription)")
            }
        }
    }

    @objc public func saveImageToGallery(_ call: CAPPluginCall) {
        guard let base64 = call.getString("base64"), !base64.isEmpty,
              let data = Data(base64Encoded: base64), !data.isEmpty,
              UIImage(data: data) != nil
        else {
            call.reject("Invalid base64 image data")
            return
        }

        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("Photo library access denied")
                return
            }

            PHPhotoLibrary.shared().performChanges({
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: .photo, data: data, options: nil)
            }) { success, error in
                if success {
                    call.resolve(["saved": true])
                } else {
                    call.reject(error?.localizedDescription ?? "Could not save image to Photos")
                }
            }
        }
    }

    private static func sanitizeFileName(_ rawName: String?) -> String {
        guard let rawName else { return defaultFileName }

        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        let filtered = rawName
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .unicodeScalars
            .map { allowed.contains($0) ? Character($0) : "_" }
        let cleaned = String(filtered).drop(while: { $0 == "." })

        if cleaned.isEmpty {
            return defaultFileName
        }

        let name = String(cleaned)
        return name.lowercased().hasSuffix(".png") ? name : "\(name).png"
    }
}
