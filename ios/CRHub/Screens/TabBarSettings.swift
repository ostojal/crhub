import SwiftUI

/// Koje su strane na donjoj traci. Traka je ispod, pa se izmena odmah vidi.
struct TabBarSettings: View {
    private let app = AppModel.shared

    var body: some View {
        let bar = app.bar
        let isFull = bar.count >= AppModel.barLimit
        List {
            Section {
                ForEach(bar) { page in
                    row(page, symbol: "minus.circle.fill", color: .red, label: "Skloni \(page.title)", isDisabled: bar.count == 1) {
                        app.bar.removeAll { $0 == page }
                    }
                }
                .onMove { app.bar.move(fromOffsets: $0, toOffset: $1) }
            } header: {
                Text("Na traci")
            } footer: {
                Text("Najviše \(AppModel.barLimit) strane. Prevuci ih za ručicu desno da promeniš redosled. Meni sa pretragom je uvek tu.")
            }
            Section {
                // Drugačiji ključ nego gore: inače red koji pređe na traku ostane
                // bez ručice za prevlačenje
                ForEach(Page.all(for: app.role).filter { !bar.contains($0) }, id: \.title) { page in
                    row(page, symbol: "plus.circle.fill", color: .green, label: "Dodaj \(page.title)", isDisabled: isFull) {
                        app.bar.append(page)
                    }
                }
            } header: {
                Text("Ostale strane")
            } footer: {
                if isFull { Text("Traka je puna. Prvo skloni neku stranu.") }
            }
            if bar != Page.defaultBar(for: app.role) {
                Section {
                    Button("Vrati podrazumevane strane") {
                        withAnimation { app.bar = Page.defaultBar(for: app.role) }
                    }
                    .buttonStyle(.borderless)
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Color.page)
        // Ručice za prevlačenje su stalno tu
        .environment(\.editMode, .constant(.active))
        .navigationTitle("Donja traka")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ page: Page, symbol: String, color: Color, label: String, isDisabled: Bool, action: @escaping () -> Void) -> some View {
        HStack(spacing: 12) {
            Button { withAnimation(.snappy, action) } label: {
                Image(systemName: symbol)
                    .font(.title3)
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(.white, color)
                    .frame(width: 32, height: 36)
                    .contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .disabled(isDisabled)
            // Ikona sa zadatim bojama sama ne posivi kad je dugme isključeno
            .opacity(isDisabled ? 0.3 : 1)
            .accessibilityLabel(label)
            PageRow(page: page)
        }
    }
}
