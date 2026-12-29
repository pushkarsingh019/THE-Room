// Two people hear the same bar at the same moment only if everybody counts alike. A sound card counts its samples by a
// clock of its own, which is never quite right: here the sound is stretched by the few parts in a million that make it
// exactly 48 000 samples for every second of the Mac's clock. After this, counting samples is telling the time.
import Accelerate
import Foundation

final class Steady {
  static let rate = 48_000.0
  /// samples of the 48 000 a second, counted from when the Mac was started; a new `run` begins after every break
  private let out: (_ run: Int, _ first: Int, _ sound: [Float]) -> Void
  private(set) var run = 0

  private var rate = 0.0
  /// what has come in and may still be needed; `first` is the number of the oldest
  private var have: [Float] = []
  private var first = 0
  private var count = 0
  /// when sample number `count` was played, and how long one lasts, as far as it can be told by now
  private var when = 0.0
  private var each = 0.0
  /// the number of the next sample that goes out
  private var next = 0

  private var half = 16
  private var bank: [Float] = []
  private static let phases = 512
  /// A stamp may be this much late, in milliseconds, before it means that something is missing (no card hands over pieces
  /// as short as that); and when it is, the sound moves back by a tenth of it, so a little more is kept than is needed.
  private static let gap = 2.0
  private static let spare = 64

  init(_ out: @escaping (_ run: Int, _ first: Int, _ sound: [Float]) -> Void) { self.out = out }

  func begin() { rate = 0 }

  func take(_ sound: [Float], _ frames: Int, _ host: Double, _ r: Double) {
    guard frames > 0, r >= 8000 else { return }
    var off = host - when
    if r != rate || off < -30 || off > 200 {
      start(host, r)
      off = 0
    }
    // The Mac was too busy to hand over a piece. Silence goes where it was missed: then everything after it is still in
    // its place, and nobody has to begin anew.
    if off > Steady.gap {
      let lost = Int((off / each).rounded())
      have.append(contentsOf: [Float](repeating: 0, count: lost * 2))
      count += lost
      when += Double(lost) * each
      off = host - when
    }
    // a slow loop: it follows the card's clock, and not the hair's breadth by which each stamp is off
    when += off * 0.1
    each += off * 0.005 / Double(frames)
    let nominal = 1000 / r
    each = min(max(each, nominal * 0.999), nominal * 1.001)
    let (from, at, step) = (count, when, each)
    have.append(contentsOf: sound)
    count += frames
    when += Double(frames) * each

    // everything that has enough sound on either side of it by now
    let stride = 1000 / Steady.rate / step
    // (whatever the stamps say, never from before the oldest sample there is)
    var p = max(Double(first + half - 1), Double(from) + (Double(next) * 1000 / Steady.rate - at) / step)
    let last = Double(count - half - 1)
    let n = max(0, Int((last - p) / stride) + (p <= last ? 1 : 0))
    guard n > 0 else { return }
    var made = [Float](repeating: 0, count: n * 2)
    let wide = half * 2
    have.withUnsafeBufferPointer { h in
      bank.withUnsafeBufferPointer { b in
        for i in 0..<n {
          let whole = Int(p.rounded(.down))
          let f = (p - Double(whole)) * Double(Steady.phases)
          let k = Int(f)
          let part = Float(f - Double(k))
          let s = h.baseAddress! + (whole - half + 1 - first) * 2
          for c in 0..<2 {
            var (x, y): (Float, Float) = (0, 0)
            vDSP_dotpr(s + c, 2, b.baseAddress! + k * wide, 1, &x, vDSP_Length(wide))
            vDSP_dotpr(s + c, 2, b.baseAddress! + (k + 1) * wide, 1, &y, vDSP_Length(wide))
            made[i * 2 + c] = x + (y - x) * part
          }
          p += stride
        }
      }
    }
    out(run, next, made)
    next += n
    // (the next one still needs a little of what has been)
    let keep = max(first, min(count, Int(p.rounded(.down)) - half - Steady.spare))
    have.removeFirst((keep - first) * 2)
    first = keep
  }

  private func start(_ host: Double, _ r: Double) {
    run += 1
    if r != rate { tune(r) }
    rate = r
    each = 1000 / r
    when = host
    (first, count) = (0, 0)
    // silence before the first sample, so that there is something on that side of it too
    have = [Float](repeating: 0, count: (half + Steady.spare) * 2)
    first = -(half + Steady.spare)
    next = Int((host * Steady.rate / 1000).rounded(.up))
  }

  /// For every place between two samples, how much of each neighbour is in it (a windowed sinc).
  private func tune(_ r: Double) {
    let cut = min(1, Steady.rate / r) * (r > Steady.rate ? 0.95 : 1)
    half = 16 * Int((1 / cut).rounded(.up))
    let wide = half * 2
    bank = [Float](repeating: 0, count: (Steady.phases + 1) * wide)
    for k in 0...Steady.phases {
      let f = Double(k) / Double(Steady.phases)
      var row = [Double](repeating: 0, count: wide)
      for i in 0..<wide {
        let x = Double(i - half + 1) - f
        let t = x / Double(half)
        // (Kaiser's window would be a little better; Blackman's needs no Bessel functions)
        let w = abs(t) >= 1 ? 0 : 0.42 + 0.5 * cos(.pi * t) + 0.08 * cos(2 * .pi * t)
        row[i] = (x == 0 ? cut : sin(.pi * x * cut) / (.pi * x)) * w
      }
      let sum = row.reduce(0, +)
      for i in 0..<wide { bank[k * wide + i] = Float(row[i] / sum) }
    }
  }
}
