// A Music app that is not there. It answers the very events the real one is asked with, inside this program, so nothing
// on this Mac is opened, asked, or heard. What goes wrong with it is chosen from outside:
//   PRETEND_SAYS=ask|refused|away   it gives no leave, or is not there
//   PRETEND_SECS=8                  every song is this long
//   PRETEND_SILENT=1                it plays, and only silence comes through
//   PRETEND_TICKS=1                 a tick at every second of a song, to measure by
//   PRETEND_CHIRP=1                 instead of a tune the same quarter of a second again and again (see chirp below)
//   PRETEND_PLAYS=1                 it is playing something for its owner already
//   PRETEND_GOES_ON=1               after a song it goes on to something nobody asked for
//   PRETEND_EARLY=3                 it blends: this many seconds before the end of a song it goes on to one that it has picked
//   PRETEND_RATE=44100              what its sound card says it plays, and (PRETEND_OFF, in millionths) how wrong it is
//   PRETEND_SKIPS=1                 now and then the Mac is too busy to hand over that many pieces of the sound in a row
//   PRETEND_TAKES=<file>            when that file is there, it is taken away and the owner of the Mac plays something else
//   PRETEND_SLOW=6                  it answers that late when it is told to play: a song that is still on its way to it
//   PRETEND_MANY=200                that many more albums, for a crate that does not fit on one page
//   PRETEND_NOTES=<file>            where it writes down what it was told, and that nobody listens to it any more
//   PRETEND_NO_PAGES=1              an address that it is told to open leads nowhere: no song from Apple Music can be put on
//   PRETEND_DIES=<file>             when that file is there, it is taken away and the whole program dies
import AppKit
import Carbon
import Foundation

final class Pretend: NSObject, App, Ear {
  private let all = MadeUp()
  private let env = ProcessInfo.processInfo.environment
  var news: () -> Void = {}

  private let lock = NSRecursiveLock()
  private var state = "kPSS"
  /// which song (nil: something nobody asked for), how far in it was, and when
  private var track: Int?
  /// what was on before Music went on by itself
  private var before: Int?
  private var pos = 0.0
  private var since = 0.0
  private var volume: Int32 = 80
  /// the page of Apple Music that is open (its songs), and since when; and whether what is on is being played from it
  private var page: ([Int], since: Double)?
  private var fromPage: [Int] = []

