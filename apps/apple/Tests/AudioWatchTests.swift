import AVFAudio
import XCTest

final class AudioWatchTests: XCTestCase {
    func testTheGameHearsWhenSomethingElsePlaysAndWhenItStops() {
        var playing = true, timers: [DispatchWorkItem] = [], told: [Bool] = []
        let w = AudioWatch(read: { playing }, later: { timers.append($1) }, notices: NotificationCenter())
        w.onChange = { told.append($0) }
        func waiting() -> [DispatchWorkItem] { timers.filter { !$0.isCancelled } }
        XCTAssertTrue(w.others)                                   // known before the first page
        w.look(); XCTAssertEqual(told, []); XCTAssertEqual(waiting().count, 1)
        playing = false; timers.last!.perform()                   // the podcast is over
        XCTAssertEqual(told, [false])
        let n = timers.count
        playing = true; XCTAssertEqual(told, [false]); XCTAssertEqual(timers.count, n)   // nothing is watched while nothing plays
        w.look(); XCTAssertEqual(told, [false, true])             // back from the app it was started in
        w.rest(); XCTAssertTrue(timers.last!.isCancelled)         // away: no timer is left
    }

    func testHeadphonesAreNotATelevision() {
        for p in [AVAudioSession.Port.headphones, .bluetoothA2DP, .bluetoothLE] { XCTAssertTrue(AudioWatch.wasWorn(p)) }
        for p in [AVAudioSession.Port.HDMI, .airPlay, .carAudio, .builtInSpeaker] { XCTAssertFalse(AudioWatch.wasWorn(p)) }
        XCTAssertFalse(AudioWatch.unplugged(nil))
        XCTAssertFalse(AudioWatch.unplugged([AVAudioSessionRouteChangeReasonKey: AVAudioSession.RouteChangeReason.newDeviceAvailable.rawValue]))
    }
}
