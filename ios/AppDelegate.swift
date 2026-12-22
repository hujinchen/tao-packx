import UIKit
import DCloudUniappRuntime

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UniAppXSDK.initSDK()
        UniAppXSDK.applicationDidFinishLaunchingWithOptions(application, options)
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        UniAppXSDK.didRegisterForRemoteNotifications(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        UniAppXSDK.didFailToRegisterForRemoteNotifications(error)
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification info: [AnyHashable: Any], fetchCompletionHandler completion: @escaping (UIBackgroundFetchResult) -> Void) {
        UniAppXSDK.applicationDidReceiveRemoteNotificationCompletionHandler(application, info, completion)
    }
}

class SceneDelegate: UniAppRootSceneDelegate {
    override func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        super.scene(scene, willConnectTo: session, options: options)
        guard let windowScene = scene as? UIWindowScene else { return }
        if window == nil { window = UIWindow(windowScene: windowScene) }
        window?.rootViewController = UINavigationController(rootViewController: AppViewController())
        window?.makeKeyAndVisible()
    }
}

class AppViewController: UIViewController {
    private var opened = false

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !opened else { return }
        opened = true
        let options = UniAppXSDKStartOptions()
        options.animationType = .none
        options.viewController = self
        UniAppXSDK.start(options: options)
    }
}
