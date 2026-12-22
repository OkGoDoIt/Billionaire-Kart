import XCTest

final class UnitsTests: XCTestCase {
    func testOnlyAChoiceCounts() {
        XCTAssertNil(Units.chosen(in: Locale(identifier: "en_US")))
        XCTAssertNil(Units.chosen(in: Locale(identifier: "de_DE")))
        XCTAssertEqual(Units.chosen(in: Locale(identifier: "en_US@measure=metric")), "metric")
        XCTAssertEqual(Units.chosen(in: Locale(identifier: "de_DE@measure=ussystem")), "ussystem")
        XCTAssertEqual(Units.chosen(in: Locale(identifier: "en_IE@measure=uksystem")), "uksystem")
        for tag in ["en", "en-LR", "en-US-u-ms-invalid", "en-US-u-ms-metric-foo", "en-US-x-u-ms-metric", "es-GB-u-mu-celsius"] {
            XCTAssertNil(Units.chosen(in: Locale(identifier: tag)), tag)
        }
    }

    func testRegionIsIndependentOfLanguageAndMeasurement() {
        let locale = Locale(identifier: "es-US-u-ms-metric-rg-gbzzzz")
        XCTAssertEqual(Units.region(in: locale), "US")
        XCTAssertEqual(Units.regionOverride(in: locale), "GB")
        XCTAssertEqual(Units.chosen(in: locale), "metric")
        XCTAssertEqual(Units.region(in: Locale(identifier: "zh-Hant-TW")), "TW")
        for tag in ["en", "zh-Hant", "ar-001", "und", "en-ZZ"] {
            XCTAssertNil(Units.region(in: Locale(identifier: tag)), tag)
        }
        for tag in ["es-US", "en-US-u-rg-gb", "en-US-x-u-rg-uszzzz", "en-US-u-rg-zzzzzz"] {
            XCTAssertNil(Units.regionOverride(in: Locale(identifier: tag)), tag)
        }
    }
}
