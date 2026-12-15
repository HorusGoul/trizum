import ImageIO
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private var started = false
    private let spinner = UIActivityIndicatorView(style: .large)

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true

        spinner.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
        spinner.autoresizingMask = [.flexibleLeftMargin, .flexibleRightMargin, .flexibleTopMargin, .flexibleBottomMargin]
        view.addSubview(spinner)
        spinner.startAnimating()

        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let images = items.flatMap { $0.attachments ?? [] }.filter {
            $0.hasItemConformingToTypeIdentifier(UTType.image.identifier)
        }
        guard images.count == 1, let provider = images.first else { return finishWithMessage(sent: false) }
        provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self] url, _ in
            let photo = url.flatMap(Self.readPhoto)
            DispatchQueue.main.async {
                guard let self, self.view.window != nil else { return }
                guard let photo else { return self.finishWithMessage(sent: false) }
                do {
                    try PhotoHandoff.send(photo)
                    self.openTrizum()
                } catch {
                    self.finishWithMessage(sent: false)
                }
            }
        }
    }

    private nonisolated static func readPhoto(_ url: URL) -> Data? {
        // Decode at receipt resolution to stay within the extension memory limit.
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2048
        ]
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.9)
    }

    private func openTrizum() {
        // Share extensions don't support NSExtensionContext.open. The responder
        // chain can provide an application on some iOS versions, but isn't guaranteed.
        var responder: UIResponder? = self
        while let current = responder {
            if let application = current as? UIApplication {
                application.open(URL(string: "app.trizum.capacitor.share://receipt")!) { [weak self] opened in
                    guard let self else { return }
                    if opened {
                        self.extensionContext?.completeRequest(returningItems: nil)
                    } else {
                        self.finishWithMessage(sent: true)
                    }
                }
                return
            }
            responder = current.next
        }
        finishWithMessage(sent: true)
    }

    private func finishWithMessage(sent: Bool) {
        spinner.stopAnimating()
        let message = sent ? NSLocalizedString("openManually", comment: "") : NSLocalizedString("error", comment: "")
        let alert = UIAlertController(title: "trizum", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: NSLocalizedString("close", comment: ""), style: .default) { [weak self] _ in
            if sent {
                self?.extensionContext?.completeRequest(returningItems: nil)
            } else {
                self?.extensionContext?.cancelRequest(withError: CocoaError(.fileReadCorruptFile))
            }
        })
        present(alert, animated: true)
    }
}
