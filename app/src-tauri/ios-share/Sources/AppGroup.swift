// The folder the share extension and the app both see. Same file in
// crates/tauri-plugin-photos/ios/Sources/AppGroup.swift (the app's side): keep them alike.
//
// Its name is "group.com.alwy.chat" in our entitlements, but SideStore/AltStore register it for
// the signing Apple ID under their own name: that one is in Info.plist `ALTAppGroups` (AltStore)
// or in the provisioning profile they embed. Whatever the bundle was signed with wins.

import Foundation

enum AppGroup {
  static let ours = "group.com.alwy.chat"

  static let id: String = {
    if let groups = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String],
      let group = pick(groups)
    {
      return group
    }
    return provisioned() ?? ours
  }()

  static var container: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id)
  }

  /// Where shares wait for the app.
  static var inbox: URL? {
    container?.appendingPathComponent("share-inbox", isDirectory: true)
  }

  private static func pick(_ groups: [String]) -> String? {
    groups.first { $0.contains("alwy") } ?? groups.first
  }

  /// The groups in `embedded.mobileprovision` (a signed plist: the XML part is read as is).
  private static func provisioned() -> String? {
    guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
      let data = try? Data(contentsOf: url),
      let start = data.range(of: Data("<?xml".utf8)),
      let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
      let plist = try? PropertyListSerialization.propertyList(
        from: data.subdata(in: start.lowerBound..<end.upperBound), format: nil) as? [String: Any],
      let entitlements = plist["Entitlements"] as? [String: Any],
      let groups = entitlements["com.apple.security.application-groups"] as? [String]
    else {
      return nil
    }
    return pick(groups)
  }
}
