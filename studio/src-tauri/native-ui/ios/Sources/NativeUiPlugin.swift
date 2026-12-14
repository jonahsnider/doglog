import AuthenticationServices
import SwiftUI
import Tauri
import UIKit
import WebKit

struct TabItem: Decodable {
  let id: String
  let title: String
  let systemImage: String
}

struct TabsArgs: Decodable {
  let tabs: [TabItem]
  let selected: String?
  let visible: Bool
}

struct MenuItem: Decodable {
  let id: String?
  let title: String
  let subtitle: String?
  let systemImage: String?
  let destructive: Bool?
  let disabled: Bool?
  let checked: Bool?
  /// A submenu, or a section of the menu when `inline`
  let children: [MenuItem]?
  let inline: Bool?
}

/// A rectangle in the webview's coordinates, which match CSS pixels
struct Anchor: Decodable {
  let x: Double
  let y: Double
  let width: Double
  let height: Double
}

struct MenuArgs: Decodable {
  let anchor: Anchor
  let items: [MenuItem]
}

struct ShareArgs: Decodable {
  let path: String
  let anchor: Anchor?
}

struct AuthenticateArgs: Decodable {
  let url: String
  let callbackScheme: String
}

/// Shows its menu from code, and tells the plugin when the menu closes without a choice
class MenuButton: UIButton {
  var onClose: (() -> Void)?

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, willEndFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    let close = { [weak self] in
      // Actions run as the menu closes, give a chosen one the chance to run first
      DispatchQueue.main.async {
        self?.onClose?()
        self?.removeFromSuperview()
      }
    }
    if let animator {
      animator.addCompletion(close)
    } else {
      close()
    }
  }
}

class NativeUiPlugin: Plugin, UITabBarDelegate, ASWebAuthenticationPresentationContextProviding {
  var webview: WKWebView?
  var tabBar: UITabBar?
  private var settingsHost: UIHostingController<SettingsView>?

