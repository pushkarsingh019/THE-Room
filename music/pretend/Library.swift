// A library that nobody has. Every name in it is made up.
import Foundation

struct MadeUp {
  struct Track {
    var id: String, name: String, artist: String, albumArtist: String, album: String
    var secs: Double, disc: Int, no: Int, added: Double, many: Bool
    var kind = "kMdS", cloud = "kPur"
    /// which cover, or none: as for a song that is only streamed
    var cover: Int?
  }
  struct List { var id: String, name: String, kind: String, tracks: [Int] }
  var tracks: [Track] = []
  var lists: [List] = []
  /// how many of the songs are in the library; the others are only in Apple Music, on pages with these numbers
  var owned = 0
  var pages: [Int: [Int]] = [:]

  // title | by | cover (style, colours) or - | songs
  private static let shelf = """
    Low Sun, Long Shadows|Ines Halloran|sun 0|Porch Light;The Slow Road Home;Copper;Hold the Door;Long Shadows;Before You Wake
    Paper Boats|The Tin Lanterns|boats 1|Paper Boats;Harbour Song;Salt;Letters in a Drawer;Tide Table;Not Yet Asleep
    Night Kitchen|Marlow & Fern|window 2|Kettle;Two Chairs;Crumbs;Half Past Eleven;The Good Knife;Leave a Light On
    Fieldnotes|Oskar Vane|hills 3|First Frost;Fieldnotes;Barley;Weathervane;Nine Miles;The Gate
    Blue Hour|Celeste Amari Trio|arcs 4|Blue Hour;Lamplight;Slow Dance for Nobody;Cigarette Card;Early Tram
    Small Weather|Juniper Row|rain 5|Small Weather;Umbrella Stand;Puddles;Woollen;Clearing Up
    Half Moon Bay Hotel|Dela Rourke|moon 6|Check In;Room Nine;Vacancy;Ice Machine;Late Swim;Check Out
    Soft Machines|Kito & the Relay|dots 7|Relay;Soft Machines;Copy, Copy;Night Shift;Vending;Shutdown
    The Orchard Tapes|Willa Brandt|leaf 8|Windfall;Ladder;Bramley;Wasps;September Again;Cider
    Postcards From the Ferry|Aurelio Stassi|waves 9|Departure;Gulls;Upper Deck;Postcard;Arrival
    Rooms We Rented|Hollis Grey|blocks 10|Fourth Floor;Radiator;Neighbours;Boxes;Spare Key;Deposit
    Tiny Orchestra|Mina Okoro|arcs 11|Overture for Spoons;Tiny Orchestra;Clockwork;March of the Buttons;Lullaby
    Copper & Clay|Bastian Moor|hills 0|Kiln;Riverbed;Copper & Clay;Thumbprint;Glaze
    Sleep Is a Country|Noor Lindqvist|moon 4|Border;Passport;Sleep Is a Country;Anthem;Return Ticket
    Honey on the Radio|The Evening Dials|sun 7|Tuning;Honey on the Radio;Static;Long Wave;Sign-Off
    Winter Coat|Esme Calloway|leaf 3|Winter Coat;Lost Glove;Breath;Snow Day;Thaw
    Everything Is Upstairs|Pascal Winn|window 8|Stairs;Everything Is Upstairs;Attic;Dust;Skylight
    The Long Way Round|Tessa Quill|waves 5|Detour;Service Station;The Long Way Round;Map Fold;Nearly There
    Songs for Two Rooms|Avery Lisle|blocks 1|Wall Between;Knock Twice;Songs for Two Rooms;Same Moon;Goodnight, Goodnight
    Lanterns at Low Tide|Ravi Sorensen|boats 9|Low Tide;Wading;Lanterns;Driftwood;Morning Boats
    Marigold|Lou Castellane|dots 6|Marigold;Yellow Door;Window Box;Pollen;Gone to Seed
    Quiet Engines|Halden Pike|rain 10|Ignition;Quiet Engines;Idle;Overnight Coach;Terminus
    A Map of the Garden|Sunniva Hart|- |Gatepost;Path;The Bench;Pond;Wall;Out Again
    Second Breakfast|The Butter Dishes|- |Toast;Second Breakfast;Jam;Crossword
    """

