// The room's record player, on the side of the Mac: a small program without a window that talks to the Music app.
//   --line <door>          the room opens it like this, and it leaves again when the room hangs up
//   --first-time <paper>   scripts/records.sh opens it like this, once; what it has to say goes on the paper
import AppKit

let words = CommandLine.arguments
func after(_ flag: String) -> String? { words.firstIndex(of: flag).flatMap { $0 + 1 < words.count ? words[$0 + 1] : nil } }

let me = NSApplication.shared
me.setActivationPolicy(.prohibited)
signal(SIGPIPE, SIG_IGN)

var player: Player?
var keep: [Any] = []

if let door = after("--line") {
  guard let line = Line(door) else { exit(2) }
  #if PRETEND
    let app = Pretend()
    let (ear, mayListen): (Ear, () -> Bool) = (app, { true })
    app.news = { player?.news() }
  #else
    let app = TheRealApp()
    let (ear, mayListen): (Ear, () -> Bool) = (Tap(), { UserDefaults.standard.bool(forKey: FirstTime.heard) })
    keep.append(DistributedNotificationCenter.default().addObserver(forName: .init("com.apple.Music.playerInfo"), object: nil, queue: .main) { _ in player?.news() })
  #endif
  guard let p = try? Player(line, Music(app), ear, mayListen: mayListen) else { exit(3) }
  player = p
  Thread.detachNewThread {
    line.listen(p.hear)
    p.leave()
  }
  for s in [SIGTERM, SIGINT, SIGHUP] {
    signal(s, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: s)
    source.setEventHandler { p.leave() }
    source.resume()
    keep.append(source)
  }
} else if let paper = after("--first-time") {
  #if PRETEND
    exit(4)
  #else
    me.setActivationPolicy(.accessory)
    guard let first = FirstTime(paper) else { exit(2) }
    Thread.detachNewThread { first.go() }
  #endif
} else {
  print("This is opened by the room. To give it leave, run: bash scripts/records.sh")
  exit(1)
}
me.run()
