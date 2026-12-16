import Foundation

/// The measurement system the player chose in Settings (Language & Region): "metric", "ussystem", or "uksystem", for
/// `BKShell.units`. Nil when they never chose one and it only follows their region; the game then goes by the time zone.
@objc(BKUnits) final class Units: NSObject {
    static func chosen(in locale: Locale) -> String? { Locale.Components(locale: locale).measurementSystem?.identifier }
    @objc static var chosen: String? { chosen(in: .current) }
}
