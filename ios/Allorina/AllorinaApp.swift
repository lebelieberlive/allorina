import SwiftUI
import UserNotifications

@main
struct AllorinaApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup {
            WebScreen()
                .ignoresSafeArea()
                .onOpenURL { Web.shared.open($0) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { if let url = $0.webpageURL { Web.shared.open(url) } }
        }
    }
}

enum Config {
    /// Adresse des Servers. Debug-Fassungen lassen sich mit ALLORINA_SERVER auf einen Testserver umlenken.
    static let server: URL = {
        #if DEBUG
        if let s = ProcessInfo.processInfo.environment["ALLORINA_SERVER"], let url = URL(string: s) { return url }
        #endif
        return URL(string: "https://allorina.example.workers.dev")!
    }()
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        Push.shared.finish(.success(token.map { String(format: "%02x", $0) }.joined()))
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Push.shared.finish(.failure(error))
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound, .badge]
    }

    // Tipp auf eine Mitteilung öffnet die passende Liste.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let path = response.notification.request.content.userInfo["url"] as? String, let hash = path.split(separator: "#", maxSplits: 1).last else { return }
        Web.shared.go(String(hash))
    }
}

/// Holt die Mitteilungs-Kennung von Apple. Fragt nur um Erlaubnis, wenn man in der App den Schalter umlegt.
@MainActor
final class Push {
    static let shared = Push()
    private var waiting: [CheckedContinuation<String, Error>] = []

    func token(ask: Bool) async throws -> String? {
        let center = UNUserNotificationCenter.current()
        let allowed: Bool
        if ask { allowed = try await center.requestAuthorization(options: [.alert, .sound, .badge]) }
        else { let settings = await center.notificationSettings(); allowed = settings.authorizationStatus == .authorized }
        guard allowed else { return nil }
        return try await withCheckedThrowingContinuation {
            waiting.append($0)
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    func finish(_ result: Result<String, Error>) {
        waiting.forEach { $0.resume(with: result) }
        waiting = []
    }

    /// Fassungen direkt aus Xcode bekommen ihre Mitteilungen über Apples Testdienst.
    static var isDevelopment: Bool {
        #if DEBUG
        true
        #else
        false
        #endif
    }
}
