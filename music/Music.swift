// What the room wants from the Music app, and nothing more: what is in the library, the picture on a sleeve, play this
// one song, pause. Nothing in the library is ever changed.
import AppKit
import Foundation

struct Seen {
  var state = "stopped"
  var id = "", name = "", by = "", album = "", albumBy = "", list = ""
  var secs = 0.0, pos = 0.0
  /// when that was so
  var host = Clock.ms
}

/// The Mac's own steady clock, in milliseconds. The sound is stamped by the same one.
enum Clock {
  private static let scale: Double = {
    var t = mach_timebase_info_data_t()
    mach_timebase_info(&t)
    return Double(t.numer) / Double(t.denom) / 1e6
  }()
  static func ms(of ticks: UInt64) -> Double { Double(ticks) * scale }
  static var ms: Double { ms(of: mach_absolute_time()) }
}

/// The Music app as a program: whether it runs, and opening it.
protocol App: AnyObject {
  /// where to send events to; it is not opened by this
  func address() throws -> Event
  /// Open it if it is shut, behind everything else. It may take a few seconds before it answers.
  func open() throws
  /// Do something that would bring its window up, without that being seen; and the number of the shop it buys from (see Far.swift).
  func unseen<T>(_ what: () throws -> T) throws -> T
  var store: Int { get }
}

final class TheRealApp: App {
  static let name = "com.apple.Music"
  private var pid: pid_t = 0

  /// (The list of what is running is empty for a few milliseconds now and then, so a number once found is looked up by itself.)
  private var alive: Bool {
    guard pid > 0 else { return false }
    var path = [CChar](repeating: 0, count: 4096)
    guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else { return false }
    return String(cString: path).hasSuffix("/Music.app/Contents/MacOS/Music")
  }
  func address() throws -> Event {
    if !alive {
      pid = NSRunningApplication.runningApplications(withBundleIdentifier: Self.name).first?.processIdentifier ?? 0
      if !alive { throw No.away }
    }
    return Event(processIdentifier: pid)
  }
  func open() throws {
    if (try? address()) != nil { return }
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: Self.name) else { throw No.away }
    let how = NSWorkspace.OpenConfiguration()
    how.activates = false
    how.hides = true
    how.addsToRecentItems = false
    how.promptsUserIfNeeded = false
    let done = DispatchSemaphore(value: 0)
    NSWorkspace.shared.openApplication(at: url, configuration: how) { _, _ in done.signal() }
    _ = done.wait(timeout: .now() + 15)
    // it is there about four seconds before it listens
    let other = Other(address: address)
    let until = Date().addingTimeInterval(15)
    while Date() < until {
      do {
        if try other.get(property("pPlS", of: theApp), patience: 1) != nil { return }
      } catch let no as No where no == .refused || no == .ask {
        throw no
      } catch {}
      Thread.sleep(forTimeInterval: 0.25)
    }
    throw No.away
  }
}

final class Music {
  let app: App
  let other: Other
  init(_ app: App) {
    self.app = app
    other = Other(address: app.address)
  }
  private var library: Event { number(1, "cLiP", of: theApp) }

  func open() throws { try app.open() }
  /// It is not running. (An event can also be lost on the way to one that is.)
  var shut: Bool { (try? app.address()) == nil }
  func count() throws -> Int { try other.count("cTrk", of: library) }
  /// Is the library still what it was? A number that is another one as soon as a song has been added or taken out, and the
  /// playlists, which change more often than that. It takes Music far less than reading everything.
  func glance(breathe: () -> Void) throws -> [String: Any] {
    let ids = try other.get(property("pPIS", of: every("cTrk", of: library)), patience: 90)?.items.map(\.text) ?? []
    breathe()
    return ["songs": ids.count, "sum": Self.sum(ids), "lists": try lists(breathe)]
  }
  private static func sum(_ ids: [String]) -> String {
    var h: UInt64 = 0xcbf2_9ce4_8422_2325
    for id in ids { for c in id.utf8 { h = (h ^ UInt64(c)) &* 0x100_0000_01b3 } }
    return String(h, radix: 16)
  }

