import Foundation
import os

/// One log line per event, prefixed "BK:", to stdout (read with `simctl launch --stdout=<file>`) and the unified log
/// (subsystem com.okgodoit.billionairekart). Never log save contents.
enum BKLog {
    private static let logger = Logger(subsystem: "com.okgodoit.billionairekart", category: "shell")
    private static let start = Date()

    static func say(_ text: String) {
        let ms = Int(Date().timeIntervalSince(start) * 1000)
        print("BK: [+\(ms)ms] \(text)")
        fflush(stdout)
        logger.log("\(text, privacy: .public)")
    }
}
