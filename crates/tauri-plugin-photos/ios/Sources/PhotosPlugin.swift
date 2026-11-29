// Saves a downloaded photo or video into the Photos library ("Add to Photos" permission only).
// Also the app's one native iOS plugin, so it hides the web view's keyboard bar (below).

import Intents
import Photos
import PhotosUI
import SwiftRs
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

struct SaveArgs: Decodable {
  let path: String
  let video: Bool
}

struct PickArgs: Decodable {
  /// "media": the Photos picker (photos and videos); anything else: the Files app.
  let kind: String
  /// Where the chosen files are copied (the app's `picked` folder).
  let dir: String
}

struct ShareArgs: Decodable {
  /// Where the shared files are moved (the app's `picked` folder).
  let dir: String
}

struct DonateArgs: Decodable {
  let room: String
  let name: String
  /// The chat's photo (JPEG/PNG), base64.
  let avatar: String?
}

struct CaptureArgs: Decodable {
  /// "photo" or "video".
  let kind: String
  /// Where the shot is written (the app's `picked` folder).
  let dir: String
}

class PhotosPlugin: Plugin {
  /// The picker answering now (its delegate must stay alive while it's on screen).
  private var picking: FilePicker?
  /// The camera answering now (same reason).
  private var shooting: CameraCapture?
  private var keyboard: KeyboardFit?

  override func load(webview: WKWebView) {
    KeyboardBar.hide(in: webview)
    keyboard = KeyboardFit(webview: webview)
  }

  /// Opens the system's photo or file picker and copies what was chosen into `dir`:
  /// `{files: [{path, name, mime, size}]}` (empty when cancelled), like Android's picker.
  @objc public func pick(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PickArgs.self)
    let dir = URL(fileURLWithPath: args.dir, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    DispatchQueue.main.async {
      guard let presenter = self.manager.viewController else {
        invoke.reject("no window to show the picker in")
        return
      }
      let picker = FilePicker(dir: dir) { files in
        self.picking = nil
        invoke.resolve(["files": files])
      }
      self.picking = picker
      if args.kind == "media" {
        var config = PHPickerConfiguration()
        config.selectionLimit = 0
        config.filter = .any(of: [.images, .videos])
        // JPEG / H.264 rather than HEIC / HEVC: every other app can show what we send.
        config.preferredAssetRepresentationMode = .compatible
        let controller = PHPickerViewController(configuration: config)
        controller.delegate = picker
        presenter.present(controller, animated: true)
      } else {
        let controller = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
        controller.allowsMultipleSelection = true
        controller.delegate = picker
        presenter.present(controller, animated: true)
      }
    }
  }

  /// The system camera (like Android's camera app): one photo or one video, written into
  /// `dir`. `{files: [{path, name, mime, size}]}`, empty when cancelled.
  @objc public func capture(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(CaptureArgs.self)
    let dir = URL(fileURLWithPath: args.dir, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    DispatchQueue.main.async {
      guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
        invoke.reject("this device has no camera")
        return
      }
      guard let presenter = self.manager.viewController else {
        invoke.reject("no window to show the camera in")
        return
      }
      let camera = CameraCapture(dir: dir) { files in
        self.shooting = nil
        invoke.resolve(["files": files])
      }
      self.shooting = camera
      let controller = UIImagePickerController()
      controller.sourceType = .camera
      if args.kind == "video" {
        controller.mediaTypes = [UTType.movie.identifier]
        controller.cameraCaptureMode = .video
        controller.videoQuality = .typeHigh
        controller.videoMaximumDuration = 600
      } else {
        controller.mediaTypes = [UTType.image.identifier]
        controller.cameraCaptureMode = .photo
      }
      controller.delegate = camera
      presenter.present(controller, animated: true)
    }
  }

  /// What the share extension left (ios-share/ShareViewController.swift), taken once: files
  /// moved into `dir`. `{text?, files: [{path, name, mime, size}], room?}`; only the newest
  /// share counts, older ones are dropped.
  @objc public func takeShare(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ShareArgs.self)
    let fm = FileManager.default
    var answer: [String: Any] = ["files": [[String: Any]]()]
    guard let inbox = AppGroup.inbox,
      let dirs = try? fm.contentsOfDirectory(at: inbox, includingPropertiesForKeys: [.creationDateKey])
    else {
      invoke.resolve(answer)
      return
    }
    let created = { (url: URL) in
      (try? url.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
    }
    let ready = dirs.filter { fm.fileExists(atPath: $0.appendingPathComponent("share.json").path) }
      .sorted { created($0) < created($1) }
    if let newest = ready.last,
      let data = try? Data(contentsOf: newest.appendingPathComponent("share.json")),
      let share = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    {
      let dir = URL(fileURLWithPath: args.dir, isDirectory: true)
      try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
      var files = [[String: Any]]()
      for f in share["files"] as? [[String: String]] ?? [] {
        guard let file = f["file"], let name = f["name"] else { continue }
        let target = dir.appendingPathComponent(file)
        guard (try? fm.moveItem(at: newest.appendingPathComponent(file), to: target)) != nil else { continue }
        let size = (try? fm.attributesOfItem(atPath: target.path)[.size] as? NSNumber)?.uint64Value ?? 0
        files.append(["path": target.path, "name": name, "mime": f["mime"] ?? "application/octet-stream", "size": size])
      }
      answer["files"] = files
      if let text = share["text"] as? String { answer["text"] = text }
      if let room = share["room"] as? String { answer["room"] = room }
    }
    // Taken ones, older ones, and any the extension never finished (over an hour old).
    for d in dirs where ready.contains(d) || created(d) < Date(timeIntervalSinceNow: -3600) {
      try? fm.removeItem(at: d)
    }
    invoke.resolve(answer)
  }

