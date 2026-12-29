// Covers for records that nobody has made.
import AppKit
import CoreGraphics

enum Drawn {
  /// five colours each: ground, two in the middle, one that stands out, and one for the lettering
  private static let colours: [[UInt32]] = [
    [0xF2C185, 0xE08E45, 0xB4532A, 0xFBE9C6, 0x4A2114], [0xE9E2D0, 0x9DB8B0, 0x3F6B6B, 0xD9643A, 0x22393B],
    [0x1F2433, 0x2F3850, 0x45506E, 0xF6C667, 0xF3EAD7], [0xDFE3D8, 0xA9B79A, 0x5E7457, 0xF4F1E6, 0x2B3828],
    [0x17233F, 0x27406B, 0x4C73A3, 0xF0D9A8, 0xF1ECDF], [0xC9D3D9, 0x8FA5B2, 0x55707F, 0xF3E7C9, 0x24343D],
    [0x3A1F2D, 0x6B2F3F, 0xB85042, 0xF7D9A3, 0xF9EBD8], [0xF4EBDD, 0xF08A5D, 0xB83B5E, 0x2C7A7B, 0x2B2130],
    [0xEFE6D2, 0x7A8F52, 0x43562F, 0xC4452F, 0x2F2A1C], [0xD7E7E6, 0x79B0B7, 0x2E7384, 0xF5C16C, 0x173B45],
    [0xE8DED2, 0xC98B6B, 0x7E5A4F, 0x3E5C76, 0x2D2523], [0xF7E3DA, 0xE7A6A1, 0x9A5B7A, 0x4B3B6B, 0x32254A],
  ]

