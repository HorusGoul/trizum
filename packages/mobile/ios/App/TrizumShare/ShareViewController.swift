import ImageIO
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private let preview = UIImageView()
    private let message = UILabel()
    private let confirm = UIButton(configuration: .filled())
    private var photo: Data?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        preview.contentMode = .scaleAspectFit
        preview.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        message.text = NSLocalizedString("instructions", comment: "")
        message.numberOfLines = 0
        message.textAlignment = .center
        message.font = .preferredFont(forTextStyle: .headline)
        message.adjustsFontForContentSizeCategory = true
        confirm.setTitle(NSLocalizedString("continue", comment: ""), for: .normal)
        confirm.isEnabled = false
        confirm.addTarget(self, action: #selector(send), for: .touchUpInside)
        let cancel = UIButton(configuration: .plain())
        cancel.setTitle(NSLocalizedString("cancel", comment: ""), for: .normal)
        cancel.addTarget(self, action: #selector(cancelShare), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [preview, message, confirm, cancel])
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -24),
            stack.topAnchor.constraint(equalTo: guide.topAnchor, constant: 24),
            stack.bottomAnchor.constraint(equalTo: guide.bottomAnchor, constant: -16)
        ])

        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let images = items.flatMap { $0.attachments ?? [] }.filter {
            $0.hasItemConformingToTypeIdentifier(UTType.image.identifier)
        }
        guard images.count == 1, let provider = images.first else { return showError() }
        provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self] url, _ in
            let data = url.flatMap(Self.readPhoto)
            DispatchQueue.main.async {
                guard let self else { return }
                guard let data else { return self.showError() }
                self.photo = data
                self.preview.image = UIImage(data: data)
                self.confirm.isEnabled = true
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

    private func showError() {
        message.text = NSLocalizedString("error", comment: "")
        confirm.isHidden = true
    }

    @objc private func send() {
        guard let photo else { return }
        do {
            try PhotoHandoff.send(photo)
            extensionContext?.completeRequest(returningItems: nil)
        } catch {
            showError()
        }
    }

    @objc private func cancelShare() {
        extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
    }
}
