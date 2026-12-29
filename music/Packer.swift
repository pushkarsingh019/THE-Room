// Packing the sound as Opus, which every browser can unpack: once well, and once small, for a line that cannot take more.
import AudioToolbox
import Foundation

final class Opus {
  static let frames = 960
  /// this many samples of silence come out first when it is unpacked again
  static let before = 312

  private var to: AudioConverterRef!
  private var pending: [Float] = []
  private var packet = [UInt8](repeating: 0, count: 4096)

  init(_ bits: UInt32) throws {
    var pcm = AudioStreamBasicDescription(
      mSampleRate: 48000, mFormatID: kAudioFormatLinearPCM, mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked, mBytesPerPacket: 8,
      mFramesPerPacket: 1, mBytesPerFrame: 8, mChannelsPerFrame: 2, mBitsPerChannel: 32, mReserved: 0)
    var opus = AudioStreamBasicDescription(
      mSampleRate: 48000, mFormatID: kAudioFormatOpus, mFormatFlags: 0, mBytesPerPacket: 0, mFramesPerPacket: UInt32(Opus.frames), mBytesPerFrame: 0,
      mChannelsPerFrame: 2, mBitsPerChannel: 0, mReserved: 0)
    let made = AudioConverterNew(&pcm, &opus, &to)
    guard made == noErr else { throw Trouble("opus: \(made)") }
    var b = bits
    AudioConverterSetProperty(to, kAudioConverterEncodeBitRate, 4, &b)
  }
  deinit { if to != nil { AudioConverterDispose(to) } }

  func begin() { AudioConverterReset(to) }

  /// 20 ms in, one packet out.
  func pack(_ sound: [Float]) throws -> Data {
    pending = sound
    var n: UInt32 = 1
    var about = AudioStreamPacketDescription()
    let me = Unmanaged.passUnretained(self).toOpaque()
    var size = 0
    let err = packet.withUnsafeMutableBytes { p in
      var list = AudioBufferList(mNumberBuffers: 1, mBuffers: AudioBuffer(mNumberChannels: 2, mDataByteSize: UInt32(p.count), mData: p.baseAddress))
      let e = AudioConverterFillComplexBuffer(to, Opus.feed, me, &n, &list, &about)
      size = Int(list.mBuffers.mDataByteSize)
      return e
    }
    guard err == noErr || err == Opus.dry, n == 1 else { throw Trouble("opus: \(err)") }
    return Data(packet[0..<size])
  }
  /// "there is no more just now", as opposed to "that was all"
  private static let dry: OSStatus = 1
  private static let feed: AudioConverterComplexInputDataProc = { _, n, list, _, me in
    let o = Unmanaged<Opus>.fromOpaque(me!).takeUnretainedValue()
    if o.pending.isEmpty {
      n.pointee = 0
      return dry
    }
    o.giving = o.pending
    o.pending = []
    n.pointee = UInt32(o.giving.count / 2)
    o.giving.withUnsafeMutableBytes {
      list.pointee.mBuffers = AudioBuffer(mNumberChannels: 2, mDataByteSize: UInt32($0.count), mData: $0.baseAddress)
    }
    return noErr
  }
  private var giving: [Float] = []
}

/// Sound in, parcels of a tenth of a second out, in the shape the room expects them.
final class Packer {
  private let good: Opus, thin: Opus
  private let out: (Data) -> Void
  private static let some = 5
  /// Music at its loudest is a little louder than a file can hold: taken down by one decibel it fits
  private static let level: Float = 0.89

  private var run = -1
  private var seq = 0
  private var begins = 0
  private var sound: [Float] = []
  private var packets: [(Data, Data)] = []

  init(_ out: @escaping (Data) -> Void) throws {
    good = try Opus(160_000)
    thin = try Opus(48_000)
    self.out = out
  }

  func take(_ r: Int, _ first: Int, _ s: [Float]) throws {
    if r != run {
      (run, seq, begins) = (r, 0, first)
      sound = []
      packets = []
      good.begin()
      thin.begin()
    }
    sound.append(contentsOf: s)
    let size = Opus.frames * 2
    var o = 0
    while sound.count - o >= size {
      let piece = sound[o..<o + size].map { min(1, max(-1, $0 * Packer.level)) }
      o += size
      packets.append((try good.pack(piece), try thin.pack(piece)))
      if packets.count == Packer.some { send() }
    }
    sound.removeFirst(o)
  }
  private func send() {
    var d = Data()
    d.add(UInt32(truncatingIfNeeded: run))
    d.add(UInt32(seq))
    d.add(Double(begins + seq * Opus.frames - Opus.before) / 48)
    d.append(UInt8(packets.count))
    for (g, t) in packets {
      d.add(UInt16(g.count))
      d.add(UInt16(t.count))
      d.append(g)
      d.append(t)
    }
    seq += packets.count
    packets = []
    out(d)
  }
}
