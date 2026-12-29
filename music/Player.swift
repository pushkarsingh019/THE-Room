// What the room asks for, done: reading out the library, playing one song, listening to it, and saying what Music does.
import Foundation

final class Player {
  private let line: Line
  private let music: Music
  private let far: Far
  private let ear: Ear
  /// has the owner of this Mac been asked, and has sound come through since?
  private let mayListen: () -> Bool
  private var work: Work!
  private let packing = DispatchQueue(label: "packing", qos: .userInitiated)
  private var steady: Steady!
  private var packer: Packer!

  private var listening = false
  /// Music was playing when it was looked at last, and has not been told to stop since
  private var plays = false
  /// Music was told to begin something, and is looked at often until it has
  private var hurryUntil = Date.distantPast
  /// when something other than silence came through last (only touched where it is packed), since when Music says that it
  /// plays, and when the room was told that nothing comes
  private var lastSound = 0.0
  private var playingSince: Double?
  private var toldOfSilence: Double?

  init(_ line: Line, _ music: Music, _ ear: Ear, mayListen: @escaping () -> Bool) throws {
    self.line = line
    self.music = music
    far = Far(music)
    self.ear = ear
    self.mayListen = mayListen
    let packer = try Packer { line.sound($0) }
    self.packer = packer
    steady = Steady { run, first, sound in
      do { try packer.take(run, first, sound) } catch { line.log("packing: \(error)") }
    }
    work = Work { [unowned self] in look() }
  }

  /// Music says by itself that something has changed.
  func news() { if listening { work.lookAgain(in: 0.05) } }

  func hear(_ m: [String: Any]) {
    guard let id = m["re"] as? Int, let what = m["do"] as? String else { return }
    switch what {
    case "hello": line.say(["re": id, "v": 1, "pid": Int(getpid())])
    case "clock": line.say(["re": id, "host": Clock.ms])
    case "drop": // (at once, and not when it is its turn: it is about what is being done just now)
      far.drop(m["mark"] as? Int ?? 0)
      line.say(["re": id])
    default:
      let when: Work.When = ["count", "library"].contains(what) ? .later : ["list", "cover"].contains(what) ? .soon : .now
      work.at(when) { [self] in
        do {
          let answer = try doIt(what, m, id)
          if let answer { line.say(answer.merging(["re": id]) { a, _ in a }) }
        } catch {
          let no = error as? No
          if no == nil { line.log("\(what): \(error)") }
          line.say(["re": id, "err": no == nil || no == .slow ? "away" : no!.rawValue])
        }
      }
    }
  }

  private func doIt(_ what: String, _ m: [String: Any], _ id: Int) throws -> [String: Any]? {
    let song = m["id"] as? String ?? ""
    switch what {
    case "count":
      try music.open()
      return try music.glance { work.breathe() }
    case "library":
      try music.open()
      return try music.everything { work.breathe() }
    case "list":
      try music.open()
      return ["ids": try music.songs(ofList: song)]
    case "cover":
      try music.open()
      let face: Music.Face = (m["song"] as? String).map { .song($0) } ?? (m["list"] as? String).map { .list($0) } ?? .now
      let size = min(1200, max(40, m["size"] as? Int ?? 240))
      line.picture(id, try music.cover(face).flatMap { sleeve($0, size) } ?? Data())
      return nil
    case "seen":
      // (a Music that is shut plays nothing; one that does not answer may well be playing something for its owner)
      do { return words(try music.seen()) } catch No.away where music.shut { return words(Seen()).merging(["shut": true]) { a, _ in a } }
    case "play":
      hurryUntil = Date().addingTimeInterval(20)
      defer { work.lookAgain(in: 0.05) }
      try music.play(song, at: m["at"] as? Double ?? 0) {}
      return [:]
    case "far":
      guard let it = FarSong(m) else { throw No.wont }
      hurryUntil = Date().addingTimeInterval(20)
      defer { work.lookAgain(in: 0.05) }
      try music.open()
      let s = try far.play(it, at: m["at"] as? Double ?? 0)
      return ["name": s.name, "by": s.by, "secs": s.secs]
    case "store":
      return ["store": music.app.store]
    case "next":
      hurryUntil = Date().addingTimeInterval(3)
      try music.next()
      work.lookAgain(in: 0.2)
      return [:]
    case "previous":
      hurryUntil = Date().addingTimeInterval(3)
      try music.previous()
      work.lookAgain(in: 0.2)
      return [:]
    case "resume":
      hurryUntil = Date().addingTimeInterval(20)
      defer { work.lookAgain(in: 0.05) }
      try music.resume(song, m["name"] as? String ?? "", at: m["at"] as? Double ?? 0)
      return [:]
    case "rewind":
      try music.rewind()
      work.lookAgain(in: 0.05)
      return [:]
    case "pause":
      try music.pause()
      plays = false
      return [:]
    case "listen":
      try listen(m["on"] as? Bool ?? false)
      return [:]
    default: throw No.wont
    }
  }