  /// The whole library, as one long column for each thing worth knowing about a song. Between two columns there is time
  /// for something that will not wait (`breathe`).
  func everything(breathe: () -> Void) throws -> [String: Any] {
    for _ in 0..<3 {
      func column(_ name: String) throws -> [Event] {
        breathe()
        return try other.get(property(name, of: every("cTrk", of: library)), patience: 90)?.items ?? []
      }
      let ids = try column("pPIS").map(\.text)
      let n = ids.count
      let kind = try column("pMdK").map(\.word)
      let cloud = try column("pClS").map(\.word)
      let name = try column("pnam").map(\.text)
      let artist = try column("pArt").map(\.text)
      let albumArtist = try column("pAlA").map(\.text)
      let album = try column("pAlb").map(\.text)
      let secs = try column("pDur").map(\.real)
      let disc = try column("pDsN").map { Int($0.int32Value) }
      let no = try column("pTrN").map { Int($0.int32Value) }
      let added = try column("pAdd").map { $0.dateValue?.timeIntervalSince1970 ?? 0 }
      let many = try column("pAnt").map(\.booleanValue)
      // (somebody added or took out a song in the middle of it: the columns do not match, so once more)
      guard [kind.count, cloud.count, name.count, artist.count, albumArtist.count, album.count, secs.count, disc.count, no.count, added.count, many.count].allSatisfy({ $0 == n }) else { continue }
      // only songs, and only those that can still be played
      let gone: Set = ["kRem", "kErr", "kPrR", "kRev"]
      let keep = (0..<n).filter { ["kMdS", "kUnk"].contains(kind[$0]) && !gone.contains(cloud[$0]) }
      func only<T>(_ c: [T]) -> [T] { keep.map { c[$0] } }
      return [
        "sum": Self.sum(ids), "id": only(ids), "name": only(name), "artist": only(artist), "albumArtist": only(albumArtist), "album": only(album),
        "secs": only(secs).map { ($0 * 100).rounded() / 100 }, "disc": only(disc), "no": only(no), "added": only(added).map { $0.rounded() }, "many": only(many),
        "lists": try lists(breathe),
      ]
    }
    throw No.away
  }

  /// The playlists that somebody made, in the order Music has them. (Not the folders, and not the library itself.)
  private func lists(_ breathe: () -> Void) throws -> [[String: Any]] {
    let all = every("cUsP", of: theApp)
    let ids = try other.get(property("pPIS", of: all))?.items.map(\.text) ?? []
    let names = try other.get(property("pnam", of: all))?.items.map(\.text) ?? []
    let kinds = try other.get(property("pSpK", of: all))?.items.map(\.word) ?? []
    guard names.count == ids.count, kinds.count == ids.count else { return [] }
    return try ids.indices.filter { ["kNon", "kSpG"].contains(kinds[$0]) }.map {
      breathe()
      return ["id": ids[$0], "name": names[$0], "songs": try other.count("cTrk", of: list(ids[$0]))]
    }
  }
  private func list(_ id: String) -> Event { number(1, "cUsP", of: those("cUsP", where: "pPIS", is: id, of: theApp)) }
  private func song(_ id: String) -> Event { number(1, "cTrk", of: those("cTrk", where: "pPIS", is: id, of: library)) }

  func songs(ofList id: String) throws -> [String] {
    try other.get(property("pPIS", of: every("cTrk", of: list(id))), patience: 60)?.items.map(\.text) ?? []
  }

  enum Face { case song(String), list(String), now }
  /// The picture on the sleeve, as Music has it; nil when it has none (which happens for songs that are only streamed).
  func cover(_ of: Face) throws -> Data? {
    let whose: Event
    switch of {
    case .song(let id): whose = song(id)
    case .list(let id): whose = list(id)
    case .now: whose = property("pTrk", of: theApp)
    }
    let art = number(1, "cArt", of: whose)
    for name in ["pRaw", "pPCT"] {
      do {
        if let d = try other.get(property(name, of: art)), !d.missing, d.data.count > 100 { return d.data }
      } catch let no as No where no == .wont { continue } // that is how it says that there is none
    }
    return nil
  }