  init() {
    let day = 86_400.0
    let now = 1_797_000_000.0
    var n = 0
    func id() -> String {
      n += 1
      return String(format: "%016llX", 0xA110_0000_0000_0000 &+ UInt64(n) &* 0x9E37_79B9_7F4A)
    }
    let fixed = ProcessInfo.processInfo.environment["PRETEND_SECS"].flatMap(Double.init)
    for (a, line) in Self.shelf.split(separator: "\n").enumerated() {
      let p = line.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }
      for (i, song) in p[3].split(separator: ";").enumerated() {
        let secs = fixed ?? Double(140 + (a * 37 + i * 53) % 130) + 0.4
        tracks.append(.init(id: id(), name: String(song), artist: p[1], albumArtist: p[1], album: p[0], secs: secs, disc: 1, no: i + 1,
          added: now - Double(a) * 9 * day - Double(i), many: false, cloud: p[2] == "-" ? "kSub" : "kPur", cover: p[2] == "-" ? nil : a))
      }
    }
    // an album by many people, a song that came by itself, and things that do not belong in a crate
    for (i, (song, by)) in [("Candle Carol", "Ines Halloran"), ("Eleven Bells", "The Tin Lanterns"), ("Mistletoe Waltz", "Celeste Amari Trio"), ("Snow on the Line", "Halden Pike")].enumerated() {
      tracks.append(.init(id: id(), name: song, artist: by, albumArtist: "", album: "A Lamp in Every Window", secs: fixed ?? 171, disc: 1, no: i + 1, added: now - 4 * day, many: true, cover: 24))
    }
    tracks.append(.init(id: id(), name: "Voice Memo Waltz", artist: "Juniper Row", albumArtist: "", album: "", secs: fixed ?? 95, disc: 0, no: 0, added: now - 12 * day, many: false, cover: nil))
    tracks.append(.init(id: id(), name: "A Film About Trains", artist: "", albumArtist: "", album: "", secs: 5400, disc: 0, no: 0, added: now, many: false, kind: "kVdM", cover: nil))
    tracks.append(.init(id: id(), name: "Taken Down", artist: "Nobody", albumArtist: "Nobody", album: "Gone", secs: 200, disc: 1, no: 1, added: now, many: false, cloud: "kRev", cover: nil))

    for i in 0..<(ProcessInfo.processInfo.environment["PRETEND_MANY"].flatMap(Int.init) ?? 0) {
      let by = "Box \(i / 12 + 1)"
      tracks.append(.init(id: id(), name: "Side \(i + 1)", artist: by, albumArtist: by, album: "From the Attic, \(i + 1)", secs: fixed ?? 180, disc: 1, no: 1, added: now - Double(400 + i) * day, many: false, cover: nil))
    }

    owned = tracks.count
    for (number, album, by, songs) in [
      (9001, "Far Harbour", "Isla Trent", ["Lighthouse", "Ferry Lights", "Breakwater", "Salt Air", "Last Boat"]), (9002, "One Match", "Theo Vance", ["One Match"]),
    ] {
      pages[number] = songs.indices.map { tracks.count + $0 }
      for (i, song) in songs.enumerated() {
        tracks.append(.init(id: id(), name: song, artist: by, albumArtist: by, album: album, secs: fixed ?? Double(150 + i * 7), disc: 0, no: 0, added: 0, many: false, cloud: "kUnk", cover: nil))
      }
    }

    func pick(_ names: [String]) -> [Int] { names.compactMap { name in tracks.firstIndex { $0.name == name } } }
    lists = [
      .init(id: id(), name: "Library", kind: "kSpL", tracks: Array(0..<owned)),
      .init(id: id(), name: "Music", kind: "kSpZ", tracks: Array(0..<owned)),
      .init(id: id(), name: "Older", kind: "kSpF", tracks: []),
      .init(id: id(), name: "Sunday, slowly", kind: "kNon", tracks: pick(["Porch Light", "Two Chairs", "Blue Hour", "Windfall", "Breath", "Slow Dance for Nobody", "Marigold"])),
      .init(id: id(), name: "for the kitchen", kind: "kNon", tracks: pick(["Kettle", "Honey on the Radio", "Relay", "Toast", "Yellow Door", "Paper Boats"])),
      .init(id: id(), name: "driving home at night", kind: "kNon", tracks: pick(["Overnight Coach", "Long Wave", "Service Station", "Night Shift", "Nearly There"])),
      .init(id: id(), name: "the first winter", kind: "kNon", tracks: pick(["Same Moon", "Snow Day", "Lamplight", "First Frost", "Goodnight, Goodnight"])),
      .init(id: id(), name: "rain on the window", kind: "kNon", tracks: pick(["Puddles", "Gulls", "Small Weather", "Low Tide"])),
      .init(id: id(), name: "nothing in it yet", kind: "kNon", tracks: []),
    ]
  }

  /// "sun 0" and so on, for the cover with this number
  static let looks: [(String, Int)] = shelf.split(separator: "\n").map {
    let p = $0.split(separator: "|")[2].split(separator: " ")
    return (String(p[0]), p.count > 1 ? Int(p[1]) ?? 0 : 0)
  } + [("window", 6)]
}
