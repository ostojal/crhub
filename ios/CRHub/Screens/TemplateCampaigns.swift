import SwiftUI

/// Otvara niz izabrane kampanje sa šablonom u njemu. Ništa se ne menja dok se
/// tamo ne sačuva niz.
struct UseInCampaignSheet: View {
    let template: EmailSettings.Template

    private let app = AppModel.shared

    @State private var screen = Screen<CampaignsData>("kampanje")
    @State private var name = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PageForm {
                if let campaigns = screen.value?.campaigns {
                    if !campaigns.isEmpty {
                        Section {
                            ForEach(campaigns) { campaign in
                                Button { open(campaign.id) } label: { CampaignNameRow(campaign: campaign) }.buttonStyle(.plain)
                            }
                        } footer: {
                            Text("Ništa se ne menja dok u kampanji ne sačuvaš niz.")
                        }
                    }
                    Section("Nova kampanja") {
                        TextField("npr. Sponzori — prvi talas", text: $name)
                        AsyncButton("Napravi i ubaci šablon", systemImage: "plus") { await create() }.disabled(name.trimmed.isEmpty)
                    }
                } else {
                    LoadState(error: screen.error) { await screen.load() }.listRowBackground(Color.clear)
                }
            }
            .navigationTitle("„\(template.name)” u kampanji")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .live(screen)
    }

    private func open(_ id: Int) {
        dismiss()
        app.push(.campaign(id, template: template.id))
    }

    private func create() async {
        struct Created: Decodable { let id: Int }
        do {
            let id = try await API.call(Created.self, "createCampaign", name.trimmed).id
            app.finished(nil)
            open(id)
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }
}

private struct CampaignNameRow: View {
    let campaign: CampaignsData.Item

    var body: some View {
        HStack {
            Text(campaign.name).font(.subheadline.weight(.medium)).lineLimit(2)
            Spacer(minLength: 8)
            CampaignStatusBadge(status: campaign.status)
        }
        .contentShape(.rect)
    }
}

/// Mejl iz kampanje kao početak novog šablona
struct CampaignMailSheet: View {
    let pick: (EmailSettings.Template) -> Void

    @State private var screen = Screen<CampaignsData>("kampanje")

    var body: some View {
        NavigationStack {
            PageForm {
                if let campaigns = screen.value?.campaigns {
                    Section {
                        ForEach(campaigns) { campaign in
                            NavigationLink { CampaignMails(id: campaign.id, pick: pick) } label: { CampaignNameRow(campaign: campaign) }
                        }
                    } footer: {
                        Text(campaigns.isEmpty ? "Još nema kampanja." : "Kampanja ostaje ista, a tekst možeš da doteraš pre čuvanja.")
                    }
                } else {
                    LoadState(error: screen.error) { await screen.load() }.listRowBackground(Color.clear)
                }
            }
            .navigationTitle("Šablon iz kampanje")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .live(screen)
    }
}

private struct CampaignMails: View {
    private struct Mail: Identifiable {
        let id: String
        let title: String
        let subject: String
        let body: String
    }

    let pick: (EmailSettings.Template) -> Void

    @State private var screen: Screen<SequenceData>

    init(id: Int, pick: @escaping (EmailSettings.Template) -> Void) {
        self.pick = pick
        _screen = State(initialValue: Screen("kampanja", ["id": "\(id)", "tab": "sekvenca"]))
    }

    var body: some View {
        PageForm {
            if let data = screen.value {
                let mails = mails(data.sequence.steps)
                if mails.isEmpty { Text("Ova kampanja još nema napisan mejl.").foregroundStyle(Color.mutedText) }
                ForEach(mails) { mail in
                    Button {
                        pick(.init(id: 0, name: "\(data.name) — \(mail.title)", subject: mail.subject, body: mail.body))
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(mail.title.prefix(1).uppercased() + mail.title.dropFirst()).font(.footnote).foregroundStyle(Color.mutedText)
                            Text(mail.subject.filled ?? "(bez naslova)").font(.subheadline.weight(.medium)).lineLimit(1)
                            Text(HTMLText.plain(mail.body)).font(.footnote).foregroundStyle(Color.mutedText).lineLimit(2)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }.listRowBackground(Color.clear)
            }
        }
        .navigationTitle(screen.value?.name ?? "Kampanja")
        .navigationBarTitleDisplayMode(.inline)
        .live(screen)
    }

    private func mails(_ steps: [SequenceData.Step]) -> [Mail] {
        let firstSubject = steps.first?.variants.first?.subject ?? ""
        return steps.enumerated().flatMap { step, item in
            item.variants.enumerated()
                .filter { $1.body.contains("<img") || !HTMLText.plain($1.body).isEmpty }
                .map { index, variant in
                    Mail(
                        id: "\(step).\(index)",
                        title: "korak \(step + 1)" + (item.variants.count > 1 ? ", varijanta \(Variants.letter(index))" : ""),
                        // Odgovor u istoj niti nema svoj naslov, a šablon mora da ga ima
                        subject: variant.subject.filled ?? firstSubject,
                        body: variant.body
                    )
                }
        }
    }
}