  /// Tells iOS we just wrote in this chat: it then offers the chat (name and photo) at the top
  /// of the share sheet, and the share extension receives it (`INSendMessageIntent`).
  @objc public func donateChat(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(DonateArgs.self)
    let intent = INSendMessageIntent(
      recipients: nil,
      outgoingMessageType: .outgoingMessageText,
      content: nil,
      speakableGroupName: INSpeakableString(spokenPhrase: args.name),
      conversationIdentifier: args.room,
      serviceName: nil,
      sender: nil,
      attachments: nil)
    if let avatar = args.avatar, let data = Data(base64Encoded: avatar) {
      intent.setImage(INImage(imageData: data), forParameterNamed: \.speakableGroupName)
    }
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .outgoing
    interaction.donate { _ in invoke.resolve() }
  }

  @objc public func save(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SaveArgs.self)
    let url = URL(fileURLWithPath: args.path)
    let ask: (@escaping (PHAuthorizationStatus) -> Void) -> Void = { done in
      if #available(iOS 14, *) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly, handler: done)
      } else {
        PHPhotoLibrary.requestAuthorization(done)
      }
    }
    ask { status in
      var allowed = status == .authorized
      if #available(iOS 14, *) { allowed = allowed || status == .limited }
      guard allowed else {
        invoke.reject("not allowed to add to Photos (Settings → AlwyChat → Photos)")
        return
      }
      PHPhotoLibrary.shared().performChanges({
        let options = PHAssetResourceCreationOptions()
        // The app's copy is temporary: Photos takes the file instead of copying it.
        options.shouldMoveFile = true
        PHAssetCreationRequest.forAsset().addResource(
          with: args.video ? .video : .photo, fileURL: url, options: options)
      }) { ok, error in
        if ok {
          invoke.resolve()
        } else {
          try? FileManager.default.removeItem(at: url)
          invoke.reject(error?.localizedDescription ?? "couldn't save to Photos")
        }
      }
    }
  }
}

/// Answers the system camera: writes the photo as JPEG, or moves the recorded video, into `dir`.
class CameraCapture: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  private let dir: URL
  private let done: ([[String: Any]]) -> Void

  init(dir: URL, done: @escaping ([[String: Any]]) -> Void) {
    self.dir = dir
    self.done = done
  }

  func imagePickerController(
    _ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
  ) {
    picker.dismiss(animated: true)
    let stamp = UUID().uuidString.prefix(8)
    var file: [String: Any]?
    if let video = info[.mediaURL] as? URL {
      let ext = video.pathExtension.isEmpty ? "mov" : video.pathExtension.lowercased()
      let name = "video.\(ext)"
      let target = dir.appendingPathComponent("\(stamp)-\(name)")
      if (try? FileManager.default.moveItem(at: video, to: target)) != nil
        || (try? FileManager.default.copyItem(at: video, to: target)) != nil
      {
        file = describe(target, name: name)
      }
    } else if let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.92) {
      let name = "photo.jpg"
      let target = dir.appendingPathComponent("\(stamp)-\(name)")
      if (try? data.write(to: target)) != nil {
        file = describe(target, name: name)
      }
    }
    done(file.map { [$0] } ?? [])
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    picker.dismiss(animated: true)
    done([])
  }

  private func describe(_ target: URL, name: String) -> [String: Any] {
    let size = (try? FileManager.default.attributesOfItem(atPath: target.path)[.size] as? NSNumber)?.uint64Value ?? 0
    let mime = UTType(filenameExtension: target.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    return ["path": target.path, "name": name, "mime": mime, "size": size]
  }
}

/// Answers the photo and file pickers: copies each chosen item into `dir` under a unique name.
class FilePicker: NSObject, PHPickerViewControllerDelegate, UIDocumentPickerDelegate {
  private let dir: URL
  private let done: ([[String: Any]]) -> Void

  init(dir: URL, done: @escaping ([[String: Any]]) -> Void) {
    self.dir = dir
    self.done = done
  }

