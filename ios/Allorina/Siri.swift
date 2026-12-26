import AppIntents
import Security

/// „Hey Siri, Einkauf mit Allorina“ – funktioniert ohne Einrichtung, auch bei gesperrtem Handy.
struct AddToListIntent: AppIntent {
    static let title: LocalizedStringResource = "Auf die Liste setzen"
    static let description = IntentDescription("Setzt Einkäufe oder Aufgaben auf eure Listen. Allorina findet die passende Liste selbst.")
    static let openAppWhenRun = false

    @Parameter(title: "Eintrag", requestValueDialog: "Was soll auf die Liste?")
    var text: String

    static var parameterSummary: some ParameterSummary { Summary("\(\.$text) auf die Liste setzen") }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let answer = try await SiriKey.send(text)
        return .result(dialog: "\(answer)")
    }
}

struct AllorinaShortcuts: AppShortcutsProvider {
    static let shortcutTileColor: ShortcutTileColor = .red
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AddToListIntent(), phrases: [
            "Einkauf mit \(.applicationName)",
            "Neuer Einkauf mit \(.applicationName)",
            "Setze etwas auf die Liste mit \(.applicationName)",
            "Neuer Eintrag in \(.applicationName)",
            "\(.applicationName) ergänzen",
        ], shortTitle: "Auf die Liste", systemImageName: "cart.badge.plus")
    }
}

/// Eigener Schlüssel für Siri. Er kann nur Einträge hinzufügen und liegt im Schlüsselbund dieses Geräts.
enum SiriKey {
    private static let query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "allorina-siri", kSecAttrAccount: "siri"]

    static func save(_ key: String?) {
        SecItemDelete(query as CFDictionary)
        guard let data = key?.data(using: .utf8) else { return }
        var item = query
        item[kSecValueData] = data
        item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    private static func load() -> String? {
        var find = query, out: CFTypeRef?
        find[kSecReturnData] = true
        guard SecItemCopyMatching(find as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// Schickt den Text an den Server und liefert die Antwort, die Siri vorliest.
    static func send(_ text: String) async throws -> String {
        guard let key = load() else { return "Öffne zuerst Allorina und melde dich an." }
        var request = URLRequest(url: Config.server.appending(path: "api/siri"), timeoutInterval: 12)
        request.httpMethod = "POST"
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONEncoder().encode(["text": text])
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            if (response as? HTTPURLResponse)?.mimeType == "text/plain", let answer = String(data: data, encoding: .utf8) { return answer }
            return "Das hat gerade nicht geklappt. Versuch es bitte gleich noch einmal."
        } catch { return "Allorina ist gerade nicht erreichbar. Es wurde nichts eingetragen." }
    }
}
