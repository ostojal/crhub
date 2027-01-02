import SwiftUI

/// Prozori koji rade nad jednim ili više kontakata; isti su svuda.
enum ContactSheet: Identifiable {
    case compose(ContactRef)
    case log([ContactRef])
    case logCall(ContactRef)
    case status([Contact])
    case tag([Contact])
    case category([Contact])
    case assign([Contact])
    case note(Contact)
    case edit(Contact?)
    case campaign([Contact])
    case delete([Contact])
    case task(ContactRef)
    case importing, exporting, domains, deleteByEmail

    var id: String { String(describing: self) }
}

extension View {
    func contactSheets(
        _ sheet: Binding<ContactSheet?>,
        campaigns: [Named] = [],
        people: [Person] = [],
        done: @escaping () -> Void = {}
    ) -> some View {
        self.sheet(item: sheet) { item in
            switch item {
            case .compose(let contact): ComposeView(.new(contact))
            case .log(let contacts): LogSheet(contacts: contacts, done: done)
            case .logCall(let contact): LogSheet(contacts: [contact], type: .poziv, done: done)
            case .status(let contacts): StatusSheet(contacts: contacts, done: done)
            case .tag(let contacts): LabelSheet(kind: .tags, contacts: contacts, done: done)
            case .category(let contacts): LabelSheet(kind: .categories, contacts: contacts, done: done)
            case .assign(let contacts): AssignSheet(contacts: contacts, people: people, done: done)
            case .note(let contact): NoteSheet(contact: contact)
            case .edit(let contact): ContactForm(contact: contact)
            case .campaign(let contacts): CampaignSheet(contacts: contacts, campaigns: campaigns, done: done)
            case .delete(let contacts): DeleteSheet(contacts: contacts, done: done)
            case .task(let contact): TaskForm(task: nil, contact: contact)
            case .importing: ImportView(target: .contacts)
            case .exporting: ExportSheet()
            case .domains: DomainCheckView()
            case .deleteByEmail: DeleteByEmailView()
            }
        }
    }

    /// Prevlačenje i dugi dodir na kontaktu
    func contactMenu(_ contact: Contact, sheet: Binding<ContactSheet?>) -> some View {
        modifier(ContactMenu(contact: contact, sheet: sheet))
    }
}

private struct ContactMenu: ViewModifier {
    let contact: Contact
    @Binding var sheet: ContactSheet?

    private let app = AppModel.shared
    @Environment(\.openURL) private var openURL

    func body(content: Content) -> some View {
        content
            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                if let url = Format.phoneURL(contact.anyPhone) {
                    Button("Pozovi", systemImage: "phone") { openURL(url) }.tint(.green)
                }
                if contact.email?.filled != nil {
                    Button("Mejl", systemImage: "envelope") { sheet = .compose(contact.ref) }.tint(.accentColor)
                }
            }
            .swipeActions(edge: .trailing) {
                Button("Evidentiraj", systemImage: "checkmark.bubble") { sheet = .log([contact.ref]) }.tint(.indigo)
                if app.isManager {
                    Button("Status", systemImage: "flag") { sheet = .status([contact]) }.tint(.orange)
                }
            }
            .contextMenu { ContactMenuItems(contact: contact, sheet: $sheet) }
    }
}

struct ContactMenuItems: View {
    let contact: Contact
    @Binding var sheet: ContactSheet?

    private let app = AppModel.shared

    var body: some View {
        if contact.email?.filled != nil {
            Button("Pošalji mejl", systemImage: "envelope") { sheet = .compose(contact.ref) }
        }
        Button("Evidentiraj kontaktiranje", systemImage: "checkmark.bubble") { sheet = .log([contact.ref]) }
        Button("Novi zadatak", systemImage: "checklist") { sheet = .task(contact.ref) }
        Button("Beleška", systemImage: "note.text") { sheet = .note(contact) }
        if app.isManager {
            Divider()
            Button("Promeni status", systemImage: "flag") { sheet = .status([contact]) }
            Button("Interesovanje", systemImage: "sparkles") { sheet = .tag([contact]) }
            Button(contact.assigneeId == nil ? "Dodeli pristup" : "Promeni dodelu", systemImage: "person.badge.plus") {
                sheet = .assign([contact])
            }
            if contact.assigneeId != nil {
                Button("Ukloni pristup", systemImage: "person.badge.minus") {
                    Task { await app.run("unassignContact", contact.id) }
                }
            }
        }
        if app.isAdmin {
            Divider()
            Button("Kategorija", systemImage: "tag") { sheet = .category([contact]) }
            Button("Izmeni podatke", systemImage: "pencil") { sheet = .edit(contact) }
            Button("Obriši", systemImage: "trash", role: .destructive) { sheet = .delete([contact]) }
        }
    }
}