  func seen() throws -> Seen {
    var s = Seen()
    let state = try other.get(property("pPlS", of: theApp))?.word ?? "kPSS"
    s.state = state == "kPSp" ? "paused" : state == "kPSS" ? "stopped" : "playing"
    if s.state == "stopped" { return s }
    let before = Clock.ms
    s.pos = try other.get(property("pPos", of: theApp))?.real ?? 0
    s.host = (before + Clock.ms) / 2
    let track = property("pTrk", of: theApp)
    func about(_ name: String) -> Event? { (try? other.get(property(name, of: track), patience: 4)) ?? nil }
    s.id = about("pPIS")?.text ?? ""
    s.name = about("pnam")?.text ?? ""
    // (the rest of it does not change while a song is on; two songs that are not in the library can have the same id)
    let known = s.id == last.id && s.name == last.name && !s.name.isEmpty
    if !known {
      // (another song than a moment ago: it may have begun between the two answers, and then that was the old one's place)
      let before = Clock.ms
      s.pos = try other.get(property("pPos", of: theApp))?.real ?? 0
      s.host = (before + Clock.ms) / 2
    }
    if known {
      (s.by, s.album, s.albumBy, s.secs, s.list) = (last.by, last.album, last.albumBy, last.secs, last.list)
      return s
    }
    s.by = about("pArt")?.text ?? ""
    s.album = about("pAlb")?.text ?? ""
    s.albumBy = about("pAlA")?.text ?? ""
    s.secs = about("pDur")?.real ?? 0
    s.list = ((try? other.get(property("pPIS", of: property("pPla", of: theApp)))) ?? nil)?.text ?? ""
    last = s
    return s
  }
  private var last = Seen()

  /// Play this one song and then stop. `at` is where in it to begin, in seconds. `breathe` is called right before it begins.
  func play(_ id: String, at: Double, breathe: () -> Void) throws {
    let now = try seen()
    if now.state == "paused", now.id == id, at > 0 {
      try other.set(property("pPos", of: theApp), to: Event(double: at))
      try patiently { try other.send("hook", "Play") }
      return
    }
    // (what was playing stops first, so that its last note is not taken for the new one's first)
    if now.state == "playing" { try pause() }
    guard try other.get(property("pPIS", of: song(id))) != nil else { throw No.wont }
    breathe()
    try patiently { try other.send("hook", "Play", song(id), ["POne": Event(boolean: true)]) }
    if at <= 0 { return }
    // a song can only be moved along once it has begun
    let until = Date().addingTimeInterval(8)
    var others: Seen?
    while Date() < until {
      if let s = try? seen(), s.state == "playing", s.pos > 0 {
        if s.id == id { break }
        // (seen once it may be what was on before; still there a moment later, somebody at the Mac has chosen it)
        if s.name.isEmpty || s.id != others?.id || s.name != others?.name { others = s.name.isEmpty ? nil : s }
        else if s.host - others!.host > 300 { return }
      }
      Thread.sleep(forTimeInterval: 0.1)
    }
    if others != nil, (try? seen())?.id != id { return }
    try other.set(property("pPos", of: theApp), to: Event(double: at))
  }
  /// Music does not answer while it waits for a song that is streamed, and begins all the same.
  func patiently(_ what: () throws -> Void) throws {
    do { try what() } catch No.slow {}
  }

  /// Go on with the song that it stands at, if that is still this one. (If it plays already, that is what was wanted.)
  func resume(_ id: String, _ name: String, at: Double) throws {
    let now = try seen()
    guard now.state != "stopped", now.name == name, id.isEmpty || now.id == id else { throw No.wont }
    if now.state == "playing" { return }
    if at > 0, now.secs > 0 { try other.set(property("pPos", of: theApp), to: Event(double: at)) }
    try patiently { try other.send("hook", "Play") }
  }
  /// The song that is on, from its beginning.
  func rewind() throws { try other.set(property("pPos", of: theApp), to: Event(double: 0)) }

  /// Always "pause", never "play or pause": asked twice, it must not begin again.
  func pause() throws {
    try other.send("hook", "Paus")
    // only when it is really quiet may it be let out of the speakers again
    for _ in 0..<30 {
      if try other.get(property("pPlS", of: theApp))?.word != "kPSP" { return }
      Thread.sleep(forTimeInterval: 0.05)
    }
    throw No.away
  }
  /// The same, for when Music may be too busy to answer: it is told, and nobody waits.
  func hush() { other.tell("hook", "Paus") }
  func next() throws { try patiently { try other.send("hook", "Next") } }
  /// The song before this one. (Further into a song, Music takes that for its beginning: so it is put there first.)
  func previous() throws {
    try rewind()
    try patiently { try other.send("hook", "Prev") }
  }

  /// Why Music may be playing without a sound: it was turned down.
  func turnedDown() -> Bool {
    let muted = ((try? other.get(property("pMut", of: theApp))) ?? nil)?.booleanValue ?? false
    let volume = ((try? other.get(property("pVol", of: theApp))) ?? nil)?.int32Value ?? 100
    return muted || volume == 0
  }
}
