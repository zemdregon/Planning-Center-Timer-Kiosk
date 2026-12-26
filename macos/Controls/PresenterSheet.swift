import SwiftUI

struct PresenterSheet: View {
  let session: KioskSession
  @Environment(\.dismiss) private var dismiss
  @State private var settings: CueSettings?
  @State private var address = ""
  @State private var port = ""
  @State private var editing: PresenterCue?
  @State private var testing: PresenterCue?
  @State private var waiting = false
  @State private var message: String?
  @State private var error: String?

  var body: some View {
    VStack {
      HStack {
        Text("ProPresenter cues").font(.title2)
        Spacer()
        Button("Refresh") { request() }.disabled(waiting)
        Button("Done") { dismiss() }.keyboardShortcut(.cancelAction)
      }.padding([.top, .horizontal])
      if let message { Text(message).foregroundStyle(.secondary) }
      if let settings {
        let stale = session.timer?.automation?.revision != settings.revision
        if stale { Text("The service or cues changed. Refresh to edit.").foregroundStyle(.orange) }
        Form {
          if session.isAdmin { connection(settings).disabled(stale || waiting) }
          Section("Service items") {
            if settings.items.isEmpty { Text("Reload the service to get item IDs.") }
            if settings.cues.isEmpty { Text("No cues saved.") }
            ForEach(settings.cues) { cue in
              HStack {
                VStack(alignment: .leading) {
                  Text(settings.items.first { $0.id == cue.itemId }?.title ?? "Unmatched item \(cue.itemId)")
                  Text(cue.summary).foregroundStyle(.secondary)
                }
                Spacer()
                if session.isAdmin {
                  Button("Edit…") { editing = cue }
                  Button("Send now…") { testing = cue }
                    .disabled(!session.canControl || settings.connection == nil || session.timer?.held != false)
                }
              }
            }
            if session.isAdmin, let first = settings.items.first, settings.cues.count < 50 {
              Button("Add cue…") { editing = PresenterCue(itemId: first.id) }
            }
          }.disabled(stale || waiting)
          if let log = session.timer?.automation?.recent, !log.isEmpty {
            Section("Recent cues") {
              ForEach(log.indices, id: \.self) { index in Text(log[index]) }
            }
          }
        }
        .formStyle(.grouped)
        .sheet(item: $editing) { cue in
          CueEditor(cue: cue, items: settings.items) { updated, remove in
            request("cues", settings.updated(updated, remove: remove))
          }
        }
        .confirmationDialog("Send this cue to ProPresenter now?", isPresented: Binding(
          get: { testing != nil }, set: { if !$0 { testing = nil } }
        ), presenting: testing) { cue in
          Button("Send now") {
            request("cues/test", ["id": cue.id ?? "", "serviceId": settings.serviceId ?? "", "revision": settings.revision])
          }
        } message: { cue in Text(cue.summary) }
      } else if waiting { ProgressView() }
      Spacer(minLength: 0)
    }
    .frame(width: 560, height: 560)
    .errorAlert($error)
    .onAppear { request() }
  }

  private func connection(_ settings: CueSettings) -> some View {
    Section("Connection") {
      TextField("Private IPv4 address", text: $address)
      TextField("Port", text: $port)
      Text("Use a trusted network. Commands are unencrypted. Saving changes turns automatic cues off.")
        .foregroundStyle(.secondary)
      HStack {
        Button("Save connection") {
          guard let number = Int(port), (1...65535).contains(number) else {
            error = "Enter a port from 1 to 65535."
            return
          }
          let target: JSON = ["address": address.trimmingCharacters(in: .whitespaces), "port": number]
          request("cues/connections", ["revision": settings.revision, "connection": target])
        }
        if settings.connection != nil {
          Button("Disconnect", role: .destructive) {
            request("cues/connections", ["revision": settings.revision, "connection": NSNull()])
          }
        }
      }
    }
  }

  private func request(_ route: String = "cues", _ body: JSON? = nil) {
    guard !waiting else { return }
    waiting = true
    message = nil
    Task { @MainActor in
      defer { waiting = false }
      do {
        let result = try await session.connection.send(body == nil ? "GET" : "POST", route, body)
        let next = try CueSettings.read(result)
        settings = next
        address = next.connection?.address ?? ""
        port = next.connection?.port.description ?? ""
        if body != nil {
          message = route == "cues/test" ? "Cue sent." : "Saved. Automatic cues are off."
          await session.refresh()
        }
      } catch { self.error = error.localizedDescription }
    }
  }
}

private struct CueEditor: View {
  @State var cue: PresenterCue
  let items: [CueSettings.Item]
  let save: (PresenterCue, Bool) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var removing = false

  var body: some View {
    Form {
      Picker("Service item", selection: $cue.itemId) {
        if !items.contains(where: { $0.id == cue.itemId }) { Text("Unmatched item").tag(cue.itemId) }
        ForEach(items) { item in Text(item.title).tag(item.id) }
      }
      Picker("When", selection: $cue.when) {
        ForEach(PresenterCue.Trigger.allCases, id: \.self) { Text($0.title).tag($0) }
      }
      if cue.when == .remaining {
        TextField("Seconds left (1–86400)", text: Binding(get: { cue.seconds?.description ?? "" }, set: { cue.seconds = Int($0) }))
      }
      Picker("Action", selection: $cue.action) {
        ForEach(PresenterCue.Action.allCases, id: \.self) { Text($0.title).tag($0) }
      }.onChange(of: cue.action) { old, new in
        if !old.usesTimerID || !new.usesTimerID { cue.value = nil }
      }
      if cue.action != .clear {
        let label = cue.action == .stage ? "Stage message (180 characters)" : cue.action == .macro ? "Macro ID" : "Timer ID"
        TextField(label,
          text: Binding(get: { cue.value ?? "" }, set: { cue.value = $0 }))
      }
      HStack {
        if cue.id != nil {
          Button("Remove…", role: .destructive) { removing = true }
            .confirmationDialog("Remove this cue?", isPresented: $removing) {
              Button("Remove", role: .destructive) { save(cue, true); dismiss() }
            }
        }
        Spacer()
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Button("Save") { save(cue, false); dismiss() }.keyboardShortcut(.defaultAction)
          .disabled(!cue.valid || !items.contains(where: { $0.id == cue.itemId }))
      }
    }.padding(24).frame(width: 440)
  }
}
