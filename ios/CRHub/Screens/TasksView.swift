import SwiftUI

struct TasksView: View {
    private struct Group: Identifiable {
        let title: String
        let items: [TaskItem]
        var isLate = false
        var id: String { title }
    }

    private let app = AppModel.shared

    @State private var screen = Screen<TasksData>("zadaci")
    @State private var showsTeam = false
    @State private var showsDone = false
    @State private var editing: TaskItem?
    @State private var isAdding = false

    var body: some View {
        List {
            if app.isManager {
                PillRow {
                    FilterPill(title: "Moji", isOn: !showsTeam) { showsTeam = false }
                    FilterPill(title: "Ceo tim", isOn: showsTeam) { showsTeam = true }
                }
                .barRow()
            }
            if let data = screen.value {
                ForEach(groups(data)) { group in
                    Section {
                        ForEach(group.items) { row($0, data.today) }
                    } header: {
                        header(group.title, group.items.count, isLate: group.isLate)
                    }
                }
                if data.open.isEmpty {
                    EmptyNote(
                        title: "Nema otvorenih zadataka",
                        symbol: "checkmark.circle",
                        text: showsTeam ? "Tim nema otvorenih zadataka na ovom projektu." : "Dodaj ga ovde ili iz kontakta."
                    )
                    .barRow()
                }
                if !data.done.isEmpty {
                    Section {
                        Button {
                            withAnimation(.snappy) { showsDone.toggle() }
                        } label: {
                            HStack {
                                header("Završeno", data.done.count)
                                Spacer()
                                Image(systemName: "chevron.down")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(Color.mutedText)
                                    .rotationEffect(.degrees(showsDone ? 180 : 0))
                            }
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .plainRow()
                        if showsDone { ForEach(data.done) { row($0, data.today) } }
                    }
                }
                Section {
                    Toggle(isOn: digest(data)) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Jutarnji pregled na mejl")
                            Text("Zadaci i follow up za taj dan, na \(app.me?.email ?? "tvoj mejl").")
                                .font(.footnote).foregroundStyle(Color.mutedText)
                        }
                    }
                    .plainRow()
                    .listRowSeparator(.hidden)
                    .padding(.top, 12)
                }
            }
        }
        .pageList()
        .overlay {
            if screen.value == nil { LoadState(error: screen.error) { await screen.load() } }
        }
        .navigationTitle("Zadaci")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Novi zadatak", systemImage: "plus") { isAdding = true }
            }
        }
        .live(screen)
        .onChange(of: showsTeam) { Task { await screen.show(["ko": showsTeam ? "tim" : nil]) } }
        .sheet(item: $editing) { TaskForm(task: $0) }
        .sheet(isPresented: $isAdding) { TaskForm(task: nil) }
    }

    private func header(_ title: String, _ count: Int, isLate: Bool = false) -> some View {
        HStack(spacing: 6) {
            Text(title).fontWeight(.semibold).foregroundStyle(isLate ? Color.danger : .primary)
            Text("\(count)").monospacedDigit().foregroundStyle(Color.mutedText)
        }
        .font(.subheadline)
        .textCase(nil)
    }

    private func row(_ task: TaskItem, _ today: String) -> some View {
        TaskRow(task: task, today: today, showsContact: true, showsPerson: showsTeam) { editing = task }
            .plainRow()
            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                let isDone = task.doneAt != nil
                Button(isDone ? "Otvori" : "Završi", systemImage: isDone ? "arrow.uturn.backward" : "checkmark") {
                    Task { await app.run("setTaskDone", task.id, !isDone) }
                }
                .tint(isDone ? .gray : .green)
            }
            .swipeActions(edge: .trailing) {
                Button("Obriši", systemImage: "trash", role: .destructive) {
                    Task { await app.run("deleteTask", task.id) }
                }
                if task.doneAt == nil {
                    Button("Izmeni", systemImage: "pencil") { editing = task }.tint(.accentColor)
                }
            }
    }

    private func groups(_ data: TasksData) -> [Group] {
        let today = data.today
        let week = Format.day(today).map { Format.isoDay($0.addingTimeInterval(7 * 86_400)) } ?? today
        return [
            Group(title: "Kasni", items: data.open.filter { $0.dueDate < today }, isLate: true),
            Group(title: "Danas", items: data.open.filter { $0.dueDate == today }),
            Group(title: "Narednih 7 dana", items: data.open.filter { $0.dueDate > today && $0.dueDate <= week }),
            Group(title: "Kasnije", items: data.open.filter { $0.dueDate > week }),
        ]
        .filter { !$0.items.isEmpty }
    }

    private func digest(_ data: TasksData) -> Binding<Bool> {
        Binding { data.digest } set: { isOn in
            screen.value?.digest = isOn
            Task { if await !app.run("setDailyDigest", isOn) { screen.value?.digest = !isOn } }
        }
    }
}