  static func cover(_ look: (String, Int), title: String, by: String, seed: Int, size: Int = 600) -> Data? {
    guard let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    let s = CGFloat(size)
    let row = colours[look.1 % colours.count]
    func ink(_ i: Int, _ a: CGFloat = 1) -> CGColor {
      let v = row[i]
      return CGColor(srgbRed: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: a)
    }
    var state = UInt64(seed &* 7919 &+ 17)
    func chance() -> CGFloat {
      state = state &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
      return CGFloat(state >> 40) / CGFloat(1 << 24)
    }
    func disc(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat, _ k: CGColor) {
      c.setFillColor(k)
      c.fillEllipse(in: CGRect(x: (x - r) * s, y: (y - r) * s, width: 2 * r * s, height: 2 * r * s))
    }
    func rect(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ k: CGColor) {
      c.setFillColor(k)
      c.fill(CGRect(x: x * s, y: y * s, width: w * s, height: h * s))
    }
    func land(_ y: CGFloat, _ high: CGFloat, _ times: CGFloat, _ shift: CGFloat, _ k: CGColor) {
      c.beginPath()
      c.move(to: .zero)
      for i in 0...120 {
        let x = CGFloat(i) / 120
        c.addLine(to: CGPoint(x: x * s, y: (y + high * (sin(x * times + shift) + 0.4 * sin(x * times * 2.3 + shift * 2))) * s))
      }
      c.addLine(to: CGPoint(x: s, y: 0))
      c.closePath()
      c.setFillColor(k)
      c.fillPath()
    }
    rect(0, 0, 1, 1, ink(0))
    switch look.0 {
    case "sun":
      disc(0.5, 0.52, 0.27, ink(3))
      for i in 0..<9 { rect(0, 0.46 - CGFloat(i) * 0.055, 1, 0.012 + CGFloat(i) * 0.0045, ink(i < 4 ? 1 : 2)) }
    case "boats":
      for i in 0..<4 { land(0.42 - CGFloat(i) * 0.1, 0.012, 9 + CGFloat(i) * 2, CGFloat(i) * 1.7, ink(i % 2 == 0 ? 1 : 2, 0.85)) }
      for (x, y, k) in [(0.32, 0.45, 0.13), (0.66, 0.37, 0.09)] as [(CGFloat, CGFloat, CGFloat)] {
        c.beginPath()
        c.addLines(between: [CGPoint(x: (x - k) * s, y: y * s), CGPoint(x: (x + k) * s, y: y * s), CGPoint(x: (x + k * 0.6) * s, y: (y - k * 0.4) * s), CGPoint(x: (x - k * 0.6) * s, y: (y - k * 0.4) * s)])
        c.setFillColor(ink(3))
        c.fillPath()
        c.addLines(between: [CGPoint(x: (x - k * 0.45) * s, y: (y + 0.012) * s), CGPoint(x: x * s, y: (y + k) * s), CGPoint(x: (x + k * 0.45) * s, y: (y + 0.012) * s)])
        c.fillPath()
      }
    case "window":
      for i in 0..<5 { for j in 0..<5 { rect(0.12 + CGFloat(i) * 0.16, 0.2 + CGFloat(j) * 0.125, 0.11, 0.09, i == 3 && j == 2 || i == 1 && j == 3 ? ink(3) : ink(1)) } }
    case "hills":
      disc(0.7, 0.68, 0.09, ink(3))
      for i in 0..<4 { land(0.5 - CGFloat(i) * 0.12, 0.05, 4 + CGFloat(i) * 1.3, chance() * 6, ink(i % 2 == 0 ? 1 : 2, 0.55 + CGFloat(i) * 0.14)) }
    case "arcs":
      for (n, (x, y)) in [(0.0, 0.18), (1.0, 0.18), (0.5, 0.62)].enumerated() {
        for i in 0..<5 { disc(x, y, 0.36 - CGFloat(i) * 0.07, ink([1, 0, 2, 0, 3][(i + n) % 5])) }
      }
    case "rain":
      c.setLineCap(.round)
      c.setLineWidth(0.011 * s)
      for i in 0..<70 {
        let (x, y) = (chance() * 1.1, 0.16 + chance() * 0.84)
        c.setStrokeColor(ink(i % 7 == 0 ? 3 : i % 2 == 0 ? 1 : 2))
        c.strokeLineSegments(between: [CGPoint(x: x * s, y: y * s), CGPoint(x: (x - 0.03) * s, y: (y - 0.09) * s)])
      }
    case "moon":
      disc(0.5, 0.6, 0.24, ink(3))
      disc(0.59, 0.65, 0.21, ink(0))
      for i in 0..<5 { rect(0, 0.05 + CGFloat(i) * 0.045, 1, 0.015, ink(i % 2 + 1)) }
    case "dots":
      for i in 0..<7 { for j in 0..<6 { disc(0.14 + CGFloat(i) * 0.12, 0.27 + CGFloat(j) * 0.12, 0.016 + 0.036 * chance(), ink([1, 2, 3][Int(chance() * 3) % 3])) } }
    case "leaf":
      for i in 0..<7 {
        c.saveGState()
        c.translateBy(x: 0.5 * s, y: 0.16 * s)
        c.rotate(by: (CGFloat(i) - 3) * 0.36)
        c.beginPath()
        c.move(to: .zero)
        c.addQuadCurve(to: CGPoint(x: 0, y: 0.62 * s), control: CGPoint(x: 0.13 * s, y: 0.32 * s))
        c.addQuadCurve(to: .zero, control: CGPoint(x: -0.13 * s, y: 0.32 * s))
        c.setFillColor(ink(i == 4 ? 3 : i % 2 + 1, 0.92))
        c.fillPath()
        c.restoreGState()
      }
    case "waves":
      disc(0.27, 0.74, 0.1, ink(3))
      for i in 0..<7 { land(0.56 - CGFloat(i) * 0.075, 0.018, 12, CGFloat(i) * 2.2, ink(i % 2 + 1, 0.9)) }
    default:
      for (x, y, w, h, k) in [(0.0, 0.62, 0.38, 0.38, 1), (0.42, 0.78, 0.58, 0.22, 2), (0.42, 0.36, 0.26, 0.38, 3), (0.72, 0.36, 0.28, 0.38, 1), (0.0, 0.18, 0.38, 0.4, 2)] as [(CGFloat, CGFloat, CGFloat, CGFloat, Int)] { rect(x, y, w, h, ink(k)) }
    }
    // the lettering, along the bottom
    rect(0, 0, 1, 0.155, ink(0))
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
    let k = NSColor(cgColor: ink(4))!
    (title as NSString).draw(at: NSPoint(x: 0.05 * s, y: 0.075 * s), withAttributes: [.font: NSFont(name: "AvenirNext-DemiBold", size: s * 0.047) ?? .boldSystemFont(ofSize: s * 0.047), .foregroundColor: k])
    (by as NSString).draw(at: NSPoint(x: 0.05 * s, y: 0.028 * s), withAttributes: [.font: NSFont(name: "AvenirNext-Regular", size: s * 0.036) ?? .systemFont(ofSize: s * 0.036), .foregroundColor: k])
    NSGraphicsContext.restoreGraphicsState()
    return c.makeImage().flatMap { jpeg($0, 0.9) }
  }
}
