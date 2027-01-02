import Foundation

// Oblici podataka sa /api/ios/screen (lib/ios/screens.ts)

enum Role: String, Codable, CaseIterable {
    case admin, editor, user

    var label: String {
        switch self {
        case .admin: "Administrator"
        case .editor: "Urednik"
        case .user: "Korisnik"
        }
    }
}

struct Me: Codable, Equatable {
    let id: Int
    let email: String
    let fullName: String?
    let role: Role

    var name: String { fullName?.filled ?? email }
    var isManager: Bool { role != .user }
    var isAdmin: Bool { role == .admin }
}

struct Project: Codable, Equatable, Identifiable, Hashable {
    let id: Int
    let slug: String
    let name: String
    let archived: Bool
}

/// Kategorija ili oznaka interesovanja
struct LabelOption: Codable, Hashable, Identifiable {
    let value: String
    let label: String
    let color: String

    var id: String { value }
}

struct SessionInfo: Codable, Equatable {
    let me: Me
    let project: Project?
    let projects: [Project]
    let categories: [LabelOption]
    let tags: [LabelOption]
    let inboxUnread: Int
}

struct NotificationsState: Decodable {
    struct Item: Decodable, Identifiable {
        let id: Int
        let kind: String
        let title: String
        let body: String?
        let href: String?
        var read: Bool
        let createdAt: Date
    }

    struct Alert: Decodable, Hashable {
        let title: String
        let body: String
    }

    var unread: Int
    var inboxUnread: Int
    let badge: Int?
    var items: [Item]
    let alerts: [Alert]
}

struct Person: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
}

struct Named: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
}

struct Mailbox: Decodable, Identifiable, Hashable {
    let id: Int
    let email: String
}

struct Placeholder: Decodable, Hashable, Identifiable {
    let key: String
    let label: String
    let example: String?

    var id: String { key }
}

struct StatusCount: Decodable, Hashable {
    let status: String
    let count: Int
}

// MARK: Kontakti

struct Contact: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
    let firstName: String?
    let lastName: String?
    let company: String?
    let jobTitle: String?
    let email: String?
    let phone: String?
    let mobilePhone: String?
    let city: String?
    var category: String?
    let notes: String?
    let gender: String?
    let vocative: String?
    var status: String?
    var interestTag: String?
    let emailPending: Bool?
    let emailBlocked: String?
    let assigneeId: Int?
    let assigneeName: String?
    let assignedAt: Date?

    var anyPhone: String? { mobilePhone?.filled ?? phone?.filled }
    var subtitle: String {
        [jobTitle, company].compactMap { $0?.filled }.joined(separator: " · ")
    }
    var ref: ContactRef { ContactRef(id: id, name: name, company: company, email: email) }
}

/// Ono što treba prozorima koji rade nad kontaktom
struct ContactRef: Identifiable, Hashable {
    let id: Int
    let name: String
    var company: String?
    var email: String?
}

struct ContactsPage: PageResponse {
    let contacts: [Contact]
    let assignees: [Person]
    let campaigns: [Named]
    let count: Int
    let page: Int
    let pageCount: Int

    var items: [Contact] { contacts }
}

struct MyContacts: Decodable {
    let contacts: [Contact]
}

struct AuditEntry: Decodable, Identifiable {
    struct Change: Decodable, Hashable {
        let label: String
        let from: String?
        let to: String?
    }

    let id: Int
    let title: String
    let lines: [String]
    let changes: [Change]
    let actor: String
    let createdAt: Date
    let subject: String?
    let contactId: Int?
}

struct TaskItem: Decodable, Identifiable, Hashable {
    let id: Int
    let title: String
    let notes: String?
    let dueDate: String
    var doneAt: Date?
    let contactId: Int?
    let contactName: String?
    let company: String?
    let userId: Int
    let userName: String?
}

struct ContactDetail: Decodable {
    struct Interaction: Decodable, Identifiable {
        let id: Int
        let type: String?
        let notes: String?
        let createdAt: Date
        let who: String
        let canEdit: Bool
    }

    struct Email: Decodable, Identifiable {
        let id: Int
        let subject: String
        let status: String
        let scheduledAt: Date
        let sentAt: Date?
        let error: String?
        let senderName: String
        let canOpen: Bool
    }

    struct Tasks: Decodable {
        let open: [TaskItem]
        let done: [TaskItem]
    }

    let contact: Contact
    let blockedSince: Date?
    let deletedAt: Date?
    let deletedBy: String?
    let interactions: [Interaction]
    let emails: [Email]
    let tasks: Tasks
    let audit: [AuditEntry]
    let team: [Person]
    let today: String
}

// MARK: Firme

struct Partnership: Decodable, Hashable {
    let stage: String
    let value: Double?
    let currency: String
    let notes: String?
}

