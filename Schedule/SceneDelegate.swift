import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    private var controller: WebViewController? { window?.rootViewController as? WebViewController }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let look = Look.saved()
        let window = UIWindow(windowScene: windowScene)
        window.backgroundColor = look.background
        window.overrideUserInterfaceStyle = look.style
        let controller = WebViewController()
        window.rootViewController = controller
        self.window = window
        window.makeKeyAndVisible()
        // Gestartet über ein Widget: gleich Heute zeigen
        if connectionOptions.urlContexts.contains(where: { $0.url.scheme == "schedule" }) {
            controller.openDay()
        }
    }

    /// Ein Widget wurde angetippt, während die App im Hintergrund war
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if URLContexts.contains(where: { $0.url.scheme == "schedule" }) {
            controller?.openDay()
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        controller?.appBecameActive()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        // Sicherstellen, dass der letzte Stand auf der Platte liegt, bevor iOS die App anhält
        DataStore.shared.flush()
    }
}
