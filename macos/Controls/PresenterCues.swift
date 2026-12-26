import Foundation

struct PresenterCue: Codable, Identifiable, Equatable {
  enum Trigger: String, Codable, CaseIterable {
    case start, remaining, overtime, hold, release
    var title: String {
      switch self {
      case .start: "Item starts"
      case .remaining: "Time remaining"
      case .overtime: "Overtime"
      case .hold: "Hold starts"
      case .release: "Hold ends"
      }
    }
  }
  enum Action: String, Codable, CaseIterable {
    case macro, stage, clear, timerStart, timerStop
    var usesTimerID: Bool { self == .timerStart || self == .timerStop }
    var title: String {
      switch self {
      case .macro: "Run macro"
      case .timerStart: "Start timer"
      case .timerStop: "Stop timer"
      case .stage: "Show stage message"
      case .clear: "Clear stage message"
      }
    }
  }
  var id: String?
  var itemId: String
  var when: Trigger = .start
  var seconds: Int?
  var action: Action = .macro
  var value: String?

  var summary: String {
    let trigger = when == .remaining ? "\(seconds ?? 0)s left" : when.title
    return [trigger, action.title, action == .clear ? nil : value].compactMap { $0 }.joined(separator: " · ")
  }
  var valid: Bool {
    guard !itemId.isEmpty, when != .remaining || (1...86400).contains(seconds ?? 0) else { return false }
    let text = value ?? ""
    switch action {
    case .macro, .timerStart, .timerStop:
      return (1...80).contains(text.utf8.count) && text.utf8.allSatisfy {
        (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95
      }
    case .stage:
      return !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && text.unicodeScalars.count <= 180
    case .clear: return true
    }
  }
  var json: JSON {
    var body: JSON = ["itemId": itemId, "when": when.rawValue, "action": action.rawValue]
    body["id"] = id
    if when == .remaining { body["seconds"] = seconds }
    if action != .clear { body["value"] = value }
    return body
  }
}

private struct CueEvent: Decodable {
  let cue: PresenterCue
  let at: Double
  let status: String?
  var label: String {
    let time = Date(timeIntervalSince1970: at / 1000).formatted(date: .omitted, time: .standard)
    return [status?.capitalized, time, cue.summary].compactMap { $0 }.joined(separator: " · ")
  }
}

struct CueStatus {
  let enabled, configured: Bool
  let revision: String
  let next, issue: String?
  let recent: [String]

  init?(timer: JSON) {
    guard (timer["capabilities"] as? JSON)?["cues"] as? Int == 1,
      let data = timer["automation"] as? JSON,
      let revision = data["revision"] as? String else { return nil }
    self.revision = revision
    enabled = data["enabled"] as? Bool == true
    configured = data["configured"] as? Bool == true
    func event(_ value: JSON) -> CueEvent? {
      guard let bytes = try? JSONSerialization.data(withJSONObject: value) else { return nil }
      return try? JSONDecoder().decode(CueEvent.self, from: bytes)
    }
    next = (data["next"] as? JSON).flatMap(event)?.label
    let history = (data["recent"] as? [JSON] ?? []).compactMap(event)
    recent = history.map(\.label)
    issue = history.first { $0.status == "failed" || $0.status == "missed" }?.label
  }
}

struct CueSettings: Decodable {
  struct Item: Decodable, Identifiable {
    let id, title: String
  }
  struct Connection: Decodable {
    let address: String
    let port: Int
  }
  let revision: String
  let serviceId: String?
  let items: [Item]
  let cues: [PresenterCue]
  let connection: Connection?

  static func read(_ json: JSON) throws -> Self {
    try JSONDecoder().decode(Self.self, from: JSONSerialization.data(withJSONObject: json))
  }

  func updated(_ cue: PresenterCue, remove: Bool = false) -> JSON {
    var list = cues
    if let i = list.firstIndex(where: { $0.id == cue.id }) {
      if remove { list.remove(at: i) } else { list[i] = cue }
    } else if !remove { list.append(cue) }
    return ["revision": revision, "serviceId": serviceId ?? "", "cues": list.map(\.json)]
  }
}
