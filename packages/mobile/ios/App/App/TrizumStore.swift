import Foundation
import Security

enum TrizumStore {
    static func execute(_ request: [String: Any]) throws -> [[String: String]] {
        let directory = try FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )

        let path = directory.appendingPathComponent("trizum.sqlite").path
        let json = try JSONSerialization.data(withJSONObject: request)
        guard let result = trizum_storage(path, String(decoding: json, as: UTF8.self))
        else { throw CocoaError(.fileReadUnknown) }
        defer { trizum_storage_free(result) }

        let data = Data(bytes: result, count: strlen(result))
        return try JSONDecoder().decode([[String: String]].self, from: data)
    }

    private static let session: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "app.trizum.session",
        kSecAttrAccount as String: "bearer"
    ]

    static func readSession() throws -> String? {
        var query = session
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let bytes = item as? Data else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    static func writeSession(_ token: String?) throws {
        var status: OSStatus
        if let token {
            let attributes: [String: Any] = [
                kSecValueData as String: Data(token.utf8),
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            ]
            status = SecItemUpdate(session as CFDictionary, attributes as CFDictionary)
            if status == errSecItemNotFound {
                status = SecItemAdd(session.merging(attributes) { _, new in new } as CFDictionary, nil)
            }
        } else {
            status = SecItemDelete(session as CFDictionary)
            if status == errSecItemNotFound { return }
        }
        guard status == errSecSuccess else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
    }
}