  override init() {
    super.init()
    if let takes = env["PRETEND_TAKES"] {
      Thread.detachNewThread { [self] in
        while true {
          Thread.sleep(forTimeInterval: 0.02)
          if unlink(takes) != 0 { continue }
          lock.lock()
          (state, track, pos, since) = ("kPSP", nil, 0, Clock.ms)
          lock.unlock()
          DispatchQueue.main.async { self.news() }
        }
      }
    }
    if env["PRETEND_PLAYS"] != nil { (state, track, since) = ("kPSP", 0, Clock.ms) }
    let m = NSAppleEventManager.shared()
    for (suite, what) in [("core", "getd"), ("core", "setd"), ("core", "cnte"), ("hook", "Play"), ("hook", "Paus"), ("hook", "Next"), ("hook", "Prev"), ("hook", "Stop"), ("GURL", "GURL")] {
      m.setEventHandler(self, andSelector: #selector(answer(_:reply:)), forEventClass: code(suite), andEventID: code(what))
    }
  }

  // ------------------------------------------------------------ the app

  func address() throws -> Event {
    switch env["PRETEND_SAYS"] {
    case "ask": throw No.ask
    case "refused": throw No.refused
    case "away": throw No.away
    default: return .currentProcess()
    }
  }
  func open() throws { _ = try address() }
  func unseen<T>(_ what: () throws -> T) throws -> T { try what() }
  var store: Int { 143_467 }

  // ------------------------------------------------------------ what it is asked

  private indirect enum Thing { case app, library, list(Int), track(Int?), art(Thing) }
  private struct Nothing: Error { var code: Int32 = -1728 }

  /// What an event points at, and whether that is one thing or several.
  private func things(_ d: Event) throws -> ([Thing], several: Bool) {
    if d.descriptorType == DescType(typeNull) { return ([.app], false) }
    guard let r = d.coerce(toDescriptorType: DescType(typeAERecord)), let from = r.forKeyword(AEKeyword(keyAEContainer)), let data = r.forKeyword(AEKeyword(keyAEKeyData)) else { throw Nothing() }
    let want = letters(r.forKeyword(AEKeyword(keyAEDesiredClass))!.typeCodeValue)
    let form = letters(r.forKeyword(AEKeyword(keyAEKeyForm))!.enumCodeValue)
    // "the first of those whose …": the test is taken apart together with what it is about
    let (inside, several) = try things(from)
    if form == "prop" {
      guard letters(data.typeCodeValue) == "pTrk", state != "kPSS" else {
        // (what nobody asked for is on no playlist)
        if letters(data.typeCodeValue) == "pPla", state != "kPSS", track != nil, fromPage.isEmpty { return ([.library], false) }
        throw Nothing()
      }
      return ([.track(track)], false)
    }
    func within(_ t: Thing) -> [Thing] {
      switch (want, t) {
      case ("cLiP", .app): return [.library]
      case ("cUsP", .app): return all.lists.indices.map { .list($0) }
      case ("cTrk", .library): return all.tracks.indices.prefix(all.owned).map { .track($0) }
      case ("cTrk", .list(let i)): return all.lists[i].tracks.map { .track($0) }
      case ("cArt", .track(let i)): return i.flatMap { all.tracks[$0].cover } == nil ? [] : [.art(t)]
      default: return []
      }
    }
    // (the container of "number 1 of those" is the things that passed the test already)
    var found: [Thing] = several ? inside : inside.flatMap(within)
    if form == "test" {
      guard let t = data.coerce(toDescriptorType: DescType(typeAERecord)), let what = t.forKeyword(AEKeyword(keyAEObject1))?.coerce(toDescriptorType: DescType(typeAERecord))?.forKeyword(AEKeyword(keyAEKeyData)),
        let is_ = t.forKeyword(AEKeyword(keyAEObject2))?.stringValue
      else { throw Nothing() }
      found = try found.filter { try value(letters(what.typeCodeValue), of: $0).stringValue == is_ }
      return (found, true)
    }
    if data.descriptorType == DescType(typeAbsoluteOrdinal) { return (found, true) }
    let n = Int(data.int32Value)
    guard n >= 1, n <= found.count else { throw Nothing() }
    return ([found[n - 1]], false)
  }

  private func value(_ name: String, of t: Thing) throws -> Event {
    func enumerated(_ s: String) -> Event { Event(enumCode: code(s)) }
    switch t {
    case .app:
      switch name {
      case "pPlS": return enumerated(state)
      case "pPos": return state == "kPSS" ? Event(typeCode: OSType(cMissingValue)) : Event(double: where_())
      case "pVol": return Event(int32: volume)
      case "pMut", "pShE": return Event(boolean: false)
      default: throw Nothing()
      }
    case .library: if name == "pPIS" { return Event(string: all.lists[0].id) }
    case .list(let i):
      let l = all.lists[i]
      switch name {
      case "pPIS": return Event(string: l.id)
      case "pnam": return Event(string: l.name)
      case "pSpK": return enumerated(l.kind)
      default: break
      }
    case .track(nil):
      switch name {
      case "pPIS": return Event(string: "0000000000000000")
      case "pnam": return Event(string: "Something Nobody Asked For")
      case "pDur": return Event(double: 200)
      default: return Event(string: "")
      }
    case .track(.some(let i)):
      let k = all.tracks[i]
      switch name {
      case "pPIS": return Event(string: k.id)
      case "pnam": return Event(string: k.name)
      case "pArt": return Event(string: k.artist)
      case "pAlA": return Event(string: k.albumArtist)
      case "pAlb": return Event(string: k.album)
      case "pDur": return Event(double: k.secs)
      case "pDsN": return Event(int32: Int32(k.disc))
      case "pTrN": return Event(int32: Int32(k.no))
      case "pAdd": return Event(date: Date(timeIntervalSince1970: k.added))
      case "pAnt": return Event(boolean: k.many)
      case "pMdK": return enumerated(k.kind)
      case "pClS": return enumerated(k.cloud)
      default: break
      }
    case .art(.track(.some(let i))):
      let k = all.tracks[i]
      if name == "pRaw", let n = k.cover, let d = Drawn.cover(MadeUp.looks[n], title: k.album, by: k.many ? "various" : k.artist, seed: n) { return Event(descriptorType: DescType(typeData), data: d)! }
    default: break
    }
    throw Nothing()
  }

  private func note(_ s: String) {
    guard let path = env["PRETEND_NOTES"], let f = fopen(path, "a") else { return }
    fputs(s + "\n", f)
    fclose(f)
  }

  @objc private func answer(_ e: Event, reply: Event) {
    let what = letters(e.eventID)
    if ["Play", "Paus"].contains(what) { note(what) }
    if what == "Play", let slow = env["PRETEND_SLOW"].flatMap(Double.init) { Thread.sleep(forTimeInterval: slow) }
    lock.lock()
    defer { lock.unlock() }
    if !going, state == "kPSP", where_() >= secs { end() } // (nobody listens, and a song comes to its end all the same)
    let about = e.paramDescriptor(forKeyword: AEKeyword(keyDirectObject)) ?? .null()
    do {
      if let a = try did(letters(e.eventClass) + "/" + letters(e.eventID), about, e) { reply.setParam(a, forKeyword: AEKeyword(keyDirectObject)) }
    } catch {
      reply.setParam(Event(int32: (error as? Nothing)?.code ?? -10000), forKeyword: AEKeyword(keyErrorNumber))
    }
  }
  private func did(_ what: String, _ about: Event, _ e: Event) throws -> Event? {
    switch what {
    case "core/cnte": return Event(int32: Int32(try things(every(letters(e.paramDescriptor(forKeyword: code("kocl"))!.typeCodeValue), of: about)).0.count))
    case "core/getd", "core/setd":
      guard let r = about.coerce(toDescriptorType: DescType(typeAERecord)), let name = r.forKeyword(AEKeyword(keyAEKeyData)).map({ letters($0.typeCodeValue) }), let of = r.forKeyword(AEKeyword(keyAEContainer)) else { throw Nothing() }
      if what == "core/setd" {
        guard name == "pPos", state != "kPSS", let v = e.paramDescriptor(forKeyword: code("data")) else { throw Nothing() }
        (pos, since) = (v.doubleValue, Clock.ms)
        return nil
      }
      let (which, several) = try things(of)
      if !several { return try value(name, of: which[0]) }
      let list = Event.list()
      for t in which { list.insert(try value(name, of: t), at: 0) }
      return list
    case "hook/Play":
      if about.descriptorType != DescType(typeNull) {
        guard case .track(let t)? = try things(about).0.first else { throw Nothing() }
        // (a song does not begin at once; until then Music says that it plays, and stands at nothing)
        (track, pos, since) = (t, 0, Clock.ms + 350)
        fromPage = []
      } else if state == "kPSS", let page, Clock.ms > page.since {
        (track, pos, since) = (page.0[0], 0, Clock.ms + 200)
        fromPage = page.0
      } else {
        guard state == "kPSp" else { throw Nothing() }
        since = Clock.ms + 120
      }
      state = "kPSP"
    case "hook/Paus": if state == "kPSP" { (pos, state) = (where_(), "kPSp") }
    case "hook/Next": end()
    case "hook/Prev":
      if let i = track.flatMap({ fromPage.firstIndex(of: $0) }), i > 0 { (track, pos, since) = (fromPage[i - 1], 0, Clock.ms + 100) } else { (track, pos, since) = (before ?? track, 0, Clock.ms) }
    case "hook/Stop": (state, track, fromPage) = ("kPSS", nil, [])
    case "GURL/GURL":
      note("page")
      let songs = about.stringValue.flatMap { $0.split(separator: "/").last }.flatMap { Int($0) }.flatMap { all.pages[$0] }
      page = env["PRETEND_NO_PAGES"] == nil ? songs.map { ($0, Clock.ms + 400) } : nil
    default: throw Nothing(code: -1708)
    }
    news()
    return nil
  }
  private func where_() -> Double { state == "kPSP" ? pos + max(0, Clock.ms - since) / 1000 : pos }
  private var secs: Double { track.map { all.tracks[$0].secs } ?? 200 }

  /// The song is over.
  private func end() {
    if track != nil { before = track }
    if let i = track.flatMap({ fromPage.firstIndex(of: $0) }), i + 1 < fromPage.count { return (track, pos, since) = (fromPage[i + 1], 0, Clock.ms + 100) }
    if env["PRETEND_GOES_ON"] != nil { (track, pos, since) = (nil, 0, Clock.ms) } else { (state, track) = ("kPSS", nil) }
  }

  // ------------------------------------------------------------ what it sounds like

  private var going = false
  func listen(quietHere: Bool, _ heard: @escaping Heard) throws {
    going = true
    let says = env["PRETEND_RATE"].flatMap(Double.init) ?? 48_000
    let really = says * (1 + (env["PRETEND_OFF"].flatMap(Double.init) ?? 60) / 1e6)
    let silent = env["PRETEND_SILENT"] != nil
    let ticks = env["PRETEND_TICKS"] != nil
    let chirps = env["PRETEND_CHIRP"] != nil ? Self.chirp : []
    let dies = env["PRETEND_DIES"]
    let skips = env["PRETEND_SKIPS"].flatMap(Int.init) ?? 0
    let t = Thread { [self] in
      let frames = 512
      let begun = Clock.ms
      var n = 0
      while going {
        let first = begun + Double(n * frames) * 1000 / really
        let last = first + Double(frames) * 1000 / really
        let wait = last + 2 - Clock.ms
        if wait > 0 { Thread.sleep(forTimeInterval: wait / 1000) }
        var out = [Float](repeating: 0, count: frames * 2)
        lock.lock()
        if state == "kPSP" {
          let from = pos + (first - since) / 1000
          if !silent {
            for i in 0..<frames {
              let p = from + Double(i) / really
              if p >= 0, p < secs, !chirps.isEmpty {
                (out[i * 2], out[i * 2 + 1]) = (chirps[Int(p * 48_000) % chirps.count], chirps[Int(p * 48_000) % chirps.count])
              } else if p >= 0, p < secs { (out[i * 2], out[i * 2 + 1]) = track == nil ? (Float(sin(p * 2 * .pi * 3000)) * 0.5, 0) : tune(track!, p, ticks) }
            }
          }
          let early = track == nil ? 0 : env["PRETEND_EARLY"].flatMap(Double.init) ?? 0
          if early > 0, pos + (last - since) / 1000 >= secs - early {
            (track, pos, since) = (nil, 4.8, Clock.ms) // (some way into it already)
            DispatchQueue.main.async { self.news() }
          } else if pos + (last - since) / 1000 >= secs {
            end()
            DispatchQueue.main.async { self.news() }
          }
        }
        let playing = state == "kPSP"
        lock.unlock()
        if n % 20 == 0, playing, let dies, unlink(dies) == 0 { kill(getpid(), SIGKILL) }
        // (the stamps of a real card are off by a hair)
        if n % 60 < 60 - skips { heard(out, frames, first + Double((n * 7919) % 13 - 6) / 1000, says) }
        n += 1
      }
    }
    t.qualityOfService = .userInteractive
    t.start()
  }
  func stop() {
    if going { note("let go") }
    going = false
  }

  /// From 300 to 3000 Hz, four times a second. A test can make the same, and let a microphone hear it: whenever it
  /// begins, the two fall together, as a record and its echo do.
  private static let chirp: [Float] = (0..<12_000).map { n in
    var v = 0.0
    for k in 75..<750 {
      let round = Double(k * n % 12_000) / 12_000
      let start = Double(k * k) / 1350
      v += sin(2 * .pi * (round + start))
    }
    return Float(v * 0.0055)
  }

  /// A few soft notes, another tune for every song.
  private func tune(_ song: Int, _ p: Double, _ ticks: Bool) -> (Float, Float) {
    let root = 220 * pow(2, Double([0, 3, 5, 7, 10, 2][song % 6]) / 12)
    let chords = [[0, 4, 7, 11], [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, -1, 2, 7]]
    let beat = p / 0.42
    var (l, r) = (0.0, 0.0)
    for back in 0..<4 { // the note that is struck now, and the ones that still sound
      let b = beat.rounded(.down) - Double(back)
      if b < 0 { break }
      let age = (beat - b) * 0.42
      let n = Int(b)
      let chord = chords[n / 8 % 4]
      let note = Double(chord[(n * 3 + song) % 4] + (n % 5 == 4 ? 12 : 0))
      let f = root * pow(2, note / 12)
      let v = min(1, age / 0.006) * exp(-age * 2.6) * 0.16
      let s = (sin(2 * .pi * f * age) + 0.35 * sin(4 * .pi * f * age) + 0.12 * sin(6 * .pi * f * age)) * v
      let pan = Double(n % 4) / 3 * 0.6 + 0.2
      l += s * (1 - pan) * 1.4
      r += s * pan * 1.4
    }
    if ticks {
      let into = p - p.rounded(.down)
      if into < 0.002 {
        let k = 0.8 * sin(into * 2 * .pi * 2000) * sin(into / 0.002 * .pi)
        l = l * 0.2 + k
        r = r * 0.2 + k
      }
    }
    let ends = min(1, (secs - p) / 0.4)
    return (Float(l * ends), Float(r * ends))
  }
}
