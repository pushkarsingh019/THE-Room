// Listening to the Music app, and to nothing else on this Mac. From the moment that this is set up, macOS keeps Music from
// the Mac's own speakers; when the listening stops, or this program does, Music can be heard there again.
import CoreAudio
import Foundation

/// Sound as it comes in: left and right by turns, so many of each, the moment the first was played, and how many a second.
typealias Heard = (_ sound: [Float], _ frames: Int, _ host: Double, _ rate: Double) -> Void

protocol Ear: AnyObject {
  func listen(quietHere: Bool, _ heard: @escaping Heard) throws
  func stop()
}

struct Trouble: Error, CustomStringConvertible {
  let description: String
  init(_ s: String) { description = s }
}

final class Tap: Ear {
  private var tap = AudioObjectID(kAudioObjectUnknown)
  private var device = AudioObjectID(kAudioObjectUnknown)
  private var call: AudioDeviceIOProcID?
  private let queue = DispatchQueue(label: "listening", qos: .userInteractive)

  private func must(_ what: String, _ err: OSStatus) throws {
    if err != noErr {
      stop()
      throw Trouble("\(what): \(err)")
    }
  }
  private func read<T>(_ id: AudioObjectID, _ what: AudioObjectPropertySelector, _ v: inout T) -> OSStatus {
    var a = AudioObjectPropertyAddress(mSelector: what, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(MemoryLayout<T>.size)
    return withUnsafeMutablePointer(to: &v) { AudioObjectGetPropertyData(id, &a, 0, nil, &size, $0) }
  }

  /// `quietHere`: Music is not to be heard on this Mac meanwhile. That happens even when macOS does not let the sound
  /// through, so it is only asked for once it is known that it does.
  func listen(quietHere: Bool, _ heard: @escaping Heard) throws {
    stop()
    // by its name and not by its number: so it is found again when Music is shut and opened
    let who = CATapDescription(stereoMixdownOfProcesses: [])
    who.uuid = UUID()
    who.name = "the room's record player"
    who.isPrivate = true
    // (not "muted when tapped": that begins only with the first piece of sound that is taken, and stops whenever none is)
    who.muteBehavior = quietHere ? .muted : .unmuted
    who.bundleIDs = [TheRealApp.name]
    who.isProcessRestoreEnabled = true
    try must("tap", AudioHardwareCreateProcessTap(who, &tap))

    // a device that exists for this program only, with nothing in it but the tap
    let made: [String: Any] = [
      kAudioAggregateDeviceNameKey: "the room's record player",
      kAudioAggregateDeviceUIDKey: UUID().uuidString,
      kAudioAggregateDeviceIsPrivateKey: true,
      kAudioAggregateDeviceTapAutoStartKey: false,
      kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: who.uuid.uuidString, kAudioSubTapDriftCompensationKey: false]],
    ]
    try must("device", AudioHardwareCreateAggregateDevice(made as CFDictionary, &device))
    try must("call", AudioDeviceCreateIOProcIDWithBlock(&call, device, queue) { [weak self] _, sound, when, _, _ in
      guard let self, when.pointee.mFlags.contains(.hostTimeValid) else { return }
      let all = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: sound))
      guard let one = all.first, let p = one.mData?.assumingMemoryBound(to: Float.self) else { return }
      let wide = Int(one.mNumberChannels)
      let frames = Int(one.mDataByteSize) / 4 / max(1, wide)
      var both = [Float](repeating: 0, count: frames * 2)
      let right = all.count > 1 ? all[1].mData?.assumingMemoryBound(to: Float.self) : nil
      for i in 0..<frames {
        both[i * 2] = p[i * wide]
        both[i * 2 + 1] = right?[i] ?? p[i * wide + (wide > 1 ? 1 : 0)]
      }
      let host = Clock.ms(of: when.pointee.mHostTime)
      heard(both, frames, host, self.rate(host, frames))
    })
    try must("start", AudioDeviceStart(device, call))
  }

  /// It changes with the speakers that are chosen on the Mac. So it is looked up now and then, and at once when a piece
  /// does not come when the last one said it would.
  private func rate(_ host: Double, _ frames: Int) -> Double {
    asked += 1
    if asked % 50 == 1 || abs(host - due) > 0.3 { _ = read(device, kAudioDevicePropertyNominalSampleRate, &known) }
    due = host + Double(frames) * 1000 / known
    return known
  }
  private var known = 48_000.0
  private var asked = 0
  private var due = 0.0

  func stop() {
    if let call {
      AudioDeviceStop(device, call)
      AudioDeviceDestroyIOProcID(device, call)
    }
    call = nil
    if device != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(device) }
    if tap != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tap) }
    device = AudioObjectID(kAudioObjectUnknown)
    tap = AudioObjectID(kAudioObjectUnknown)
    asked = 0
  }
}