struct CompaniesPage: PageResponse {
    struct Item: Decodable, Identifiable, Hashable {
        let id: Int
        let name: String
        let city: String?
        let contacts: Int
        let stage: String?
        let value: Double?
        let currency: String?
    }

    let companies: [Item]
    let count: Int
    let page: Int
    let pageCount: Int

    var items: [Item] { companies }
}

struct Board: Decodable {
    struct Card: Decodable, Identifiable, Hashable {
        let companyId: Int
        let name: String
        var stage: String
        let value: Double?
        let currency: String
        let notes: String?
        let contacts: Int
        let updatedAt: Date?

        var id: Int { companyId }
        var partnership: Partnership { Partnership(stage: stage, value: value, currency: currency, notes: notes) }
    }

    var cards: [Card]
}

struct Duplicates: Decodable {
    struct Item: Decodable, Identifiable, Hashable {
        let id: Int
        let title: String
        let detail: String
        let href: String
    }

    let companies: [[Item]]
    let contacts: [[Item]]
}

struct CompanyDetail: Decodable {
    struct Company: Decodable {
        let id: Int
        let name: String
        let website: String?
        let city: String?
        let notes: String?
    }

    struct Member: Decodable, Identifiable {
        let id: Int
        let name: String
        let jobTitle: String?
        let email: String?
        let phone: String?
        let mobilePhone: String?
        let city: String?
        let status: String?
        let interestTag: String?
        let emailPending: Bool
        let emailBlocked: String?
        let assigneeName: String?
        let interactionCount: Int
    }

    let company: Company
    let partnership: Partnership?
    let suggested: String?
    let contacted: Int
    let contacts: [Member]
    let audit: [AuditEntry]
}

// MARK: Mejlovi

struct EmailsData: Decodable {
    struct Connection: Decodable {
        let googleEmail: String
        let status: String
    }

    struct Email: Decodable, Identifiable, Hashable {
        let id: Int
        let contactId: Int?
        let toEmail: String
        let subject: String
        let status: String
        let scheduledAt: Date
        let sentAt: Date?
        let error: String?
        let contactName: String?
    }

    struct QueueItem: Decodable, Identifiable, Hashable {
        let contactId: Int
        let name: String
        let company: String?
        let email: String?
        let phone: String?
        let lastContactAt: Date
        let workingDaysAgo: Int

        var id: Int { contactId }
        var ref: ContactRef { ContactRef(id: contactId, name: name, company: company, email: email) }
    }

    let connection: Connection?
    let signature: String?
    let emails: [Email]
    let followUp: [QueueItem]
    let call: [QueueItem]
    let placeholders: [Placeholder]
}

struct Attachment: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
    let sizeBytes: Int
}

struct CopyOption: Decodable, Identifiable, Hashable {
    let id: Int
    let email: String
    let label: String?
}

struct Blocked: Decodable, Hashable {
    let reason: String
    let since: Date?
}

// MARK: Inbox

struct InboxPage: PageResponse {
    struct Message: Decodable, Identifiable, Hashable {
        let id: Int
        let fromEmail: String
        let fromName: String?
        let subject: String?
        let snippet: String?
        let kind: String
        var label: String?
        var isRead: Bool
        let receivedAt: Date
        let campaignId: Int?

        var sender: String { fromName?.filled ?? fromEmail }
    }

    let messages: [Message]
    let unread: Int
    let campaigns: [Named]
    let page: Int
    let pageCount: Int

    var items: [Message] { messages }
}

struct MessageDetail: Decodable {
    struct Message: Decodable {
        let id: Int
        let fromEmail: String
        let fromName: String?
        let toEmail: String?
        let subject: String?
        let receivedAt: Date
        let kind: String
        var label: String?
        var isRead: Bool
        let contactId: Int?
        let contactName: String?
        let company: String?
        var contactStatus: String?
        let campaignId: Int?
        let campaignName: String?
        let blocked: Blocked?
        let gmailUrl: String?

        var sender: String { contactName?.filled ?? fromName?.filled ?? fromEmail }
    }

    struct ThreadItem: Decodable, Identifiable {
        let key: String
        let direction: String
        let at: String
        let subject: String?
        let text: String
        let html: String?
        let step: Int?
        let current: Bool

        var id: String { key }
        var date: Date? { ISODate.parse(at) }
        var isOutgoing: Bool { direction == "out" }
    }

    var message: Message
    let thread: [ThreadItem]
    let canReply: Bool
    let replyNote: String?
    let followUp: LeadFollowUp?
}

struct LeadFollowUp: Decodable {
    let nextStep: Int
    let totalSteps: Int
    /// Već ispisan, u zoni kampanje
    let nextSendAt: String?
    let minDate: String
    let canSchedule: Bool
    let note: String?
}

// MARK: Zadaci