  private func listen(_ on: Bool) throws {
    if on == listening { return }
    if on {
      guard mayListen() else { throw No.ask }
      try music.open()
      packing.sync { [self] in
        steady.begin()
        lastSound = 0
      }
      (playingSince, toldOfSilence) = (nil, nil)
      try ear.listen(quietHere: true) { [self] sound, frames, host, rate in
        packing.async { [self] in
          if sound.contains(where: { abs($0) > 1e-6 }) { lastSound = Clock.ms }
          steady.take(sound, frames, host, rate)
        }
      }
      listening = true
      work.lookAgain(in: 0.5)
    } else {
      listening = false
      work.lookAgain(in: nil)
      if !plays { quiet() } // (what its owner has chosen there is to be heard at once)
      ear.stop()
    }
  }
  /// Music says that it has stopped, and may still be fading out: the last of that is not to be heard on this Mac either.
  private func quiet() {
    let until = Date().addingTimeInterval(1)
    while Date() < until, Clock.ms - packing.sync(execute: { lastSound }) < 150 { Thread.sleep(forTimeInterval: 0.02) }
  }

  private func words(_ s: Seen) -> [String: Any] {
    ["state": s.state, "id": s.id, "name": s.name, "by": s.by, "album": s.album, "albumBy": s.albumBy, "list": s.list, "secs": s.secs, "pos": s.pos, "host": s.host]
  }
  /// What is Music doing? The room passes the sound on as far as this says that it may. When a song is about to end, or was
  /// told to begin, it is looked at more often.
  private func look() {
    guard listening else { return }
    var again = 0.25
    do {
      let s = try music.seen()
      line.say(words(s).merging(["ev": "seen"]) { a, _ in a })
      plays = s.state == "playing"
      let going = plays && s.pos > 0
      if !going && Date() < hurryUntil { again = 0.1 }
      if going {
        hurryUntil = .distantPast
        if s.secs > 0, s.secs - s.pos < 2.5 { again = 0.12 }
      }
      mindSilence(going)
    } catch No.away where music.shut {
      plays = false
      line.say(words(Seen()).merging(["ev": "seen", "shut": true]) { a, _ in a })
    } catch {}
    work.lookAgain(in: again)
  }
  /// Music says that it plays, and nothing comes: that is how macOS says no to this program.
  private func mindSilence(_ going: Bool) {
    let last = packing.sync { lastSound }
    if let told = toldOfSilence {
      if last <= told { return }
      toldOfSilence = nil
      line.say(["ev": "sound"])
    }
    if !going { return playingSince = nil }
    let now = Clock.ms
    let since = playingSince ?? now
    playingSince = since
    // (when it has been heard before, this may as well be a long pause in the piece itself)
    if now - max(since, last) < (last > 0 ? 20_000 : 8000) { return }
    toldOfSilence = now
    line.say(["ev": "silence", "down": music.turnedDown()])
  }

  /// The room has hung up. What it put on stops, and only then may Music be heard on this Mac again.
  func leave() {
    far.drop(.max)
    // Music may be waiting for a song to come over the internet, and then it answers nobody for a while. It is told all
    // the same, and stays silent on this Mac until it has understood.
    DispatchQueue.global().asyncAfter(deadline: .now() + 1) { [self] in if listening { music.hush() } else { exit(0) } }
    DispatchQueue.global().asyncAfter(deadline: .now() + 16) { exit(0) }
    work.at(.now) { [self] in
      if listening {
        try? music.pause()
        quiet()
        ear.stop()
      }
      exit(0)
    }
  }
}