private func describe(_ names: [String]) -> String {
    names.count == 1 ? names[0] : Format.count(names.count, "kontakt", "kontakta", "kontakata")
}

// MARK: Oznaka kao polje

/// Izbor oznake; administrator može i da napiše novu.
struct LabelChoice: Equatable {
    enum Value: Hashable { case keep, none, option(String), new }

    var value: Value
    var newLabel = ""

    var isReady: Bool { value != .new || !newLabel.trimmed.isEmpty }

    /// Vrednost za server; novu oznaku prvo napravi. `nil` je „bez oznake”.
    @MainActor
    func resolve(_ kind: LabelsView.Kind) async -> (ok: Bool, value: String?) {
        struct Created: Decodable { let value: String }
        switch value {
        case .keep, .none: return (true, nil)
        case .option(let value): return (true, value)
        case .new:
            do {
                return (true, try await API.call(Created.self, kind.ensure, newLabel.trimmed).value)
            } catch {
                Toast.show(error.localizedDescription, .error)
                return (false, nil)
            }
        }
    }
}

struct LabelField: View {
    let kind: LabelsView.Kind
    var allowsKeep = false
    var allowsNone = true
    @Binding var choice: LabelChoice

    private let app = AppModel.shared

    var body: some View {
        Picker(kind == .tags ? "Oznaka interesovanja" : "Kategorija", selection: $choice.value) {
            if allowsKeep { Text("Ne menjaj").tag(LabelChoice.Value.keep) }
            if allowsNone {
                Text(kind == .tags ? "Bez oznake" : "Bez kategorije").tag(LabelChoice.Value.none)
            }
            ForEach(kind == .tags ? app.tags : app.categories) { Text($0.label).tag(LabelChoice.Value.option($0.value)) }
            if app.isAdmin {
                Text(kind == .tags ? "Nova oznaka…" : "Nova kategorija…").tag(LabelChoice.Value.new)
            }
        }
        if choice.value == .new {
            TextField("Naziv", text: $choice.newLabel)
        }
    }
}

private struct LabelSheet: View {
    let kind: LabelsView.Kind
    let contacts: [Contact]
    let done: () -> Void

    @State private var choice: LabelChoice

    init(kind: LabelsView.Kind, contacts: [Contact], done: @escaping () -> Void) {
        self.kind = kind
        self.contacts = contacts
        self.done = done
        let values = Set(contacts.map { kind == .tags ? $0.interestTag : $0.category })
        let current = values.count == 1 ? values.first ?? nil : nil
        _choice = State(initialValue: LabelChoice(value: current.map { .option($0) } ?? .none))
    }

