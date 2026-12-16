import XCTest

final class UnitsTests: XCTestCase {
    func testOnlyAChoiceCounts() {
        XCTAssertNil(Units.chosen(in: Locale(identifier: "en_US")))
        XCTAssertNil(Units.chosen(in: Locale(identifier: "de_DE")))
        XCTAssertEqual(Units.chosen(in: Locale(identifier: "en_US@measure=metric")), "metric")
        XCTAssertEqual(Units.chosen(in: Locale(identifier: "de_DE@measure=ussystem")), "ussystem")
        XCTAssertEqual(Units.chosen(in: Locale(identifier: "en_IE@measure=uksystem")), "uksystem")
    }
}
