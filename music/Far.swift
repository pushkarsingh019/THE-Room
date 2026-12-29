// Putting on a song that is not in the library, but in Apple Music. Music has no word for that. What it does have is "open
// this address", which shows an album's page; and when nothing is on, "play" begins with the page that is open. From there
// "next" leads to the song. Apple has not written this down anywhere, so nothing here is taken on trust: a song counts
// only when Music itself says that it is on it, and when it does not work, Music is quiet again and the room is told so.
// Nothing is added to the library, and none of Music's settings is touched. All of it is in this file.
import AppKit
import Foundation

struct FarSong {
  /// the number that Apple has given the album, and what is on it, in order
  let album: Int
  let songs: [(name: String, secs: Double)]
  /// which of them it is, counted from 1
  let no: Int
  /// goes up with every one that is asked for
  let mark: Int

  init?(_ m: [String: Any]) {
    guard let album = m["album"] as? Int, album > 0, let no = m["no"] as? Int, let names = m["names"] as? [String], let secs = m["secs"] as? [Double],
      names.count == secs.count, names.indices.contains(no - 1)
    else { return nil }
    (self.album, self.no, self.mark, songs) = (album, no, m["mark"] as? Int ?? 0, Array(zip(names, secs)))
  }
  /// Where on the album is what Music says it is playing? Both its name and its length have to be right.
  func place(_ s: Seen) -> Int? {
    func fits(_ i: Int) -> Bool {
      let (a, b) = (Self.plain(songs[i].name), Self.plain(s.name))
      return !b.isEmpty && (a == b || a.hasPrefix(b) || b.hasPrefix(a)) && (s.secs <= 0 || songs[i].secs <= 0 || abs(s.secs - songs[i].secs) < 2)
    }
    return fits(no - 1) ? no : songs.indices.first(where: fits).map { $0 + 1 }
  }
  private static func plain(_ s: String) -> String {
    let letters = s.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).filter { $0.isLetter || $0.isNumber }
    return letters.isEmpty ? s : letters
  }
}

final class Far {
  private let music: Music
  private var other: Other { music.other }
  /// It is there by then, or it does not come: the room waits a little longer than this.
  private let patience = 13_000.0
  /// the album that was opened last
  private var standing = 0
  private let lock = NSLock()
  private var dropped = Int.min

  init(_ music: Music) { self.music = music }

  /// The room does not want this one any more, nor any before it. (This comes in from another thread, in the middle of it.)
  func drop(_ mark: Int) { lock.withLock { dropped = max(dropped, mark) } }

  /// Play it, from `at` seconds in. What comes back is what Music calls it.
  func play(_ it: FarSong, at: Double) throws -> Seen {
    let until = Clock.ms + patience
    func goOn() throws { if Clock.ms > until || lock.withLock({ it.mark <= dropped }) { throw No.wont } }
    do {
      let now = try music.seen()
      if standing == it.album, let k = it.place(now), now.state != "stopped" {
        if k == it.no, now.state == "paused", at > 0 { return try begin(now, at) }
        // (the last song is over, and Music has gone on to this one by itself: nothing of it is lost)
        if k == it.no, now.state == "playing", at <= 0, now.pos < 2 { return now }
        if let s = try walk(it, from: k, goOn) { return try begin(s, at) }
      }
      if now.state == "playing" { try music.pause() }
      return try music.app.unseen {
        let first = try open(it, goOn)
        if it.no == 1, first.place == 1, at <= 0 { return first.seen } // (it was quiet before this)
        guard let s = try walk(it, from: first.place, goOn) else { throw No.wont }
        return try begin(s, at)
      }
    } catch {
      standing = 0
      try? music.pause()
      throw error
    }
  }

