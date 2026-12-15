import Foundation

// The launch URL carries no photo data. Keep only the latest transfer in the
// protected App Group cache until the app claims it on launch or resume.
enum PhotoHandoff {
    private static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.trizum.capacitor")?
            .appendingPathComponent("Library/Caches/SharedReceipt.jpg")
    }

    static func send(_ data: Data) throws {
        guard let file else { throw CocoaError(.fileNoSuchFile) }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: file, options: [.atomic, .completeFileProtection])
    }

    static func take() throws -> Data? {
        guard let file, FileManager.default.fileExists(atPath: file.path) else { return nil }
        let claimed = file.deletingLastPathComponent().appendingPathComponent(UUID().uuidString)
        try FileManager.default.moveItem(at: file, to: claimed)
        defer { try? FileManager.default.removeItem(at: claimed) }
        let values = try claimed.resourceValues(forKeys: [.contentModificationDateKey])
        guard let date = values.contentModificationDate, abs(date.timeIntervalSinceNow) < 120 else { return nil }
        return try Data(contentsOf: claimed)
    }
}