struct TasksData: Decodable {
    var open: [TaskItem]
    var done: [TaskItem]
    let team: [Person]
    let today: String
    var digest: Bool
}

// MARK: Kampanje

struct CampaignsData: Decodable {
    struct Item: Decodable, Identifiable, Hashable {
        let id: Int
        let name: String
        let status: String
        let trackOpens: Bool
        let createdAt: Date
        let leads: Int
        let replied: Int
        let sent: Int
        let opened: Int
        let bounced: Int
    }

    let campaigns: [Item]
}

struct CampaignOverviewData: Decodable {
    struct Forecast: Decodable {
        struct Item: Decodable, Hashable {
            let at: Date
            let leadId: Int
            let email: String
            let name: String?
            let step: Int
            let accountEmail: String
        }

        let items: [Item]
        let note: String?
    }

    struct Email: Decodable {
        let step: Int?
        let variant: Int?
        let accountId: Int?
        let opened: Bool
        let clicked: Bool
        let replied: Bool
        let bounced: Bool
        let sentAt: Date?
    }

    struct Step: Decodable, Hashable {
        let position: Int
        let variants: Int
    }

    struct Reply: Decodable, Identifiable {
        let id: Int
        let fromEmail: String
        let fromName: String?
        let subject: String?
        let snippet: String?
        let kind: String
        let receivedAt: Date
    }

    struct Overview: Decodable {
        let timeZone: String
        let trackOpens: Bool
        let trackClicks: Bool
        let forecast: Forecast?
        let totalLeads: Int
        let contactedLeads: Int
        let repliedLeads: Int
        let emails: [Email]
        let steps: [Step]
        let replies: [Reply]
        let leadCounts: [StatusCount]
        let accounts: [Mailbox]
    }

    let id: Int
    let name: String
    let status: String
    /// Kad kampanja čeka otvaranje vremena za slanje
    let window: String?
    let overview: Overview
}

struct TemplateName: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
    let subject: String
}

struct SequenceData: Decodable {
    struct Step: Decodable {
        let delayDays: Int
        let sameThread: Bool
        let variants: [Variant]
    }

    struct Variant: Decodable {
        let subject: String
        let body: String
    }

    struct Sequence: Decodable {
        let steps: [Step]
        let placeholders: [Placeholder]
        let sampleEmail: String?
        let accounts: [Mailbox]
        let textOnly: Bool
        let templates: [TemplateName]
        /// Polja koja rade i u običnom mejlu
        let templatePlaceholders: [Placeholder]
    }

    let id: Int
    let name: String
    let status: String
    let sequence: Sequence
}

struct LeadsPage: PageResponse {
    struct Lead: Decodable, Identifiable, Hashable {
        let id: Int
        let email: String
        let status: String
        let nextStep: Int
        let nextSendAt: Date?
        let lastSentAt: Date?
        let repliedAt: Date?
        let lastError: String?
        let contactId: Int?
        let name: String?
        let company: String?
        let account: String?
        let firstName: String?
        let gender: String?
        let vocative: String?
        let sendFrom: String?
        let sendUntil: String?
        let sendAnyDay: Bool
        let salutation: String
        let hasTerm: Bool
        let termLabel: String?
    }

    struct Leads: Decodable {
        let items: [Lead]
        let total: Int
        let counts: [StatusCount]
        let stepCount: Int
        let page: Int
        let pageCount: Int
        let today: String
        let timezone: String
        let sendDays: [Int]
        let windowStart: Int
        let windowEnd: Int
    }

    let leads: Leads

    var items: [Lead] { leads.items }
    var page: Int { leads.page }
    var pageCount: Int { leads.pageCount }
}

struct CampaignSettingsData: Decodable {
    struct Campaign: Decodable {
        let id: Int
        let name: String
        let timezone: String
        let sendDays: [Int]
        let windowStart: Int
        let windowEnd: Int
        let dailyLimit: Int
        let newLeadsDailyLimit: Int?
        let stopOnReply: Bool
        let stopOnAutoReply: Bool
        let trackOpens: Bool
        let trackClicks: Bool
        let unsubscribeLink: Bool
        let textOnly: Bool
    }

    struct Account: Decodable, Identifiable, Hashable {
        let id: Int
        let email: String
        let provider: String
        let status: String
        let dailyLimit: Int
        let canRead: Bool
    }

    struct Settings: Decodable {
        let campaign: Campaign
        let accounts: [Account]
        let selectedAccountIds: [Int]
        let timezones: [String]
    }

    let settings: Settings
}

// MARK: Email nalozi

struct AccountsData: Decodable {
    struct Account: Decodable, Identifiable {
        struct SMTP: Decodable {
            let host: String?
            let port: Int?
            let secure: Bool?
            let user: String?
            let imapHost: String?
            let imapPort: Int?
            let imapSecure: Bool?
            let imapUser: String?
        }

