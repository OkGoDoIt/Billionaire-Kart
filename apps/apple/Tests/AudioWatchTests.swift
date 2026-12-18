import AVFAudio
import XCTest

final class AudioWatchTests: XCTestCase {
    func testTheGameHearsWhenSomethingElsePlaysAndWhenItStops() {
        var playing = true, timers: [DispatchWorkItem] = [], told: [Bool] = []
        let notices = NotificationCenter()
        let w = AudioWatch(read: { playing }, later: { timers.append($1) }, notices: notices)
        w.onChange = { told.append($0) }
        func waiting() -> [DispatchWorkItem] { timers.filter { !$0.isCancelled } }
        XCTAssertTrue(w.others)                                   // known before the first page
        w.look(); XCTAssertEqual(told, []); XCTAssertEqual(waiting().count, 1)
        playing = false; timers.last!.perform()                   // the podcast is over
        XCTAssertEqual(told, [false])
        let n = timers.count
        playing = true; XCTAssertEqual(told, [false]); XCTAssertEqual(timers.count, n)   // nothing is watched while nothing plays
        notices.post(name: AVAudioSession.silenceSecondaryAudioHintNotification, object: nil)
        XCTAssertEqual(told, [false, true])                       // started with a headset, still in the game
        XCTAssertEqual(waiting().count, 1)
        w.rest(); XCTAssertTrue(timers.last!.isCancelled)         // away: no timer is left
        playing = false
        notices.post(name: AVAudioSession.silenceSecondaryAudioHintNotification, object: nil)
        XCTAssertEqual(told, [false, true])
        w.look(); XCTAssertEqual(told, [false, true, false])      // back from the app it was stopped in
    }

    func testHeadphonesAreNotATelevision() {
        for p in [AVAudioSession.Port.headphones, .bluetoothA2DP, .bluetoothLE] { XCTAssertTrue(AudioWatch.wasWorn(p)) }
        for p in [AVAudioSession.Port.HDMI, .airPlay, .carAudio, .builtInSpeaker] { XCTAssertFalse(AudioWatch.wasWorn(p)) }
        XCTAssertFalse(AudioWatch.unplugged(nil))
        XCTAssertFalse(AudioWatch.unplugged([AVAudioSessionRouteChangeReasonKey: AVAudioSession.RouteChangeReason.newDeviceAvailable.rawValue]))
    }
}