  /// The album's page, and Music playing from it.
  private func open(_ it: FarSong, _ goOn: () throws -> Void) throws -> (seen: Seen, place: Int) {
    try goOn()
    standing = 0
    // (without a country in it, it is the one that this account belongs to)
    try music.patiently { try other.send("GURL", "GURL", Event(string: "itmss://music.apple.com/album/\(it.album)"), patience: 4) }
    while true {
      // the page takes a moment to come, and until then "play" does nothing, or goes on with something else
      Thread.sleep(forTimeInterval: 0.3)
      try goOn()
      try other.send("hook", "Stop")
      try music.patiently { try other.send("hook", "Play", patience: 3) }
      if let s = try wait(0.9, goOn, { it.place($0) != nil }) {
        standing = it.album
        return (s, it.place(s)!)
      }
    }
  }

  /// From one song of the album to the one that is wanted. nil: Music is not where it seemed to be.
  private func walk(_ it: FarSong, from: Int, _ goOn: () throws -> Void) throws -> Seen? {
    var k = from
    // (its owner may have set Music to shuffle, and that is left as it is: then every song comes once, in any order)
    let mixed = ((try? other.get(property("pShE", of: theApp))) ?? nil)?.booleanValue ?? false
    for _ in 0...(it.songs.count * 2) {
      try goOn()
      if k == it.no, let s = try wait(0.3, goOn, { it.place($0) == it.no }) { return s }
      for _ in 0..<(mixed ? 1 : max(1, abs(it.no - k))) {
        try goOn()
        try music.patiently { try other.send("hook", !mixed && it.no < k ? "Prev" : "Next", patience: 3) }
      }
      if let s = try wait(mixed ? 0.8 : 2, goOn, { mixed ? it.place($0) != nil && it.place($0) != k : it.place($0) == it.no }) {
        k = it.place(s)!
        continue
      }
      guard let s = try? music.seen(), let now = it.place(s) else { return nil }
      k = now
    }
    return nil
  }

  /// It is the right one. It begins once more, after a moment of silence, so that nothing of the way there is heard.
  private func begin(_ s: Seen, _ at: Double) throws -> Seen {
    if s.state == "playing" {
      try music.pause()
      Thread.sleep(forTimeInterval: 0.25)
    }
    try other.set(property("pPos", of: theApp), to: Event(double: max(0, at)))
    try music.patiently { try other.send("hook", "Play") }
    return s
  }

  private func wait(_ secs: Double, _ goOn: () throws -> Void, _ right: (Seen) -> Bool) throws -> Seen? {
    let until = Clock.ms + secs * 1000
    while Clock.ms < until {
      try goOn()
      if let s = try? music.seen(), s.state == "playing", right(s) { return s }
      Thread.sleep(forTimeInterval: 0.04)
    }
    return nil
  }
}

extension TheRealApp {
  /// Which of Apple's shops the account in Music belongs to, as this Mac has noted it down: a number, like 143441 for the
  /// United States. (StoreKit has a proper question for this, but it answers for the App Store, and that can be another one.)
  var store: Int {
    let noted = CFPreferencesCopyAppValue("AccountsNotificationPlugin.ActiveStorefrontIdentifier" as CFString, "com.apple.itunesstored" as CFString) as? String
    return Int(noted?.prefix { $0.isNumber } ?? "") ?? 0
  }

  /// An address makes Music come out, whatever it is told: once at once, and again when the page has come. When it was not to
  /// be seen before, it is hidden again in the same moment, until the song is on and a little longer. When somebody has it
  /// open, it stays open, and whoever fetches it to the front in the middle of this keeps it. It never gets there by itself.
  func unseen<T>(_ what: () throws -> T) throws -> T {
    try open()
    guard let it = NSRunningApplication.runningApplications(withBundleIdentifier: Self.name).first else { throw No.away }
    let other = Other(address: address)
    let shown = (try? other.get(property("pvis", of: every("cwin", of: theApp))))??.items.contains(where: \.booleanValue) ?? false
    if shown, !it.isHidden { return try what() }
    func hide() { if !it.isHidden, !it.isActive { it.hide() } }
    hide()
    let hidden = Date().addingTimeInterval(1)
    while !it.isHidden, Date() < hidden { Thread.sleep(forTimeInterval: 0.02) }
    let watch = it.observe(\.isHidden, options: [.new]) { _, _ in hide() }
    defer {
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
        watch.invalidate()
        hide()
      }
    }
    return try what()
  }
}
