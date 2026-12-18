import Foundation


private extension UserDefaults {
    @objc dynamic var shareDiagnostics: Bool { object(forKey: #keyPath(UserDefaults.shareDiagnostics)) as? Bool ?? true }
}

/// One device, one switch. Absence matters during upgrade because the only copy of an old opt-out
/// may still be in WebKit. The app also needs the answer before loading any game code.
final class DiagnosticSettings {
    private static let key = #keyPath(UserDefaults.shareDiagnostics)
    private let defaults: UserDefaults
    private var observation: NSKeyValueObservation?
    private(set) var choice: Bool?
    var allowed: Bool { defaults.shareDiagnostics }
    var changed: ((Bool) -> Void)?

    init(defaults: UserDefaults = .standard, save: String?) {
        self.defaults = defaults
        if defaults.object(forKey: Self.key) == nil, let save,
           let data = try? JSONSerialization.jsonObject(with: Data(save.utf8)) as? [String: Any],
           let settings = data["settings"] as? [String: Any], settings["statistics"] as? Bool == false {
            defaults.set(false, forKey: Self.key)
        }
        choice = defaults.object(forKey: Self.key) as? Bool
        // Settings may be next to the game on an iPad. didChangeNotification is process-local.
        observation = defaults.observe(\.shareDiagnostics) { [weak self] _, _ in
            DispatchQueue.main.async { self?.refresh() }
        }
    }

    func refresh() {
        let value = defaults.object(forKey: Self.key) as? Bool
        guard choice != value else { return }
        choice = value
        changed?(value ?? true)
    }

    func set(_ on: Bool, migrating: Bool) {
        // A page still loading its old save must never overwrite a choice just made in Settings.
        if migrating && (on || defaults.object(forKey: Self.key) != nil) { return }
        defaults.set(on, forKey: Self.key)
        refresh()
    }
}