  /// Copies (or moves, for the document picker's own copies) `url` into `dir`.
  private func keep(_ url: URL, name: String, move: Bool) -> [String: Any]? {
    let target = dir.appendingPathComponent("\(UUID().uuidString.prefix(8))-\(name)")
    do {
      if move {
        try FileManager.default.moveItem(at: url, to: target)
      } else {
        try FileManager.default.copyItem(at: url, to: target)
      }
    } catch {
      return nil
    }
    let size = (try? FileManager.default.attributesOfItem(atPath: target.path)[.size] as? NSNumber)?.uint64Value ?? 0
    let mime = UTType(filenameExtension: target.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    return ["path": target.path, "name": name, "mime": mime, "size": size]
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    var files = [[String: Any]?](repeating: nil, count: results.count)
    let group = DispatchGroup()
    for (i, result) in results.enumerated() {
      let provider = result.itemProvider
      let type: UTType = provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) ? .movie : .image
      group.enter()
      // The file only exists during the callback: copied at once.
      provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
        if let url {
          let base = provider.suggestedName ?? (type == .movie ? "video" : "photo")
          let name = url.pathExtension.isEmpty ? base : "\(base).\(url.pathExtension)"
          files[i] = self.keep(url, name: name, move: false)
        }
        group.leave()
      }
    }
    group.notify(queue: .main) { self.done(files.compactMap { $0 }) }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    done(urls.compactMap { keep($0, name: $0.lastPathComponent, move: true) })
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    done([])
  }
}

/// The keyboard is handled like Android and native apps: the web view keeps its full size (the
/// chat's background doesn't move) and WebKit's own keyboard handling is switched off — it slid
/// the whole page up under the status bar and back, and shrank the visible part. Instead the page
/// is told how much of it the keyboard covers (`window.__alwyKeyboard(px, seconds)`, backend
/// index.ts), lays itself out above it, and the header never moves.
final class KeyboardFit: NSObject {
  private weak var webview: WKWebView?
  private var offsetWatch: NSKeyValueObservation?
  private var shown: CGFloat = -1

  init(webview: WKWebView) {
    self.webview = webview
    super.init()
    let center = NotificationCenter.default
    // What Capacitor's Keyboard plugin does: WKWebView stops reacting to the keyboard itself
    // (no obscured insets, no scrolling the focused field into view).
    for name in [
      UIResponder.keyboardWillHideNotification, UIResponder.keyboardWillShowNotification,
      UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardDidChangeFrameNotification,
    ] {
      center.removeObserver(webview, name: name, object: nil)
    }
    center.addObserver(
      self, selector: #selector(change(_:)),
      name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(
      self, selector: #selector(hide(_:)),
      name: UIResponder.keyboardWillHideNotification, object: nil)
    // The page itself never scrolls (its body is fixed): whatever still tries to move it is undone.
    offsetWatch = webview.scrollView.observe(\.contentOffset, options: [.new]) { view, _ in
      if view.contentOffset != .zero { view.contentOffset = .zero }
    }
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func change(_ note: Notification) {
    guard
      let webview,
      let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    else { return }
    // The keyboard's frame is in screen coordinates: how much of the web view it covers.
    let keyboard = webview.convert(end, from: nil)
    let covered = max(0, webview.bounds.maxY - keyboard.minY)
    tell(webview, covered: covered, note: note)
  }

  @objc private func hide(_ note: Notification) {
    guard let webview else { return }
    tell(webview, covered: 0, note: note)
  }

  private func tell(_ webview: WKWebView, covered: CGFloat, note: Notification) {
    let duration = (note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double) ?? 0.25
    if webview.scrollView.contentOffset != .zero { webview.scrollView.contentOffset = .zero }
    guard covered != shown else { return }
    shown = covered
    webview.evaluateJavaScript("window.__alwyKeyboard?.(\(Double(covered)), \(duration))")
  }
}

/// The ˄ ˅ ✓ bar Safari puts above the keyboard for forms: an app's composer doesn't want it
/// (it also left a gap above the keyboard). The web view's content view is given a subclass
/// whose `inputAccessoryView` is nil (what Capacitor's hideFormAccessoryBar does).
enum KeyboardBar {
  static func hide(in webview: WKWebView) {
    guard
      let content = webview.scrollView.subviews.first(where: {
        String(describing: type(of: $0)).hasPrefix("WKContent")
      })
    else { return }
    let base: AnyClass = type(of: content)
    let name = "\(NSStringFromClass(base))_AlwyNoBar"
    var cls: AnyClass? = NSClassFromString(name)
    if cls == nil, let sub = objc_allocateClassPair(base, name, 0) {
      let selector = #selector(getter: UIResponder.inputAccessoryView)
      let none: @convention(block) (AnyObject) -> UIView? = { _ in nil }
      if let method = class_getInstanceMethod(UIResponder.self, selector) {
        class_addMethod(sub, selector, imp_implementationWithBlock(none), method_getTypeEncoding(method))
      }
      objc_registerClassPair(sub)
      cls = sub
    }
    if let cls { object_setClass(content, cls) }
  }
}

@_cdecl("init_plugin_photos")
public func initPlugin() -> Plugin {
  return PhotosPlugin()
}