struct TaskRow: View {
    let task: TaskItem
    let today: String
    let showsContact: Bool
    let showsPerson: Bool
    let edit: () -> Void

    private let app = AppModel.shared

    /// Kvačica se vidi čim se dodirne; server je potvrdi kad stigne
    @State private var pending: Bool?

    var body: some View {
        let isDone = pending ?? (task.doneAt != nil)
        HStack(alignment: .top, spacing: 12) {
            Button {
                withAnimation(.snappy) { pending = !isDone }
                Task {
                    _ = await app.run("setTaskDone", task.id, !isDone)
                    try? await Task.sleep(for: .seconds(1))
                    pending = nil
                }
            } label: {
                Image(systemName: isDone ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(isDone ? Color.accentColor : .mutedText)
                    .contentTransition(.symbolEffect(.replace))
                    .frame(width: 32, height: 32)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .sensoryFeedback(.success, trigger: isDone) { !$0 && $1 }
            .accessibilityLabel(isDone ? "Ponovo otvori: \(task.title)" : "Označi kao završeno: \(task.title)")

            VStack(alignment: .leading, spacing: 3) {
                Text(task.title)
                    .font(.body.weight(.medium))
                    .strikethrough(isDone)
                    .foregroundStyle(isDone ? Color.mutedText : .primary)
                if showsContact, let contact = task.contactId {
                    Button([task.contactName, task.company].compactMap { $0?.filled }.joined(separator: " · ")) {
                        app.push(.contact(contact))
                    }
                    .buttonStyle(.borderless)
                    .font(.subheadline)
                    .multilineTextAlignment(.leading)
                }
                if let notes = task.notes?.filled {
                    Text(notes).font(.subheadline).foregroundStyle(Color.mutedText).lineLimit(4)
                }
                let isLate = !isDone && task.dueDate < today
                Text([
                    task.doneAt.map { "Završeno \(Format.date($0))" } ?? "Rok \(Format.isoDayText(task.dueDate))",
                    showsPerson ? task.userName : nil,
                ].compactMap { $0?.filled }.joined(separator: " · "))
                    .font(.caption.weight(isLate ? .semibold : .regular))
                    .monospacedDigit()
                    .foregroundStyle(isLate ? Color.danger : .mutedText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
            .onTapGesture { if task.doneAt == nil { edit() } }
        }
        .contextMenu {
            if task.doneAt == nil { Button("Izmeni", systemImage: "pencil", action: edit) }
            Button("Obriši", systemImage: "trash", role: .destructive) {
                Task { await app.run("deleteTask", task.id) }
            }
        }
    }
}

/// Novi zadatak ili izmena
struct TaskForm: View {
    let task: TaskItem?
    /// Kontakt zadat ekranom sa kog je otvoreno
    private let fixed: ContactRef?
    private let app = AppModel.shared

    @State private var title: String
    @State private var notes: String
    @State private var date: Date
    @State private var person: Int
    @State private var contact: ContactRef?
    @State private var team = Screen<TasksData>("zadaci")
    @FocusState private var isFocused: Bool

    init(task: TaskItem?, contact: ContactRef? = nil) {
        self.task = task
        fixed = contact
        _title = State(initialValue: task?.title ?? "")
        _notes = State(initialValue: task?.notes ?? "")
        _date = State(initialValue: task.flatMap { Format.day($0.dueDate) } ?? .now)
        _person = State(initialValue: task?.userId ?? AppModel.shared.me?.id ?? 0)
        _contact = State(initialValue: contact ?? task?.contactId.map { ContactRef(id: $0, name: task?.contactName ?? "Kontakt") })
    }

    var body: some View {
        FormSheet(title: task == nil ? "Novi zadatak" : "Izmeni zadatak", isDisabled: title.trimmed.isEmpty) {
            let input = object([
                "title": title, "notes": notes, "dueDate": Format.isoDay(date), "contactId": contact?.id, "userId": person,
            ])
            return if let task {
                await app.run("updateTask", task.id, input)
            } else {
                await app.run("createTask", input)
            }
        } content: {
            Section {
                TextField("npr. Pozovi zbog ponude", text: $title, axis: .vertical)
                    .focused($isFocused)
                    .onChange(of: title) { if title.count > 200 { title = String(title.prefix(200)) } }
            } header: {
                Text("Šta treba uraditi")
            } footer: {
                if let fixed { Text("Za kontakt \(fixed.name).") }
            }
            Section("Rok") {
                QuickDates(options: [("Danas", 0), ("Sutra", 1), ("Za 7 dana", 7), ("Za 30 dana", 30)], from: .now, date: $date)
                DatePicker("Datum", selection: $date, displayedComponents: .date)
                    .environment(\.calendar, Format.calendar)
                    .environment(\.timeZone, Format.calendar.timeZone)
            }
            Section {
                if fixed == nil {
                    NavigationLink {
                        ContactPicker(selection: $contact)
                    } label: {
                        LabeledContent("Kontakt", value: contact?.name ?? "Nije izabran")
                    }
                }
                let people = team.value?.team ?? []
                if people.count > 1 {
                    Picker("Ko radi", selection: $person) {
                        ForEach(people) { Text($0.id == app.me?.id ? "\($0.name) (ja)" : $0.name).tag($0.id) }
                    }
                }
            }
            Section("Napomena") {
                TextField("Napomena", text: $notes, axis: .vertical).lineLimit(3...8)
            }
        }
        .onAppear { isFocused = task == nil }
        .task { if app.isManager, team.value == nil { await team.load() } }
    }
}

struct ContactPicker: View {
    private struct Found: Decodable {
        struct Item: Decodable, Identifiable { let id: Int; let name: String; let detail: String? }
        let contacts: [Item]
    }

    @Binding var selection: ContactRef?

    @State private var term = ""
    @State private var found: [Found.Item] = []
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List {
            if let selection {
                Section("Izabran") {
                    HStack {
                        Text(selection.name)
                        Spacer()
                        Button("Ukloni", role: .destructive) { self.selection = nil }.buttonStyle(.borderless)
                    }
                }
            }
            ForEach(found) { item in
                Button {
                    selection = ContactRef(id: item.id, name: item.name)
                    dismiss()
                } label: {
                    HStack(spacing: 12) {
                        Initials(name: item.name, size: 36)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.name)
                            if let detail = item.detail?.filled {
                                Text(detail).font(.footnote).foregroundStyle(Color.mutedText)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
        .overlay {
            if term.trimmed.count < 2, selection == nil {
                EmptyNote(title: "Pronađi kontakt", symbol: "magnifyingglass", text: "Upiši bar dva slova imena, firme ili mejla.")
            }
        }
        .navigationTitle("Kontakt")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $term, placement: .navigationBarDrawer(displayMode: .always), prompt: "Ime, firma ili mejl")
        .autocorrectionDisabled()
        .task(id: term) {
            guard term.trimmed.count >= 2 else { return found = [] }
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled, let fresh = try? await API.call(Found.self, "quickSearch", term.trimmed) else { return }
            if !Task.isCancelled { found = fresh.contacts }
        }
    }
}
