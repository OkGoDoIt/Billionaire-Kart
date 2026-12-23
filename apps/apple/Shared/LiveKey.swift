#if LIVE_ONLY
/// The public half of the key that signs the lists of live updates (docs/native/live-updates.md). The other half never leaves
/// the Mac that publishes them.
enum LiveKey {
    // A throwaway key, for trying it out: its private half is the SHA-256 of "billionaire-kart throwaway", which anyone can
    // work out. Whoever puts the real key here takes this note and the #error out.
    #if !DEBUG
    #error("LiveKey.swift still has the throwaway key. A build for players that takes live updates needs the real one.")
    #endif
    static let pem = """
        -----BEGIN PUBLIC KEY-----
        MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAErggmh+Qig1oCLTJpUSbDQYSG4N2V
        N0yN+2jskgLga9F3oHHr3qR+SrqKQHEuW9HW9Px2eQYBtggPtYMDbUCy/Q==
        -----END PUBLIC KEY-----
        """
}
#endif
