// "Share" → AlwyChat on iPhone. An extension can't run the app's engine, so it only copies what
// was shared (text, links, photos, videos, files) into the folder it shares with the app
// (`share-inbox/<id>/` in the app group, `share.json` written last) and opens AlwyChat
// (`io.github.arlextech.alwychat:/share`). The app takes it like Android's shares (PhotosPlugin
// `takeShare`): "Share to…" chat picker, then the chat's composer. A chat picked among the
// share sheet's suggestions (chats the app told iOS about, `donateChat`) comes as the intent's
// conversation identifier and skips the picker.

import Intents
import UIKit
import UniformTypeIdentifiers

@objc(ShareViewController)
class ShareViewController: UIViewController {
  private var started = false

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    if started { return }
    started = true
    let spinner = UIActivityIndicatorView(style: .large)
    spinner.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(spinner)
    NSLayoutConstraint.activate([
      spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
    spinner.startAnimating()
    collect { saved in
      if saved {
        _ = self.openApp(URL(string: "io.github.arlextech.alwychat:/share")!)
      }
      self.extensionContext?.completeRequest(returningItems: nil)
    }
  }

  /// Copies every shared item into a new inbox folder; `done(true)` once `share.json` is there.
  private func collect(done: @escaping (Bool) -> Void) {
    guard let inbox = AppGroup.inbox else {
      done(false)
      return
    }
    let dir = inbox.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    let lock = NSLock()
    let group = DispatchGroup()
    var texts = [String]()
    var files = [[String: String]]()
    func addText(_ text: String) {
      let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !t.isEmpty else { return }
      lock.lock()
      if !texts.contains(t) { texts.append(t) }
      lock.unlock()
    }
    func addFile(_ source: URL?, data: Data? = nil, name: String) {
      let unique = "\(UUID().uuidString.prefix(8))-\(name.replacingOccurrences(of: "/", with: "_"))"
      let target = dir.appendingPathComponent(unique)
      do {
        if let source {
          try FileManager.default.copyItem(at: source, to: target)
        } else if let data {
          try data.write(to: target)
        } else {
          return
        }
      } catch {
        return
      }
      let ext = (name as NSString).pathExtension
      let mime = UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
      lock.lock()
      files.append(["file": unique, "name": name, "mime": mime])
      lock.unlock()
    }

    for item in items {
      for provider in item.attachments ?? [] {
        let isFile = provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier)
        if !isFile && provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
          group.enter()
          _ = provider.loadObject(ofClass: URL.self) { url, _ in
            if let url { addText(url.absoluteString) }
            group.leave()
          }
        } else if !isFile && provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
          group.enter()
          _ = provider.loadObject(ofClass: String.self) { text, _ in
            if let text { addText(text) }
            group.leave()
          }
        } else {
          let type =
            [UTType.movie, .image, .pdf].first { provider.hasItemConformingToTypeIdentifier($0.identifier) }
            ?? provider.registeredTypeIdentifiers.first.flatMap { UTType($0) } ?? .data
          let base = provider.suggestedName ?? (type.conforms(to: .movie) ? "video" : type.conforms(to: .image) ? "photo" : "file")
          group.enter()
          // The file only exists during the callback: copied at once.
          provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
            if let url {
              let name = (base as NSString).pathExtension.isEmpty && !url.pathExtension.isEmpty
                ? "\(base).\(url.pathExtension)" : base
              addFile(url, name: name)
              group.leave()
            } else if type.conforms(to: .image) {
              // Screenshots being marked up and some apps hand over a picture, not a file.
              _ = provider.loadObject(ofClass: UIImage.self) { image, _ in
                if let data = (image as? UIImage)?.jpegData(compressionQuality: 0.92) {
                  addFile(nil, data: data, name: "\((base as NSString).deletingPathExtension).jpg")
                }
                group.leave()
              }
            } else {
              group.leave()
            }
          }
        }
      }
    }

    group.notify(queue: .main) {
      guard !texts.isEmpty || !files.isEmpty else {
        try? FileManager.default.removeItem(at: dir)
        done(false)
        return
      }
      var share: [String: Any] = ["files": files]
      if !texts.isEmpty { share["text"] = texts.joined(separator: "\n") }
      if let room = (self.extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier {
        share["room"] = room
      }
      guard let json = try? JSONSerialization.data(withJSONObject: share),
        (try? json.write(to: dir.appendingPathComponent("share.json"), options: .atomic)) != nil
      else {
        try? FileManager.default.removeItem(at: dir)
        done(false)
        return
      }
      done(true)
    }
  }

  /// Extensions may not open other apps through the API (and must be built extension-only), but
  /// the application object up the responder chain still answers `open(_:options:completionHandler:)`.
  /// It's called through the Objective-C runtime, since the compiler hides it from extensions.
  private func openApp(_ url: URL) -> Bool {
    typealias Open = @convention(c) (
      AnyObject, Selector, NSURL, NSDictionary, (@convention(block) (Bool) -> Void)?
    ) -> Void
    let selector = NSSelectorFromString("openURL:options:completionHandler:")
    var responder: UIResponder? = self
    while let r = responder {
      if NSStringFromClass(type(of: r)).contains("Application"), r.responds(to: selector),
        let imp = r.method(for: selector)
      {
        unsafeBitCast(imp, to: Open.self)(r, selector, url as NSURL, NSDictionary(), nil)
        return true
      }
      responder = r.next
    }
    return false
  }
}
