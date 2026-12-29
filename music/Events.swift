// Apple events, put together by hand: how one Mac program asks another for something. Asking this way and not with an
// AppleScript text means that nothing has to be compiled first, and that a long column of names comes back in one answer.
import Carbon
import Foundation

typealias Event = NSAppleEventDescriptor

func code(_ s: String) -> OSType {
  precondition(s.utf8.count == 4, "a code has four letters: \(s)")
  return s.utf8.reduce(0) { $0 << 8 | OSType($1) }
}
func letters(_ c: OSType) -> String {
  String(decoding: [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: c >> $0) }, as: UTF8.self)
}

/// "The <form> <thing> of <container>": how anything inside another program is pointed at.
private func thing(_ kind: String, _ form: Int, _ which: Event, of container: Event) -> Event {
  let r = Event.record()
  r.setDescriptor(Event(typeCode: code(kind)), forKeyword: AEKeyword(keyAEDesiredClass))
  r.setDescriptor(container, forKeyword: AEKeyword(keyAEContainer))
  r.setDescriptor(Event(enumCode: OSType(form)), forKeyword: AEKeyword(keyAEKeyForm))
  r.setDescriptor(which, forKeyword: AEKeyword(keyAEKeyData))
  return r.coerce(toDescriptorType: DescType(typeObjectSpecifier))!
}
private func bytes<T>(_ v: T) -> Data { withUnsafeBytes(of: v) { Data($0) } }

let theApp = Event.null()

func property(_ name: String, of container: Event) -> Event {
  thing("prop", formPropertyID, Event(typeCode: code(name)), of: container)
}
func every(_ kind: String, of container: Event) -> Event {
  thing(kind, formAbsolutePosition, Event(descriptorType: DescType(typeAbsoluteOrdinal), data: bytes(OSType(kAEAll)))!, of: container)
}
func number(_ n: Int, _ kind: String, of container: Event) -> Event {
  thing(kind, formAbsolutePosition, Event(int32: Int32(n)), of: container)
}
/// The ones whose property has this value.
func those(_ kind: String, where name: String, is value: String, of container: Event) -> Event {
  let test = Event.record()
  let examined = Event(descriptorType: DescType(typeObjectBeingExamined), data: Data())!
  test.setDescriptor(Event(enumCode: OSType(kAEEquals)), forKeyword: AEKeyword(keyAECompOperator))
  test.setDescriptor(property(name, of: examined), forKeyword: AEKeyword(keyAEObject1))
  test.setDescriptor(Event(string: value), forKeyword: AEKeyword(keyAEObject2))
  return thing(kind, formTest, test.coerce(toDescriptorType: DescType(typeCompDescriptor))!, of: container)
}

extension Event {
  /// The answers of a list, or the one answer there is.
  var items: [Event] {
    guard descriptorType == DescType(typeAEList) else { return [self] }
    return numberOfItems == 0 ? [] : (1...numberOfItems).compactMap { atIndex($0) }
  }
  /// "missing value" is an answer too.
  var missing: Bool { descriptorType == DescType(typeType) && typeCodeValue == OSType(cMissingValue) || descriptorType == DescType(typeNull) }
  var text: String { missing ? "" : stringValue ?? "" }
  var real: Double { missing ? 0 : doubleValue }
  /// a code by itself: an enumerator or a type
  var word: String { letters(enumCodeValue != 0 ? enumCodeValue : typeCodeValue) }
}

/// Why something could not be had. The names are the ones the room knows (see src/shared/music.ts), but for "slow".
enum No: String, Error {
  case ask, refused, away, wont
  /// it did not answer in time; Music does that while a song is on its way from the internet
  case slow
}

/// The other end: Music, or (when trying things out) this program's own made-up one.
struct Other {
  /// Where to find it. It is a program that is running, never a name: an event sent to a name opens the app.
  let address: () throws -> Event

  /// nil when there is no such thing.
  @discardableResult
  func send(_ suite: String, _ what: String, _ direct: Event? = nil, _ more: [String: Event] = [:], patience: TimeInterval = 10) throws -> Event? {
    let e = Event(eventClass: code(suite), eventID: code(what), targetDescriptor: try address(), returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
    if let direct { e.setParam(direct, forKeyword: AEKeyword(keyDirectObject)) }
    for (k, v) in more { e.setParam(v, forKeyword: code(k)) }
    // (without leave it is told so, and macOS does not put a question on the screen of whoever sits there)
    let quietly = Event.SendOptions(rawValue: UInt(kAEDoNotPromptForUserConsent))
    let reply: Event
    do {
      reply = try e.sendEvent(options: [.waitForReply, .neverInteract, .dontRecord, quietly], timeout: patience)
    } catch let err as NSError {
      throw no(err.code)
    }
    // what Music itself has to say about it comes in the answer
    if let err = reply.paramDescriptor(forKeyword: AEKeyword(keyErrorNumber))?.int32Value, err != 0 {
      if [errAENoSuchObject, errAEIllegalIndex].contains(Int(err)) { return nil }
      throw no(Int(err))
    }
    return reply.paramDescriptor(forKeyword: AEKeyword(keyDirectObject))
  }
  private func no(_ err: Int) -> No {
    switch err {
    case errAEEventNotPermitted: return .refused
    case errAEEventWouldRequireUserConsent: return .ask
    case errAETimeout: return .slow
    case Int(procNotFound), Int(connectionInvalid): return .away
    default: return .wont
    }
  }

  /// Said, and not waited for.
  func tell(_ suite: String, _ what: String) {
    guard let to = try? address() else { return }
    let e = Event(eventClass: code(suite), eventID: code(what), targetDescriptor: to, returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
    _ = try? e.sendEvent(options: [.noReply, .neverInteract, .dontRecord, Event.SendOptions(rawValue: UInt(kAEDoNotPromptForUserConsent))], timeout: 1)
  }

  func get(_ what: Event, patience: TimeInterval = 10) throws -> Event? { try send("core", "getd", what, patience: patience) }
  func set(_ what: Event, to value: Event) throws { try send("core", "setd", what, ["data": value]) }
  func count(_ kind: String, of container: Event) throws -> Int {
    Int(try send("core", "cnte", container, ["kocl": Event(typeCode: code(kind))])?.int32Value ?? 0)
  }
}