  @objc public func settings(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SettingsArgs.self)
    DispatchQueue.main.async {
      guard let page = args.page else {
        self.settingsHost?.willMove(toParent: nil)
        self.settingsHost?.view.removeFromSuperview()
        self.settingsHost?.removeFromParent()
        self.settingsHost = nil
        invoke.resolve()
        return
      }
      guard let parent = self.manager.viewController else {
        invoke.reject("No view controller for Settings")
        return
      }
      let screen = SettingsView(page: page) { [weak self] data in
        self?.trigger("settingsAction", data: data)
      }
      if let host = self.settingsHost {
        host.rootView = screen
      } else {
        let host = UIHostingController(rootView: screen)
        parent.addChild(host)
        host.view.frame = parent.view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        parent.view.addSubview(host.view)
        host.didMove(toParent: parent)
        self.settingsHost = host
        if let tabBar = self.tabBar {
          parent.view.bringSubviewToFront(tabBar)
          host.view.isHidden = !tabBar.isUserInteractionEnabled
        }
      }
      self.updateSettingsInset()
      invoke.resolve()
    }
  }

  @MainActor private func updateSettingsInset() {
    guard let host = settingsHost, let tabBar, let view = tabBar.superview else { return }
    host.additionalSafeAreaInsets.bottom = max(0, view.bounds.height - tabBar.frame.minY - view.safeAreaInsets.bottom)
  }

  var authSession: ASWebAuthenticationSession?

  @objc public override func load(webview: WKWebView) {
    self.webview = webview
  }

  private func rect(_ anchor: Anchor, in view: UIView) -> CGRect {
    let rect = CGRect(x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height)
    guard let webview else { return rect }
    return webview.convert(rect, to: view)
  }

  /// Shows, updates, or hides the tab bar. Resolves with how far it reaches up from the bottom of the screen, so the
  /// page can keep its content clear of it.
  @objc public func tabs(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabsArgs.self)
    DispatchQueue.main.async {
      guard let view = self.manager.viewController?.view else {
        invoke.reject("No view to show the tab bar in")
        return
      }
      let tabBar = self.tabBar ?? self.makeTabBar(in: view)
      let items = args.tabs.enumerated().map { index, tab in
        let item = UITabBarItem(title: tab.title, image: UIImage(systemName: tab.systemImage), tag: index)
        item.accessibilityIdentifier = tab.id
        return item
      }
      if tabBar.items?.map(\.accessibilityIdentifier) != items.map(\.accessibilityIdentifier) {
        tabBar.setItems(items, animated: false)
      }
      tabBar.selectedItem = tabBar.items?.first { $0.accessibilityIdentifier == args.selected }
      view.bringSubviewToFront(tabBar)
      UIView.animate(withDuration: 0.2) {
        tabBar.alpha = args.visible ? 1 : 0
      }
      tabBar.isUserInteractionEnabled = args.visible
      self.settingsHost?.view.isHidden = !args.visible
      view.layoutIfNeeded()
      self.updateSettingsInset()
      invoke.resolve(["height": args.visible ? Double(view.bounds.height - tabBar.frame.minY) : 0])
    }
  }

  private func makeTabBar(in view: UIView) -> UITabBar {
    let tabBar = UITabBar()
    tabBar.delegate = self
    tabBar.alpha = 0
    tabBar.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(tabBar)
    NSLayoutConstraint.activate([
      tabBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      tabBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      tabBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
    ])
    self.tabBar = tabBar
    return tabBar
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    trigger("tabSelected", data: ["id": item.accessibilityIdentifier ?? ""])
  }

  private func menuElement(_ item: MenuItem, onChoose: @escaping (String) -> Void) -> UIMenuElement {
    let image = item.systemImage.flatMap { UIImage(systemName: $0) }
    if let children = item.children {
      return UIMenu(
        title: item.title, image: image, options: item.inline == true ? .displayInline : [],
        children: children.map { menuElement($0, onChoose: onChoose) })
    }
    let action = UIAction(title: item.title, image: image) { _ in onChoose(item.id ?? "") }
    var attributes: UIMenuElement.Attributes = []
    if item.destructive == true { attributes.insert(.destructive) }
    if item.disabled == true { attributes.insert(.disabled) }
    action.attributes = attributes
    action.state = item.checked == true ? .on : .off
    action.subtitle = item.subtitle
    return action
  }

  /// Shows a menu from `anchor`, resolving with the ID of the chosen item, or `null` if the user closes it
  @objc public func menu(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(MenuArgs.self)
    DispatchQueue.main.async {
      guard let view = self.manager.viewController?.view else {
        invoke.reject("No view to show the menu in")
        return
      }
      var settled = false
      let settle: (String?) -> Void = { id in
        guard !settled else { return }
        settled = true
        invoke.resolve(["id": id])
      }
      let button = MenuButton(frame: self.rect(args.anchor, in: view))
      button.onClose = { settle(nil) }
      button.menu = UIMenu(children: args.items.map { self.menuElement($0, onChoose: settle) })
      button.showsMenuAsPrimaryAction = true
      view.addSubview(button)
      button.performPrimaryAction()
    }
  }

  /// Shows the share sheet for the file at `path`, resolving with whether the user shared or saved it
  @objc public func share(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ShareArgs.self)
    DispatchQueue.main.async {
      guard let viewController = self.manager.viewController else {
        invoke.reject("No view to show the share sheet in")
        return
      }
      let sheet = UIActivityViewController(
        activityItems: [URL(fileURLWithPath: args.path)], applicationActivities: nil)
      sheet.completionWithItemsHandler = { _, completed, _, error in
        if let error {
          invoke.reject(error.localizedDescription)
        } else {
          invoke.resolve(["completed": completed])
        }
      }
      // Shown from what opened it, which iPad needs since it shows a popover. Without one, iPhone slides it up from the
      // bottom, and iPad points it at the middle of the screen.
      let view = viewController.view!
      if let anchor = args.anchor {
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = self.rect(anchor, in: view)
      } else if view.traitCollection.userInterfaceIdiom == .pad {
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(
          x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        sheet.popoverPresentationController?.permittedArrowDirections = []
      }
      viewController.present(sheet, animated: true)
    }
  }

  /// Shows `url` in a sign-in sheet until it opens a `callbackScheme` link, resolving with the link
  @objc public func authenticate(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(AuthenticateArgs.self)
    guard let url = URL(string: args.url) else {
      invoke.reject("Invalid sign-in URL")
      return
    }
    DispatchQueue.main.async {
      let session = ASWebAuthenticationSession(url: url, callbackURLScheme: args.callbackScheme) {
        callbackURL, error in
        self.authSession = nil
        if let callbackURL {
          invoke.resolve(["url": callbackURL.absoluteString])
        } else if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
          invoke.reject("Sign-in was canceled", code: "canceled")
        } else {
          invoke.reject(error?.localizedDescription ?? "Sign-in failed")
        }
      }
      session.presentationContextProvider = self
      self.authSession = session
      session.start()
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    return manager.viewController?.view.window ?? ASPresentationAnchor()
  }
}

@_cdecl("init_plugin_native_ui")
func initPlugin() -> Plugin {
  return NativeUiPlugin()
}
