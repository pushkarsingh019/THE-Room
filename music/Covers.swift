// Covers come out of Music as large as they went in. The room is sent a small one.
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// As a square JPEG this many dots across.
func sleeve(_ picture: Data, _ size: Int) -> Data? {
  guard let src = CGImageSourceCreateWithData(picture as CFData, nil),
    let img = CGImageSourceCreateThumbnailAtIndex(src, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: size * 2,
    ] as CFDictionary),
    let to = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
  else { return nil }
  to.interpolationQuality = .high
  to.setFillColor(CGColor(gray: 1, alpha: 1))
  to.fill(CGRect(x: 0, y: 0, width: size, height: size))
  // (one that is not square loses its edges, as it would in a sleeve)
  let k = Double(size) / Double(min(img.width, img.height))
  let (w, h) = (Double(img.width) * k, Double(img.height) * k)
  to.draw(img, in: CGRect(x: (Double(size) - w) / 2, y: (Double(size) - h) / 2, width: w, height: h))
  return to.makeImage().flatMap { jpeg($0, 0.82) }
}

func jpeg(_ img: CGImage, _ quality: Double) -> Data? {
  let out = NSMutableData()
  guard let to = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
  CGImageDestinationAddImage(to, img, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
  return CGImageDestinationFinalize(to) ? out as Data : nil
}
