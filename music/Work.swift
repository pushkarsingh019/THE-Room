// Everything that is asked of Music is asked from here, one thing at a time: what will not wait goes first, then a look
// at what Music is doing if it is time for one, then the short jobs (a cover, a playlist), and then the long ones (reading
// the library), which let all the others in between.
import Foundation

final class Work {
  private let bell = NSCondition()
  enum When { case now, soon, later }
  private var now: [() -> Void] = []
  private var soon: [() -> Void] = []
  private var later: [() -> Void] = []
  private var lookAt = Date.distantFuture
  private let look: () -> Void

  init(look: @escaping () -> Void) {
    self.look = look
    let t = Thread { [self] in while true { autoreleasepool { step() } } }
    t.name = "asking Music"
    t.stackSize = 4 << 20
    t.start()
  }

  func at(_ when: When, _ job: @escaping () -> Void) {
    bell.lock()
    switch when {
    case .now: now.append(job)
    case .soon: soon.append(job)
    case .later: later.append(job)
    }
    bell.signal()
    bell.unlock()
  }
  /// When to look at Music next: in so many seconds, or (nil) not at all.
  func lookAgain(in secs: Double?) {
    bell.lock()
    lookAt = secs.map { Date().addingTimeInterval($0) } ?? .distantFuture
    bell.signal()
    bell.unlock()
  }

  private func pressing() -> (() -> Void)? {
    if !now.isEmpty { return now.removeFirst() }
    if lookAt <= Date() {
      lookAt = .distantFuture
      return look
    }
    if !soon.isEmpty { return soon.removeFirst() }
    return nil
  }
  private func step() {
    bell.lock()
    var job = pressing()
    while job == nil {
      if !later.isEmpty { job = later.removeFirst() } else {
        bell.wait(until: min(lookAt, Date().addingTimeInterval(3600)))
        job = pressing()
      }
    }
    bell.unlock()
    job!()
  }
  /// In the middle of a long job: everything that is shorter.
  func breathe() {
    while true {
      bell.lock()
      let job = pressing()
      bell.unlock()
      guard let job else { return }
      job()
    }
  }
}
