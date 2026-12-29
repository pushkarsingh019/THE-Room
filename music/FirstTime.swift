// The one time that whoever owns this Mac is asked: may this program ask Music for things, and may it hear what Music
// plays? scripts/records.sh opens it this way. Every other time it asks nobody anything.
import AppKit
import Carbon
import Foundation

final class FirstTime {
  static let heard = "sound has come through"
  private let music: Music
  private let app = TheRealApp()
  private let ear = Tap()
  private let paper: FileHandle
  private let path: String

  init?(_ path: String) {
    guard let f = FileHandle(forWritingAtPath: path) else { return nil }
    paper = f
    self.path = path
    f.seekToEndOfFile()
    music = Music(app)
  }
  private func say(_ s: String = "") { paper.write(Data((s + "\n").utf8)) }
  private func done(_ ok: Bool) -> Never {
    ear.stop()
    say(ok ? "ok." : "not yet.")
    exit(ok ? 0 : 1)
  }

  /// a song is on because of this program; and nothing is to be put on any more
  private var playing = false
  private var stopping = false
  private let one = NSLock()
  private func put(_ song: String) throws {
    // (finding it takes a moment: whether it is still wanted is asked right before it begins)
    try music.play(song, at: 0) { [self] in
      one.lock()
      if stopping {
        one.unlock()
        while true { sleep(60) } // (the other thread is about to leave)
      }
      playing = true
      one.unlock()
    }
  }
  /// Whoever ran the script has stopped it: then so does this, whatever it is waiting for, and the song too.
  private func watch() {
    Thread.detachNewThread { [self] in
      while FileManager.default.fileExists(atPath: path) { Thread.sleep(forTimeInterval: 0.4) }
      one.lock()
      stopping = true
      let ours = playing
      one.unlock()
      // (twice: Music may have been told to play in that very moment)
      if ours {
        music.hush()
        Thread.sleep(forTimeInterval: 0.6)
        music.hush()
        Thread.sleep(forTimeInterval: 0.2)
      }
      exit(1)
    }
  }

  func go() {
    watch()
    say("1. Leave to ask Music for things.")
    say("   macOS asks whether \"Room Records\" may control \"Music\". Choose Allow.")
    do { try app.open() } catch No.ask, No.refused {} catch {
      say("   The Music app could not be opened. Open it yourself, and run this again.")
      done(false)
    }
    guard allowed() else {
      say("   It was not allowed. You can change that in System Settings > Privacy & Security > Automation >")
      say("   Room Records: switch on Music, and run this again.")
      done(false)
    }
    do {
      let n = try music.count()
      say("   Good: Music answers. There are \(n) songs in your library.")
      say()
      if n == 0 {
        say("   With nothing in it there is nothing to put on. Add something in Music, and run this again.")
        done(false)
      }
      try listen()
    } catch {
      say("   Music did not answer as it should (\(error)). Open it, and run this again.")
      done(false)
    }
  }

  /// Asks, and waits for as long as the question is on the screen. (macOS has been seen never to come back from this, so
  /// Music itself is asked now and then whether it answers.)
  private func allowed() -> Bool {
    guard let to = try? app.address(), let desc = to.aeDesc else { return false }
    let lock = NSLock()
    var said: OSStatus?
    Thread.detachNewThread {
      let e = AEDeterminePermissionToAutomateTarget(desc, AEEventClass(typeWildCard), AEEventID(typeWildCard), true)
      lock.lock()
      said = e
      lock.unlock()
    }
    for i in 1...1200 {
      Thread.sleep(forTimeInterval: 0.25)
      lock.lock()
      let e = said
      lock.unlock()
      if let e { return e == noErr }
      if i % 12 == 0, (try? music.seen()) != nil { return true }
    }
    return false
  }

  private func listen() throws {
    say("2. Leave to hear what Music plays (Music only, no other app and no microphone).")
    say("   A song begins now, out of this Mac's own speakers. macOS asks whether \"Room Records\" may record")
    say("   system audio. Choose Allow. Nothing is recorded: the sound is only passed on to the room.")
    let before = try music.seen()
    let theirs = before.state == "playing"
    if !theirs {
      say("   (Looking for the song that you added last. In a large library that takes up to a minute.)")
      guard let song = try newest() else {
        say("   No song could be found that can be played.")
        done(false)
      }
      try put(song)
    }
    if music.turnedDown() { say("   (Music itself is turned down to nothing. Turn it up a little, in Music.)") }
    defer { if !theirs { try? music.pause() } }

    // Without leave macOS lets silence through, and says nothing. So: does anything come?
    var loud = 0
    let lock = NSLock()
    let until = Date().addingTimeInterval(150)
    while Date() < until {
      // (heard here as well, on purpose: this must never leave a Mac that plays and cannot be heard)
      try ear.listen(quietHere: false) { sound, _, _, _ in
        if sound.contains(where: { abs($0) > 1e-4 }) {
          lock.lock()
          loud += 1
          lock.unlock()
        }
      }
      for _ in 0..<12 {
        Thread.sleep(forTimeInterval: 0.5)
        lock.lock()
        let enough = loud > 150
        lock.unlock()
        if enough {
          Thread.sleep(forTimeInterval: 4) // a little of the song
          UserDefaults.standard.set(true, forKey: Self.heard)
          UserDefaults.standard.synchronize()
          say("   Good: its sound comes through.")
          say()
          say("That was all. The record player in the room can play your library now, and macOS will not ask again.")
          say("While the room plays a record, it is not heard from this Mac's own speakers, only in the room.")
          if !theirs { try? music.pause() }
          done(true)
        }
      }
      if (try? music.seen())?.state != "playing", !theirs, let song = try newest() { try put(song) }
    }
    // (only now, and not when this begins: whoever breaks it off must not lose a record player that works)
    UserDefaults.standard.removeObject(forKey: Self.heard)
    UserDefaults.standard.synchronize()
    say("   Music plays, but only silence comes through, so it has not been allowed yet. You can change that in")
    say("   System Settings > Privacy & Security > Screen & System Audio Recording, at the bottom, under")
    say("   System Audio Recording Only: switch on Room Records, and run this again.")
    if !theirs { try? music.pause() }
    done(false)
  }

  private var found: String?
  /// The song that came into the library last.
  private func newest() throws -> String? {
    if let found { return found }
    let all = try music.everything {}
    guard let ids = all["id"] as? [String], let added = all["added"] as? [Double] else { return nil }
    found = zip(ids, added).max { $0.1 < $1.1 }?.0
    return found
  }
}
