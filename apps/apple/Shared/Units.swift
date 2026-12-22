import Foundation

/// Language, regional defaults and explicit measurement overrides are independent.
/// Locale.measurementSystem always supplies a value, even for a bare "en". Only the
/// corresponding optional component represents an override in Language & Region.
@objc(BKUnits) final class Units: NSObject {
    static func chosen(in locale: Locale) -> String? {
        guard let id = Locale.Components(locale: locale).measurementSystem?.identifier,
              ["metric", "ussystem", "uksystem"].contains(id) else { return nil }
        return id
    }

    private static func country(_ region: Locale.Region?) -> String? {
        guard let region, region.identifier.count == 2, region.identifier != "ZZ", region.isISORegion else { return nil }
        return region.identifier.uppercased()
    }

    /// A language's region is only a hint. An explicit Unicode "rg" region is a stronger signal.
    static func region(in locale: Locale) -> String? { country(locale.language.region) }
    static func regionOverride(in locale: Locale) -> String? {
        guard let id = country(Locale.Components(locale: locale).region) else { return nil }
        // Foundation can also turn malformed "rg" values into apparent country codes.
        let tag = locale.identifier(.bcp47).lowercased()
        guard tag.contains("-rg-\(id.lowercased())zzzz") else { return nil }
        return id
    }

    @objc static var chosen: String? { chosen(in: .current) }
    @objc static var region: String? { region(in: .current) }
    @objc static var regionOverride: String? { regionOverride(in: .current) }
    @objc static var languages: [String] {
        if #available(iOS 26, macOS 26, tvOS 26, *) {
            // Includes per-app language selection. Keep unrelated regional preferences out of the list.
            let tags = Locale.preferredLocales.map { $0.identifier(.bcp47).components(separatedBy: "-u-")[0] }
            if !tags.isEmpty { return tags }
        }
        return Locale.preferredLanguages
    }
}