        let id: Int
        let email: String
        let fromName: String?
        let provider: String
        let status: String
        let lastError: String?
        let dailyLimit: Int
        let effectiveLimit: Int
        let minIntervalMinutes: Int
        let maxIntervalMinutes: Int
        let rampUp: Bool
        let rampStart: Int
        let rampStep: Int
        let signature: String?
        let sentToday: Int
        let canRead: Bool
        let lastSyncOkAt: Date?
        let pausedUntil: Date?
        let lastSyncError: String?
        let smtp: SMTP?
    }

    struct BlockedEntry: Decodable, Identifiable {
        let id: Int
        let value: String
        let reason: String
        let createdAt: Date
    }

    struct Preset: Decodable, Identifiable, Hashable {
        let id: String
        let label: String
        let smtpHost: String
        let smtpPort: Int
        let smtpSecure: Bool
        let imapHost: String
        let imapPort: Int
        let imapSecure: Bool
        let hint: String?
    }

    let accounts: [Account]
    let blocklist: [BlockedEntry]
    let blockedTotal: Int
    let presets: [Preset]
}

// MARK: Analitika

struct LabelCount: Decodable, Hashable {
    let label: String
    let count: Int
}

struct UserStats: Decodable {
    struct Recent: Decodable, Identifiable {
        let id: Int
        let type: String?
        let notes: String?
        let createdAt: Date
        let contactId: Int?
        let contactName: String?
        let company: String?
    }

    let assignedTotal: Int
    let contactedCount: Int
    let sentEmails: Int
    let followUpsSent: Int
    let manualLogs: Int
    let last30Days: Int
    let byType: [LabelCount]
    let byStatus: [LabelCount]
    let byCategory: [LabelCount]
    let recent: [Recent]
}

struct TeamRow: Decodable, Identifiable, Hashable {
    let userId: Int
    let name: String
    let role: String?
    let assigned: Int
    let contacted: Int
    let sent: Int
    let followUpsSent: Int
    let replied: Int
    let lastActivity: Date?

    var id: Int { userId }
}

struct OutreachRow: Decodable, Identifiable {
    let key: String
    let name: String
    let href: String?
    let sent: Int
    let contacts: Int
    let replied: Int
    let bounced: Int
    let opened: Int?

    var id: String { key }
}

struct Analytics: Decodable {
    let stats: UserStats?
    let team: [TeamRow]?
    let byCategory: [LabelCount]?
    let templates: [OutreachRow]?
    let campaigns: [OutreachRow]?
}

struct HomeData: Decodable {
    struct Tile: Decodable, Hashable {
        let label: String
        let value: Int
    }

    let stats: UserStats?
    let tiles: [Tile]?
    let team: [TeamRow]?
}

// MARK: Administracija

struct UsersData: Decodable {
    struct User: Decodable, Identifiable, Hashable {
        let id: Int
        let email: String?
        let fullName: String?
        let role: Role?
        let createdAt: Date

        var name: String { fullName?.filled ?? email ?? "Korisnik #\(id)" }
    }

    let users: [User]
}

struct LabelsData: Decodable {
    struct Item: Decodable, Identifiable, Hashable {
        let value: String
        let label: String
        let color: String
        let count: Int

        var id: String { value }
    }

    let items: [Item]
    let editable: Bool
}

struct ProjectsData: Decodable {
    struct Item: Decodable, Identifiable, Hashable {
        let id: Int
        let slug: String
        let name: String
        let archived: Bool
        let assignments: Int
        let interactions: Int
        let emails: Int

        var isEmpty: Bool { assignments + interactions + emails == 0 }
    }

    let projects: [Item]
}

struct EmailSettings: Decodable {
    struct Template: Decodable, Identifiable, Hashable {
        let id: Int
        let name: String
        let subject: String
        let body: String
    }

    struct FollowUp: Decodable, Hashable {
        var followUpEnabled: Bool
        var followUpDays: Int
        var callReminderEnabled: Bool
        var callReminderDays: Int
    }

    let templates: [Template]
    let attachments: [Attachment]
    let ccOptions: [CopyOption]
    let followUpSettings: FollowUp
    let placeholders: [Placeholder]
}

struct AuditPage: PageResponse {
    struct Filter: Decodable, Hashable {
        let value: String
        let label: String
    }

    let entries: [AuditEntry]
    let filters: [Filter]
    let page: Int
    let pageCount: Int

    var items: [AuditEntry] { entries }
}

struct TrashPage: PageResponse {
    struct Item: Decodable, Identifiable, Hashable {
        let id: Int
        let name: String
        let detail: String?
        let deletedAt: Date
        let deletedBy: String?
        let duplicateId: Int?
    }

    let contacts: [Item]
    let total: Int
    let page: Int
    let pageCount: Int

    var items: [Item] { contacts }
}
