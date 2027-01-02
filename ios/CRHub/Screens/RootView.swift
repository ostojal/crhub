import SwiftUI

struct RootView: View {
    private let app = AppModel.shared

    @Environment(\.scenePhase) private var phase

    var body: some View {
        Group {
            switch app.phase {
            case .signedOut: LoginView()
            case .pending(let email): PendingView(email: email)
            case .ready:
                if app.session == nil {
                    LoadState(error: app.sessionError) { await app.refresh() }.background(Color.page)
                } else {
                    TabsView()
                }
            }
        }
        .transition(.opacity)
        .tint(Color("AccentColor"))
        // Datumi i brojevi na srpskom i kad je telefon na drugom jeziku
        .environment(\.locale, Locale(identifier: "sr_Latn_RS"))
        .task {
            app.applyTheme()
            await app.start()
            WebKitWarmup.start()
        }
        .onChange(of: phase) {
            guard phase == .active, app.phase != .signedOut else { return }
            Push.shared.recheck()
            Task { await app.refresh() }
        }
    }
}

struct TabsView: View {
    @Bindable private var app = AppModel.shared

    var body: some View {
        TabView(selection: $app.tab) {
            Tab("Inbox", systemImage: "tray", value: AppTab.inbox) {
                TabStack(tab: .inbox) { InboxView() }
            }
            .badge(app.inboxUnread)

            Tab("Kontakti", systemImage: "person.2", value: AppTab.contacts) {
                TabStack(tab: .contacts) {
                    if app.isManager { ContactsView() } else { MyContactsView() }
                }
            }

            Tab("Mejlovi", systemImage: "envelope", value: AppTab.emails) {
                TabStack(tab: .emails) { EmailsView() }
            }

            Tab("Zadaci", systemImage: "checklist", value: AppTab.tasks) {
                TabStack(tab: .tasks) { TasksView() }
            }

            Tab("Meni i pretraga", systemImage: "square.grid.2x2", value: AppTab.menu, role: .search) {
                TabStack(tab: .menu) { MenuView() }
            }
        }
        // Pri listanju se traka skupi i ostavi više mesta sadržaju
        .tabBarMinimizeBehavior(.onScrollDown)
        .sheet(isPresented: $app.isShowingNotifications) { NotificationsView() }
    }
}

private struct TabStack<Content: View>: View {
    let tab: AppTab
    @ViewBuilder let content: Content

    var body: some View {
        NavigationStack(path: AppModel.shared.path(tab)) {
            content
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { ProjectMenu() }
                    ToolbarItem(placement: .topBarTrailing) { BellButton() }
                }
                .navigationDestination(for: Route.self) { route in
                    RouteView(route: route).navigationBarTitleDisplayMode(.inline)
                }
        }
        // Drugi projekat su drugi podaci, pa se ekrani prave iznova
        .id(AppModel.shared.session?.project?.id)
    }
}

struct RouteView: View {
    let route: Route

    var body: some View {
        switch route {
        case .contact(let id): ContactView(id: id)
        case .company(let name): CompanyView(name: name)
        case .campaign(let id): CampaignView(id: id)
        case .message(let id): MessageView(id: id)
        case .userStats(let id, let name): UserStatsView(userId: id, name: name)
        case .page(let page): PageView(page: page)
        }
    }
}

private struct PageView: View {
    let page: Page

    var body: some View {
        switch page {
        case .home: HomeView()
        case .contacts: ContactsView()
        case .myContacts: MyContactsView()
        case .companies: CompaniesView()
        case .emails: EmailsView()
        case .campaigns: CampaignsView()
        case .inbox: InboxView()
        case .tasks: TasksView()
        case .analytics: AnalyticsView()
        case .accounts: AccountsView()
        case .users: UsersView()
        case .templates: EmailSettingsView()
        case .projects: ProjectsView()
        case .categories: LabelsView(kind: .categories)
        case .tags: LabelsView(kind: .tags)
        case .history: HistoryView()
        case .trash: TrashView()
        case .privacy: PrivacyView()
        }
    }
}

struct ProjectMenu: View {
    private let app = AppModel.shared

    var body: some View {
        if let session = app.session {
            Menu {
                Section("Projekat") {
                    ForEach(session.projects) { project in
                        Button {
                            Task { await app.switchProject(project) }
                        } label: {
                            if project.id == session.project?.id {
                                Label(project.name, systemImage: "checkmark")
                            } else {
                                Text(project.name)
                            }
                        }
                    }
                }
            } label: {
                HStack(spacing: 5) {
                    if app.isSwitchingProject { ProgressView().controlSize(.small) }
                    Text(session.project?.name ?? "Bez projekta")
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Color.mutedText)
                }
                .padding(.horizontal, 4)
            }
            .accessibilityLabel("Projekat: \(session.project?.name ?? "nijedan")")
        }
    }
}

private struct BellButton: View {
    private let app = AppModel.shared

    var body: some View {
        let count = app.notifications?.unread ?? 0
        let hasAlert = !(app.notifications?.alerts.isEmpty ?? true)
        Button("Obaveštenja", systemImage: hasAlert ? "bell.badge" : "bell") {
            app.isShowingNotifications = true
        }
        .badge(count)
    }
}

private struct PendingView: View {
    let email: String

    private let app = AppModel.shared

    var body: some View {
        ContentUnavailableView {
            Label("Nalog čeka odobrenje", systemImage: "hourglass")
        } description: {
            Text("Prijavljen si kao \(email). Administrator treba da ti dodeli ulogu pre nego što dobiješ pristup podacima.")
        } actions: {
            AsyncButton("Proveri ponovo") { await app.refresh() }.buttonStyle(.glassProminent)
            AsyncButton("Odjavi se") { await app.signOut() }.buttonStyle(.glass)
        }
        .background(Color.page)
    }
}
