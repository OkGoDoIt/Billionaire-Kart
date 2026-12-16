import TVServices

/// What the Home Screen shows above the app while it stands in the top row: the cup that is under way, a race with friends,
/// and every track. Each picture is a link the app opens (bkart://open/…, Sources/Links.swift). The pictures and the names of
/// the tracks come with the app (scripts/make-shelf.mjs); the cup is what the game last said (shortcuts.state).
final class ContentProvider: TVTopShelfContentProvider {
    override func loadTopShelfContent() async -> TVTopShelfContent? {
        var first: [TVTopShelfSectionedItem] = []
        if let cup = ShelfNote.cup { first.append(item("cup", "Continue \(cup)", "cup", "?go=cup")) }
        first.append(item("friends", "Race with Friends", "friends", "?go=friends"))
        let play = TVTopShelfItemCollection(items: first)
        let tracks = TVTopShelfItemCollection(items: Self.tracks.map { item("track-\($0.id)", $0.name, "track-\($0.id)", "t/\($0.id)/") })
        tracks.title = "Tracks"
        return TVTopShelfSectionedContent(sections: [play, tracks])
    }

    private struct Track: Decodable { let id, name: String }
    private static let tracks: [Track] = Bundle.main.url(forResource: "tracks", withExtension: "json", subdirectory: "Shelf")
        .flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode([Track].self, from: $0) } ?? []

    private func item(_ id: String, _ title: String, _ picture: String, _ path: String) -> TVTopShelfSectionedItem {
        let i = TVTopShelfSectionedItem(identifier: id)
        i.title = title
        i.imageShape = .hdtv
        i.setImageURL(Bundle.main.url(forResource: picture, withExtension: "jpg", subdirectory: "Shelf"), for: [.screenScale1x, .screenScale2x])
        let open = URL(string: "bkart://open/\(path)").map(TVTopShelfAction.init(url:))
        i.displayAction = open
        i.playAction = open
        return i
    }
}
