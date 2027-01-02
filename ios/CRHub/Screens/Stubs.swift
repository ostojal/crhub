import SwiftUI

struct AnalyticsView: View { var body: some View { Text("") } }
struct UserStatsView: View { let userId: Int; let name: String; var body: some View { Text("") } }
struct HomeView: View { var body: some View { Text("") } }
struct AccountsView: View { var body: some View { Text("") } }
struct UsersView: View { var body: some View { Text("") } }
struct EmailSettingsView: View { var body: some View { Text("") } }
struct ProjectsView: View { var body: some View { Text("") } }
struct LabelsView: View {
    enum Kind { case categories, tags
        var ensure: String { self == .tags ? "ensureInterestTag" : "ensureCategory" }
    }
    let kind: Kind
    var body: some View { Text("") }
}
struct HistoryView: View { var body: some View { Text("") } }
struct TrashView: View { var body: some View { Text("") } }
struct PrivacyView: View { var body: some View { Text("") } }
