// The line to the room. The room asks in lines of words; this program answers in packages: how long, what kind, and
// then what it is. (The other end of it is src/server/music-helper.ts.)
import Foundation

final class Line {
  private let fd: Int32
  private let one = NSLock()

  /// Call the room, which is waiting behind this door.
  init?(_ path: String) {
    fd = socket(AF_UNIX, SOCK_STREAM, 0)
    var a = sockaddr_un()
    a.sun_family = sa_family_t(AF_UNIX)
    let room = MemoryLayout.size(ofValue: a.sun_path)
    guard fd >= 0, path.utf8.count < room else { return nil }
    withUnsafeMutablePointer(to: &a.sun_path) { $0.withMemoryRebound(to: CChar.self, capacity: room) { _ = strlcpy($0, path, room) } }
    let ok = withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
    guard ok == 0 else { return nil }
    var on: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    // (a room that takes nothing for this long has gone wrong, and the music must not hang with it)
    var wait = timeval(tv_sec: 5, tv_usec: 0)
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &wait, socklen_t(MemoryLayout<timeval>.size))
  }

  private func send(_ kind: UInt8, _ body: Data) {
    var all = Data(capacity: 5 + body.count)
    all.add(UInt32(body.count))
    all.append(kind)
    all.append(body)
    one.lock()
    defer { one.unlock() }
    all.withUnsafeBytes { p in
      var o = 0
      while o < p.count {
        let n = write(fd, p.baseAddress! + o, p.count - o)
        if n < 0 && errno == EINTR { continue }
        if n <= 0 { shutdown(fd, SHUT_RDWR); return }
        o += n
      }
    }
  }
  func say(_ words: [String: Any]) {
    if let d = try? JSONSerialization.data(withJSONObject: words) { send(0, d) }
  }
  func log(_ text: String) { say(["ev": "log", "text": text]) }
  func sound(_ d: Data) { send(1, d) }
  func picture(_ re: Int, _ d: Data) {
    var body = Data(capacity: 4 + d.count)
    body.add(UInt32(re))
    body.append(d)
    send(2, body)
  }

  /// Everything the room asks, one after the other, until it hangs up.
  func listen(_ each: ([String: Any]) -> Void) {
    var have = Data()
    var piece = [UInt8](repeating: 0, count: 65536)
    while true {
      let n = read(fd, &piece, piece.count)
      if n < 0 && errno == EINTR { continue }
      if n <= 0 { return }
      have.append(contentsOf: piece[0..<n])
      while let end = have.firstIndex(of: 10) {
        if let m = try? JSONSerialization.jsonObject(with: have[have.startIndex..<end]) as? [String: Any] { each(m) }
        have.removeSubrange(have.startIndex...end)
      }
    }
  }
}

extension Data {
  /// numbers go out with the small end first
  mutating func add<T: FixedWidthInteger>(_ v: T) { Swift.withUnsafeBytes(of: v.littleEndian) { append(contentsOf: $0) } }
  mutating func add(_ v: Double) { add(v.bitPattern) }
}