    var body: some View {
        FormSheet(title: kind == .tags ? "Interesovanje" : "Kategorija", isDisabled: !choice.isReady) {
            let (ok, value) = await choice.resolve(kind)
            guard ok, await AppModel.shared.run(
                kind == .tags ? "setContactsInterestTag" : "setContactsCategory", contacts.map(\.id), value
            ) else { return false }
            if choice.value == .new { await AppModel.shared.refreshSession() }
            done()
            return true
        } content: {
            Section {
                LabelField(kind: kind, choice: $choice).pickerStyle(.inline).labelsHidden()
            } footer: {
                Text(describe(contacts.map(\.name)))
            }
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: Status

private struct StatusSheet: View {
    let contacts: [Contact]
    let done: () -> Void

    @State private var status: String
    @State private var choice: LabelChoice

    init(contacts: [Contact], done: @escaping () -> Void) {
        self.contacts = contacts
        self.done = done
        let only = contacts.count == 1 ? contacts.first : nil
        _status = State(initialValue: only?.status?.filled ?? Status.none)
        _choice = State(initialValue: LabelChoice(
            value: only == nil ? .keep : only?.interestTag?.filled.map { .option($0) } ?? .none
        ))
    }

    var body: some View {
        FormSheet(title: "Promeni status", isDisabled: !choice.isReady) {
            let (ok, tag) = await choice.resolve(.tags)
            guard ok else { return false }
            // Bez trećeg podatka server oznaku ne dira
            let args: [Any?] = [contacts.map(\.id), status] + (choice.value == .keep ? [] : [tag])
            do {
                let data = try await API.call("updateContactsStatus", args)
                struct Message: Decodable { let message: String? }
                AppModel.shared.finished(try? API.decoder.decode(Message.self, from: data).message)
            } catch {
                Toast.show(error.localizedDescription, .error)
                return false
            }
            if choice.value == .new { await AppModel.shared.refreshSession() }
            done()
            return true
        } content: {
            Section {
                ForEach(Status.all, id: \.self) { item in
                    Button { status = item } label: {
                        HStack {
                            StatusBadge(status: item)
                            Spacer()
                            if status == item { Image(systemName: "checkmark").fontWeight(.semibold) }
                        }
                        .contentShape(.rect)
                    }
                    .accessibilityAddTraits(status == item ? .isSelected : [])
                }
            } footer: {
                Text(describe(contacts.map(\.name)))
            }
            Section { LabelField(kind: .tags, allowsKeep: contacts.count > 1, choice: $choice) }
        }
    }
}

// MARK: Evidentiranje

struct LogSheet: View {
    let contacts: [ContactRef]
    @State var type = InteractionType.email
    var done: () -> Void = {}

    @State private var status: String?
    @State private var notes = ""
    @State private var choice = LabelChoice(value: .keep)

    var body: some View {
        FormSheet(
            title: "Evidentiraj kontaktiranje",
            isDisabled: (type == .beleska && notes.trimmed.isEmpty) || !choice.isReady
        ) {
            var input: [String: Any] = ["type": type.rawValue]
            if let notes = notes.filled { input["notes"] = notes }
            if type != .beleska {
                if let status { input["newStatus"] = status }
                let (ok, tag) = await choice.resolve(.tags)
                guard ok else { return false }
                if let tag { input["interestTag"] = tag }
            }
            guard await AppModel.shared.run("logInteractions", contacts.map(\.id), input) else { return false }
            done()
            return true
        } content: {
            Section {
                Picker("Vrsta", selection: $type) {
                    ForEach(InteractionType.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
            } header: {
                Text(describe(contacts.map(\.name))).textCase(nil)
            } footer: {
                if type == .beleska { Text("Beleška se vidi u istoriji kontakta, ali se ne računa kao kontaktiranje.") }
            }
            Section(type == .beleska ? "Beleška" : "Beleška (opciono)") {
                TextField("Šta je dogovoreno?", text: $notes, axis: .vertical).lineLimit(3...8)
            }
            if type != .beleska {
                Section {
                    Picker("Novi status", selection: $status) {
                        Text("Ne menjaj").tag(String?.none)
                        ForEach(Status.all, id: \.self) { Text($0).tag(Optional($0)) }
                    }
                    LabelField(kind: .tags, allowsKeep: true, allowsNone: false, choice: $choice)
                }
            }
        }
        .animation(.snappy, value: type)
    }
}

// MARK: Dodela

private struct AssignSheet: View {
    private struct Info: Decodable { let total: Int; let assigned: Int }

    let contacts: [Contact]
    let people: [Person]
    let done: () -> Void

    @State private var person: Int?
    @State private var wholeCompany = false
    @State private var info: Info?
    @State private var loaded: [Person]?

    var body: some View {
        let single = contacts.count == 1 ? contacts.first : nil
        let taken = contacts.filter { $0.assigneeId != nil }
        let list = people.isEmpty ? loaded ?? [] : people
        FormSheet(title: "Dodeli pristup", confirm: "Dodeli", isDisabled: person == nil) {
            guard let person else { return false }
            let app = AppModel.shared
            let ok: Bool
            if let single, wholeCompany, let company = single.company {
                ok = await app.run("assignCompany", company, person)
            } else if let single {
                ok = await app.run("assignContact", single.id, person, true)
            } else {
                ok = await app.run("assignContacts", contacts.map(\.id), person)
            }
            if ok { done() }
            return ok
        } content: {
            if let single, let info, info.total > 1 {
                Section {
                    Picker("Obim", selection: $wholeCompany) {
                        Text("Samo ovaj kontakt").tag(false)
                        Text("Svi kontakti firme \(single.company ?? "") (\(info.total), dodeljeno \(info.assigned))").tag(true)
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }
            }
            Section {
                if list.isEmpty {
                    Text("Nema korisnika sa ulogom Korisnik.").foregroundStyle(Color.mutedText)
                }
                Picker("Korisnik", selection: $person) {
                    ForEach(list) { Text($0.name).tag(Optional($0.id)) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            } header: {
                Text(describe(contacts.map(\.name))).textCase(nil)
            } footer: {
                if wholeCompany, let info, info.assigned > 0 {
                    Text("Već dodeljeni kontakti prelaze izabranom korisniku.")
                } else if let single, let name = single.assigneeName {
                    Text("Kontakt je već dodeljen: \(name). Dodela se zamenjuje.")
                } else if !taken.isEmpty {
                    Text("Već dodeljenih među izabranima: \(taken.count). Dodela im se zamenjuje.")
                }
            }
        }
        .task {
            if let company = single?.company?.filled {
                info = try? await API.call(Info.self, "getCompanyAssignmentInfo", company)
            }
            if people.isEmpty,
               let data = try? await API.screen("kontakti", [:]),
               let page = try? await API.decode(ContactsPage.self, from: data) {
                loaded = page.assignees
            }
        }
    }
}

// MARK: Beleška, kampanja, brisanje

private struct NoteSheet: View {
    let contact: Contact

    @State private var text: String
    @FocusState private var isFocused: Bool

    init(contact: Contact) {
        self.contact = contact
        _text = State(initialValue: contact.notes ?? "")
    }

    var body: some View {
        if AppModel.shared.isAdmin {
            FormSheet(title: contact.name, isDisabled: text == (contact.notes ?? "")) {
                await AppModel.shared.run("editNote", contact.id, text, success: "Beleška je sačuvana.")
            } content: {
                Section("Beleška") {
                    TextField("Beleška", text: $text, axis: .vertical).lineLimit(6...20).focused($isFocused)
                }
            }
            .onAppear { isFocused = contact.notes?.filled == nil }
            .presentationDetents([.medium, .large])
        } else {
            NavigationStack {
                ScrollView {
                    Text(contact.notes?.filled ?? "Nema beleške.")
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(20)
                }
                .navigationTitle(contact.name)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { CloseButton() }
            }
            .presentationDetents([.medium, .large])
        }
    }
}

private struct CampaignSheet: View {
    let contacts: [Contact]
    let campaigns: [Named]
    let done: () -> Void

    @State private var campaign: Int?

    var body: some View {
        FormSheet(title: "Dodaj u kampanju", confirm: "Dodaj", isDisabled: campaign == nil) {
            guard let campaign, await AppModel.shared.run("addContactIdsToCampaign", campaign, contacts.map(\.id))
            else { return false }
            done()
            return true
        } content: {
            Section {
                if campaigns.isEmpty { Text("Nema kampanje koja nije završena.").foregroundStyle(Color.mutedText) }
                Picker("Kampanja", selection: $campaign) {
                    ForEach(campaigns) { Text($0.name).tag(Optional($0.id)) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            } header: {
                Text(describe(contacts.map(\.name))).textCase(nil)
            } footer: {
                Text("Kontakti bez mejla, na listi blokiranih i oni koji su već u kampanji se preskaču.")
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct DeleteSheet: View {
    private struct Impact: Decodable { let interactions: Int; let assigned: Bool; let scheduled: Int }

    let contacts: [Contact]
    let done: () -> Void

    @State private var impact: Impact?

    var body: some View {
        FormSheet(title: "Prebaci u korpu", confirm: "Obriši") {
            guard await AppModel.shared.run("deleteContacts", contacts.map(\.id)) else { return false }
            done()
            return true
        } content: {
            Section {
                ForEach(contacts.prefix(8)) { contact in
                    HStack(spacing: 12) {
                        Initials(name: contact.name, size: 34)
                        VStack(alignment: .leading) {
                            Text(contact.name)
                            if let company = contact.company?.filled {
                                Text(company).font(.footnote).foregroundStyle(Color.mutedText)
                            }
                        }
                    }
                }
                if contacts.count > 8 { Text("i još \(contacts.count - 8)").foregroundStyle(Color.mutedText) }
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    if let impact {
                        if impact.interactions > 0 { Text("Kontaktiranja u istoriji: \(impact.interactions).") }
                        if impact.assigned { Text("Kontakt je dodeljen korisniku.") }
                        if impact.scheduled > 0 { Text("Zakazani mejlovi koji se otkazuju: \(impact.scheduled).") }
                    } else {
                        Text("Zakazani mejlovi ovim kontaktima se otkazuju.")
                    }
                    Text("Kontakt može da se vrati iz Korpe.")
                }
            }
        }
        .tint(.red)
        .presentationDetents([.medium, .large])
        .task {
            guard contacts.count == 1 else { return }
            impact = try? await API.call(Impact.self, "getContactDeleteImpact", contacts[0].id)
        }
    }
}

// MARK: Podaci kontakta

struct ContactForm: View {
    let contact: Contact?

    private let app = AppModel.shared

    @State private var firstName: String
    @State private var lastName: String
    @State private var company: String
    @State private var jobTitle: String
    @State private var email: String
    @State private var phone: String
    @State private var mobilePhone: String
    @State private var city: String
    @State private var gender: String
    @State private var vocative: String
    @State private var notes: String
    @State private var category: LabelChoice

    init(contact: Contact?) {
        self.contact = contact
        _firstName = State(initialValue: contact?.firstName ?? "")
        _lastName = State(initialValue: contact?.lastName ?? "")
        _company = State(initialValue: contact?.company ?? "")
        _jobTitle = State(initialValue: contact?.jobTitle ?? "")
        _email = State(initialValue: contact?.email ?? "")
        _phone = State(initialValue: contact?.phone ?? "")
        _mobilePhone = State(initialValue: contact?.mobilePhone ?? "")
        _city = State(initialValue: contact?.city ?? "")
        _gender = State(initialValue: contact?.gender ?? "")
        _vocative = State(initialValue: contact?.vocative ?? "")
        _notes = State(initialValue: contact?.notes ?? "")
        _category = State(initialValue: LabelChoice(value: contact?.category?.filled.map { .option($0) } ?? .none))
    }

    var body: some View {
        FormSheet(
            title: contact == nil ? "Novi kontakt" : "Izmeni podatke",
            confirm: contact == nil ? "Dodaj" : "Sačuvaj",
            isDisabled: firstName.trimmed.isEmpty || lastName.trimmed.isEmpty || !category.isReady,
            action: save
        ) {
            Section {
                field("Ime *", $firstName, .givenName)
                field("Prezime *", $lastName, .familyName)
                field("Kompanija", $company, .organizationName)
                field("Pozicija", $jobTitle, .jobTitle)
                field("Grad", $city, .addressCity)
            }
            Section {
                TextField("Email", text: $email)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                TextField("Mobilni telefon", text: $mobilePhone).keyboardType(.phonePad)
                TextField("Telefon", text: $phone).keyboardType(.phonePad)
            }
            SalutationFields(firstName: firstName, gender: $gender, vocative: $vocative)
            Section { LabelField(kind: .categories, choice: $category) }
            Section("Beleške") {
                TextField("Beleške", text: $notes, axis: .vertical).lineLimit(3...10)
            }
        }
        .interactiveDismissDisabled(firstName != (contact?.firstName ?? "") || email != (contact?.email ?? ""))
    }

    private func field(_ title: String, _ text: Binding<String>, _ type: UITextContentType) -> some View {
        TextField(title, text: text).textInputAutocapitalization(.words).textContentType(type)
    }

    private func save() async -> Bool {
        let (ok, category) = await category.resolve(.categories)
        guard ok else { return false }
        let input: [String: Any] = [
            "first_name": firstName, "last_name": lastName, "company": company, "job_title": jobTitle,
            "email": email, "phone": phone, "mobile_phone": mobilePhone, "city": city,
            "category": category ?? "", "notes": notes, "gender": gender, "vocative": vocative,
        ]
        let saved = contact == nil
            ? await app.run("createContact", input)
            : await app.run("updateContact", contact!.id, input)
        if saved, self.category.value == .new { await app.refreshSession() }
        return saved
    }
}

/// Pol i vokativ, sa pregledom kako će mejl početi
struct SalutationFields: View {
    private struct Preview: Decodable { let salutation: String; let vocative: String? }

    let firstName: String
    @Binding var gender: String
    @Binding var vocative: String

    @State private var preview: Preview?

    var body: some View {
        Section {
            Picker("Pol", selection: $gender) {
                Text("Automatski po imenu").tag("")
                Text("Muški").tag("m")
                Text("Ženski").tag("f")
            }
            TextField("Ime u vokativu" + (preview?.vocative?.filled.map { " (\($0))" } ?? ""), text: $vocative)
                .autocorrectionDisabled()
        } header: {
            Text("Oslovljavanje")
        } footer: {
            if let preview { Text("Mejl počinje sa: **\(preview.salutation)**,").contentTransition(.opacity) }
        }
        .task(id: [firstName, gender, vocative]) {
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            let input = ["firstName": firstName, "gender": gender, "vocative": vocative]
            if let fresh = try? await API.call(Preview.self, "iosSalutation", input) { preview = fresh }
        }
    }
}
