import UIKit
import CoreText

// The two things the app itself ever shows: that the game did not load, with a way to try again, and that this install is
// about to end. Both in the game's own letters and colors (styles/main.css, styles/menu.css).

private enum Look {
    static let ink = UIColor(red: 0x12 / 255, green: 0x14 / 255, blue: 0x2b / 255, alpha: 1)
    static let mint = UIColor(red: 0x2e / 255, green: 0xe6 / 255, blue: 0xa6 / 255, alpha: 1)
    static let gold = UIColor(red: 0xff / 255, green: 0xd2 / 255, blue: 0x3c / 255, alpha: 1)

    static var fonts: [String: String] = [:]
    /// The game's own font file, read from the copy that came with the app; the system's when it cannot be.
    static func font(_ file: String, _ size: CGFloat, in root: URL) -> UIFont {
        if fonts[file] == nil,
           let data = try? Data(contentsOf: root.appendingPathComponent("assets/fonts/\(file)-latin.woff2")),
           let desc = (CTFontManagerCreateFontDescriptorsFromData(data as CFData) as? [CTFontDescriptor])?.first {
            let cg = CTFontCopyGraphicsFont(CTFontCreateWithFontDescriptor(desc, 0, nil), nil)
            CTFontManagerRegisterGraphicsFont(cg, nil)
            fonts[file] = CTFontDescriptorCopyAttribute(desc, kCTFontNameAttribute) as? String
        }
        guard let name = fonts[file], let f = UIFont(name: name, size: size) else { return .systemFont(ofSize: size, weight: .semibold) }
        guard file == "fredoka" else { return f }
        // the body text's weight, 600, on the variable font's own axis ('wght')
        return UIFont(descriptor: f.fontDescriptor.addingAttributes([UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [0x77676874: 600]]), size: size)
    }
}

/// The game stopped, and starting it again by itself did not help. The words are the iPhone app's. The button is the only
/// thing there, so it always has the focus: any press that means yes is its press (GameController.m takePresses:).
@objc(BKStoppedView) final class StoppedView: UIView {
    @objc init(frame: CGRect, gameRoot: URL) {
        super.init(frame: frame)
        autoresizingMask = [.flexibleWidth, .flexibleHeight]
        let line = UILabel()
        line.text = "The game didn't load."
        line.font = Look.font("fredoka", 44, in: gameRoot)
        line.textColor = .white
        line.accessibilityTraits = .header

        let words = UILabel()
        words.text = "Try again"
        words.font = Look.font("luckiestguy", 46, in: gameRoot)
        words.textColor = Look.ink
        words.accessibilityTraits = .button
        words.translatesAutoresizingMaskIntoConstraints = false
        let button = UIView()
        button.backgroundColor = Look.mint
        button.layer.borderWidth = 6
        button.layer.borderColor = Look.ink.cgColor
        button.layer.cornerRadius = 26
        button.addSubview(words)
        button.translatesAutoresizingMaskIntoConstraints = false
        let focus = UIView()   // the game's focus ring
        focus.layer.borderWidth = 7
        focus.layer.borderColor = Look.gold.cgColor
        focus.layer.cornerRadius = 34
        focus.addSubview(button)

        let stack = UIStackView(arrangedSubviews: [line, focus])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 44
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: centerXAnchor), stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            button.topAnchor.constraint(equalTo: focus.topAnchor, constant: 10), button.bottomAnchor.constraint(equalTo: focus.bottomAnchor, constant: -10),
            button.leadingAnchor.constraint(equalTo: focus.leadingAnchor, constant: 10), button.trailingAnchor.constraint(equalTo: focus.trailingAnchor, constant: -10),
            words.topAnchor.constraint(equalTo: button.topAnchor, constant: 28), words.bottomAnchor.constraint(equalTo: button.bottomAnchor, constant: -18),   // Luckiest Guy sits high
            words.leadingAnchor.constraint(equalTo: button.leadingAnchor, constant: 64), words.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -64),
        ])
    }
    required init?(coder: NSCoder) { fatalError() }
}

/// The last day of this install, and the note about it. A personal install stops opening on the day its provisioning profile ends;
/// installing again (scripts/install.sh) starts a new one and keeps the save.
@objc(BKInstall) final class Install: NSObject {
    static let warnDays = 14
    private static let shownKey = "installNoteDay"

    /// The day this install ends; nil in the Simulator, which has no profile.
    @objc static func ends() -> Date? {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let data = try? Data(contentsOf: url) else { return nil }
        return ends(profile: data)
    }
    /// A profile is a signed message with a property list inside it.
    static func ends(profile data: Data) -> Date? {
        guard let from = data.range(of: Data("<?xml".utf8)), let to = data.range(of: Data("</plist>".utf8), in: from.lowerBound..<data.endIndex) else { return nil }
        let plist = try? PropertyListSerialization.propertyList(from: data[from.lowerBound..<to.upperBound], options: [], format: nil)
        return (plist as? [String: Any])?["ExpirationDate"] as? Date
    }
    /// Whole days left when it is time to say so, else nil.
    static func daysLeft(_ end: Date, now: Date = Date()) -> Int? {
        let days = Int((end.timeIntervalSince(now) / 86400).rounded(.down))
        return days >= 0 && days <= warnDays ? days : nil
    }

    /// Once a day in the last two weeks, for twelve seconds, over the title or the main menu. It asks for nothing and takes no press.
    @objc static func note(over view: UIView, ends end: Date, gameRoot: URL) {
        let today = ISO8601DateFormatter.string(from: Date(), timeZone: .current, formatOptions: .withFullDate)
        guard daysLeft(end) != nil, UserDefaults.standard.string(forKey: shownKey) != today else { return }
        UserDefaults.standard.set(today, forKey: shownKey)
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US")
        day.dateFormat = "MMMM d"
        let title = UILabel(), line = UILabel()
        title.text = "This app works until \(day.string(from: end))"
        title.font = Look.font("fredoka", 30, in: gameRoot)
        line.text = "Install it again from your Mac to keep playing."
        line.font = Look.font("fredoka", 25, in: gameRoot)
        line.alpha = 0.82
        for l in [title, line] { l.textColor = .white }
        let stack = UIStackView(arrangedSubviews: [title, line])
        stack.axis = .vertical
        stack.spacing = 4
        stack.translatesAutoresizingMaskIntoConstraints = false
        let panel = UIView()
        panel.backgroundColor = Look.ink.withAlphaComponent(0.93)
        panel.layer.borderWidth = 4
        panel.layer.borderColor = UIColor.white.cgColor
        panel.layer.cornerRadius = 26
        panel.alpha = 0
        panel.isUserInteractionEnabled = false
        panel.addSubview(stack)
        panel.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(panel)
        NSLayoutConstraint.activate([
            panel.topAnchor.constraint(equalTo: view.topAnchor, constant: 60), panel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -80),
            stack.topAnchor.constraint(equalTo: panel.topAnchor, constant: 20), stack.bottomAnchor.constraint(equalTo: panel.bottomAnchor, constant: -20),
            stack.leadingAnchor.constraint(equalTo: panel.leadingAnchor, constant: 30), stack.trailingAnchor.constraint(equalTo: panel.trailingAnchor, constant: -30),
        ])
        UIView.animate(withDuration: 0.4, delay: 1) { panel.alpha = 1 }
        UIView.animate(withDuration: 0.6, delay: 13) { panel.alpha = 0 } completion: { _ in panel.removeFromSuperview() }
    }
}
