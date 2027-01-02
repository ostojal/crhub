export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// Ogledalo stvarne šeme (provereno kroz PostgREST OpenAPI):
// - svi id-jevi su bigint (number), ne uuid
// - communication_status je Postgres enum
// - tekstualne kolone imaju default '' i nullable su, pa "prazno" može
//   biti i '' i null
export type CommunicationStatus =
  | "Nije kontaktiran"
  | "Poslato"
  | "Poslati follow up"
  | "Poslat follow up"
  | "Neuspelo"
  | "Dobijen odgovor"
  | "Na čekanju"
  | "Prihvaćeno"
  | "Odbijeno";

// Tabele za mejlove (db/emails.sql) — status je text sa CHECK ograničenjem,
// ne Postgres enum
export type EmailStatus =
  "scheduled" | "sending" | "sent" | "failed" | "cancelled";

// --- Kampanje (db/campaigns.sql) ---
// Tabele za kampanje su opisane kraće: Insert traži samo kolone bez
// podrazumevane vrednosti u bazi, sve ostalo je opciono.
type Rel<Name extends string, Column extends string, Target extends string> = {
  foreignKeyName: Name;
  columns: [Column];
  isOneToOne: false;
  referencedRelation: Target;
  referencedColumns: ["id"];
};

type TableDef<
  Row extends Record<string, unknown>,
  Required extends keyof Row,
  Relationships extends Rel<string, string, string>[] = [],
> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Omit<Row, Required>>;
  Update: Partial<Row>;
  Relationships: Relationships;
};

export type EmailAccountRow = {
  id: number;
  email: string;
  from_name: string | null;
  provider: "gmail" | "smtp";
  refresh_token_enc: string | null;
  google_scopes: string | null;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: boolean | null;
  smtp_user: string | null;
  smtp_pass_enc: string | null;
  imap_host: string | null;
  imap_port: number | null;
  imap_secure: boolean | null;
  imap_user: string | null;
  imap_pass_enc: string | null;
  daily_limit: number;
  min_interval_minutes: number;
  max_interval_minutes: number | null;
  ramp_up: boolean;
  ramp_start: number;
  ramp_step: number;
  ramp_started_at: string | null;
  signature: string | null;
  status: "active" | "paused" | "broken";
  last_error: string | null;
  last_sent_at: string | null;
  next_available_at: string;
  imap_uidvalidity: number | null;
  imap_last_uid: number | null;
  // Poslednji pokušaj čitanja i poslednje uspešno čitanje: posle prekida se
  // čita od uspešnog
  last_synced_at: string | null;
  last_sync_ok_at: string | null;
  last_sync_error: string | null;
  rate_limit_hits: number;
  rate_limited_until: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
};

// Isti oblik imaju contact_categories i interest_tags
export type LabelRow = {
  value: string;
  label: string;
  color: string;
  position: number;
  created_at: string;
};

export type CampaignStatus = "draft" | "active" | "paused" | "completed";

export type CampaignRow = {
  id: number;
  project_id: number;
  name: string;
  status: CampaignStatus;
  timezone: string;
  send_days: number[];
  window_start: number;
  window_end: number;
  daily_limit: number;
  new_leads_daily_limit: number | null;
  stop_on_reply: boolean;
  stop_on_auto_reply: boolean;
  track_opens: boolean;
  track_clicks: boolean;
  unsubscribe_link: boolean;
  text_only: boolean;
  created_by: number | null;
  started_at: string | null;
  created_at: string;
  updated_at: string;
};

export type StepVariant = { subject: string; body: string };

export type CampaignStepRow = {
  id: number;
  campaign_id: number;
  position: number;
  delay_days: number;
  same_thread: boolean;
  variants: StepVariant[];
  created_at: string;
  updated_at: string;
};

export type LeadStatus =
  | "active"
  | "paused"
  | "completed"
  | "replied"
  | "bounced"
  | "unsubscribed"
  | "error";

export type CampaignLeadRow = {
  id: number;
  campaign_id: number;
  contact_id: number;
  email: string;
  status: LeadStatus;
  next_step: number;
  next_send_at: string;
  account_id: number | null;
  last_sent_at: string | null;
  replied_at: string | null;
  attempts: number;
  last_error: string | null;
  custom_fields: Record<string, string>;
  // Krug niza; "Kreni ispočetka" ga povećava
  round: number;
  // Termin koji je korisnik izabrao za sledeći mejl, "YYYY-MM-DD" u zoni
  // kampanje. Oba su null kad lead ide po rasporedu kampanje.
  send_from: string | null;
  send_until: string | null;
  // Termin važi i danima kada kampanja inače ne šalje
  send_any_day: boolean;
  created_at: string;
};

export type InboxKind = "reply" | "auto_reply" | "bounce";

export type InboxLabel =
  | "interested"
  | "not_interested"
  | "meeting"
  | "out_of_office"
  | "wrong_person"
  | "later";

export type InboxMessageRow = {
  id: number;
  account_id: number | null;
  user_id: number | null;
  project_id: number | null;
  campaign_id: number | null;
  campaign_lead_id: number | null;
  contact_id: number | null;
  email_id: number | null;
  provider_id: string;
  gmail_thread_id: string | null;
  message_id: string | null;
  in_reply_to: string | null;
  from_email: string;
  from_name: string | null;
  to_email: string | null;
  subject: string | null;
  snippet: string | null;
  body_text: string | null;
  body_html: string | null;
  kind: InboxKind;
  label: InboxLabel | null;
  is_read: boolean;
  received_at: string;
  created_at: string;
};

export type BlocklistRow = {
  id: number;
  value: string;
  reason: "manual" | "unsubscribe" | "bounce";
  created_by: string | null;
  created_at: string;
};

// --- db/2026-12-2-unapredjenja.sql ---

export type CompanyRow = {
  id: number;
  name: string;
  website: string | null;
  city: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type PartnershipStage =
  "potential" | "contacted" | "negotiation" | "won" | "lost";

export type Currency = "EUR" | "RSD";

export type PartnershipRow = {
  id: number;
  project_id: number;
  company_id: number;
  stage: PartnershipStage;
  value: number | null;
  currency: Currency;
  notes: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TaskRow = {
  id: number;
  project_id: number;
  contact_id: number | null;
  user_id: number;
  title: string;
  notes: string | null;
  // Datum bez vremena, "YYYY-MM-DD"
  due_date: string;
  done_at: string | null;
  created_by: number | null;
  created_at: string;
};

export type NotificationKind =
  "reply" | "bounce" | "account" | "gmail" | "send_failed" | "task";

export type NotificationRow = {
  id: number;
  user_id: number;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  dedupe_key: string | null;
  read_at: string | null;
  created_at: string;
};

// Uređaj na kom su uključena push obaveštenja (db/2026-12-3-push.sql)
export type PushSubscriptionRow = {
  id: number;
  user_id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at: string;
};

// iPhone na kom je instalirana aplikacija (ios/)
export type ApnsDeviceRow = {
  id: number;
  user_id: number;
  token: string;
  sandbox: boolean;
  created_at: string;
};

export type CronName = "emails" | "campaigns";

export type CronHeartbeatRow = {
  name: CronName;
  last_run_at: string;
  last_error: string | null;
};

export type AuditLogRow = {
  id: number;
  project_id: number | null;
  contact_id: number | null;
  company_id: number | null;
  actor: string;
  action: string;
  subject: string | null;
  details: { [key: string]: Json | undefined };
  created_at: string;
};

export interface Database {
  public: {
    Tables: {
      projects: {
        Row: {
          id: number;
          slug: string;
          name: string;
          archived: boolean;
          created_at: string;
        };
        Insert: {
          id?: number;
          slug: string;
          name: string;
          archived?: boolean;
          created_at?: string;
        };
        Update: {
          id?: number;
          slug?: string;
          name?: string;
          archived?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      users: {
        Row: {
          id: number;
          email: string | null;
          full_name: string | null;
          role: string | null;
          email_signature: string | null;
          daily_digest: boolean;
          last_digest_on: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          email?: string | null;
          full_name?: string | null;
          role?: string | null;
          email_signature?: string | null;
          daily_digest?: boolean;
          last_digest_on?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          email?: string | null;
          full_name?: string | null;
          role?: string | null;
          email_signature?: string | null;
          daily_digest?: boolean;
          last_digest_on?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      // Globalna podešavanja, logički jedan red (db/follow-up.sql)
      app_settings: {
        Row: {
          id: boolean;
          follow_up_enabled: boolean;
          follow_up_days: number;
          call_reminder_enabled: boolean;
          call_reminder_days: number;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: boolean;
          follow_up_enabled?: boolean;
          follow_up_days?: number;
          call_reminder_enabled?: boolean;
          call_reminder_days?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: boolean;
          follow_up_enabled?: boolean;
          follow_up_days?: number;
          call_reminder_enabled?: boolean;
          call_reminder_days?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      contacts: {
        Row: {
          id: number;
          company: string | null;
          first_name: string | null;
          last_name: string | null;
          job_title: string | null;
          email: string | null;
          phone: string | null;
          mobile_phone: string | null;
          city: string | null;
          category: string | null;
          notes: string | null;
          gender: string | null;
          vocative: string | null;
          // Održava ga okidač u bazi, po nazivu u koloni company
          company_id: number | null;
          // U korpi
          deleted_at: string | null;
          deleted_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          company?: string | null;
          first_name?: string | null;
          last_name?: string | null;
          job_title?: string | null;
          email?: string | null;
          phone?: string | null;
          mobile_phone?: string | null;
          city?: string | null;
          category?: string | null;
          notes?: string | null;
          gender?: string | null;
          vocative?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          company?: string | null;
          first_name?: string | null;
          last_name?: string | null;
          job_title?: string | null;
          email?: string | null;
          phone?: string | null;
          mobile_phone?: string | null;
          city?: string | null;
          category?: string | null;
          notes?: string | null;
          gender?: string | null;
          vocative?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          Rel<"contacts_company_id_fkey", "company_id", "companies">,
        ];
      };
      assignments: {
        Row: {
          id: number;
          project_id: number;
          contact_id: number | null;
          user_id: number | null;
          assigned_at: string;
          assigned_by: string | null;
        };
        Insert: {
          id?: number;
          project_id: number;
          contact_id?: number | null;
          user_id?: number | null;
          assigned_at?: string;
          assigned_by?: string | null;
        };
        Update: {
          id?: number;
          project_id?: number;
          contact_id?: number | null;
          user_id?: number | null;
          assigned_at?: string;
          assigned_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "assignments_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignments_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      interactions: {
        Row: {
          id: number;
          project_id: number;
          contact_id: number | null;
          user_id: number | null;
          type: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          project_id: number;
          contact_id?: number | null;
          user_id?: number | null;
          type?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          project_id?: number;
          contact_id?: number | null;
          user_id?: number | null;
          type?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "interactions_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interactions_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interactions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      contact_status: {
        Row: {
          id: number;
          project_id: number;
          contact_id: number | null;
          communication_status: CommunicationStatus | null;
          interest_tag: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: number;
          project_id: number;
          contact_id?: number | null;
          communication_status?: CommunicationStatus | null;
          interest_tag?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: number;
          project_id?: number;
          contact_id?: number | null;
          communication_status?: CommunicationStatus | null;
          interest_tag?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "contact_status_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contact_status_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id"];
          },
        ];
      };
      google_tokens: {
        Row: {
          id: number;
          user_id: number;
          google_email: string;
          refresh_token_enc: string;
          status: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          user_id: number;
          google_email: string;
          refresh_token_enc: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: number;
          user_id?: number;
          google_email?: string;
          refresh_token_enc?: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "google_tokens_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      email_templates: {
        Row: {
          id: number;
          project_id: number;
          name: string;
          subject: string;
          body: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          project_id: number;
          name: string;
          subject: string;
          body: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: number;
          project_id?: number;
          name?: string;
          subject?: string;
          body?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_templates_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      email_images: {
        Row: {
          hash: string;
          mime_type: string;
          data: string;
          created_at: string;
        };
        Insert: {
          hash: string;
          mime_type: string;
          data: string;
          created_at?: string;
        };
        Update: {
          hash?: string;
          mime_type?: string;
          data?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      attachment_templates: {
        Row: {
          id: number;
          project_id: number;
          name: string;
          storage_path: string;
          mime_type: string;
          size_bytes: number;
          created_at: string;
        };
        Insert: {
          id?: number;
          project_id: number;
          name: string;
          storage_path: string;
          mime_type: string;
          size_bytes: number;
          created_at?: string;
        };
        Update: {
          id?: number;
          project_id?: number;
          name?: string;
          storage_path?: string;
          mime_type?: string;
          size_bytes?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attachment_templates_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      cc_bcc_options: {
        Row: {
          id: number;
          email: string;
          label: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          email: string;
          label?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          email?: string;
          label?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      emails: {
        Row: {
          id: number;
          project_id: number;
          contact_id: number | null;
          user_id: number;
          to_email: string;
          cc: string[];
          bcc: string[];
          subject: string;
          body: string;
          attachment_ids: number[];
          status: EmailStatus;
          scheduled_at: string;
          claimed_at: string | null;
          sent_at: string | null;
          gmail_message_id: string | null;
          gmail_thread_id: string | null;
          reply_to_email_id: number | null;
          error: string | null;
          campaign_id: number | null;
          campaign_lead_id: number | null;
          campaign_step: number | null;
          step_variant: number | null;
          campaign_round: number;
          template_id: number | null;
          attempts: number;
          account_id: number | null;
          message_id: string | null;
          tracking_token: string | null;
          opened_at: string | null;
          open_count: number;
          clicked_at: string | null;
          click_count: number;
          replied_at: string | null;
          bounced_at: string | null;
          reply_checked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          project_id: number;
          contact_id?: number | null;
          user_id: number;
          to_email: string;
          cc?: string[];
          bcc?: string[];
          subject: string;
          body: string;
          attachment_ids?: number[];
          status?: EmailStatus;
          scheduled_at?: string;
          claimed_at?: string | null;
          sent_at?: string | null;
          gmail_message_id?: string | null;
          gmail_thread_id?: string | null;
          reply_to_email_id?: number | null;
          error?: string | null;
          campaign_id?: number | null;
          campaign_lead_id?: number | null;
          campaign_step?: number | null;
          step_variant?: number | null;
          campaign_round?: number;
          template_id?: number | null;
          attempts?: number;
          account_id?: number | null;
          message_id?: string | null;
          tracking_token?: string | null;
          opened_at?: string | null;
          open_count?: number;
          clicked_at?: string | null;
          click_count?: number;
          replied_at?: string | null;
          bounced_at?: string | null;
          reply_checked_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          project_id?: number;
          contact_id?: number | null;
          user_id?: number;
          to_email?: string;
          cc?: string[];
          bcc?: string[];
          subject?: string;
          body?: string;
          attachment_ids?: number[];
          status?: EmailStatus;
          scheduled_at?: string;
          claimed_at?: string | null;
          sent_at?: string | null;
          gmail_message_id?: string | null;
          gmail_thread_id?: string | null;
          reply_to_email_id?: number | null;
          error?: string | null;
          campaign_id?: number | null;
          campaign_lead_id?: number | null;
          campaign_step?: number | null;
          step_variant?: number | null;
          campaign_round?: number;
          template_id?: number | null;
          attempts?: number;
          account_id?: number | null;
          message_id?: string | null;
          tracking_token?: string | null;
          opened_at?: string | null;
          open_count?: number;
          clicked_at?: string | null;
          click_count?: number;
          replied_at?: string | null;
          bounced_at?: string | null;
          reply_checked_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "emails_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "emails_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "emails_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          Rel<"emails_template_id_fkey", "template_id", "email_templates">,
          {
            foreignKeyName: "emails_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "emails_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "email_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "emails_campaign_lead_id_fkey";
            columns: ["campaign_lead_id"];
            isOneToOne: false;
            referencedRelation: "campaign_leads";
            referencedColumns: ["id"];
          },
        ];
      };
      email_accounts: TableDef<EmailAccountRow, "email" | "provider">;
      contact_categories: TableDef<LabelRow, "value" | "label">;
      interest_tags: TableDef<LabelRow, "value" | "label">;
      campaigns: TableDef<
        CampaignRow,
        "project_id" | "name",
        [Rel<"campaigns_project_id_fkey", "project_id", "projects">]
      >;
      campaign_steps: TableDef<
        CampaignStepRow,
        "campaign_id" | "position",
        [Rel<"campaign_steps_campaign_id_fkey", "campaign_id", "campaigns">]
      >;
      campaign_accounts: {
        Row: { campaign_id: number; account_id: number };
        Insert: { campaign_id: number; account_id: number };
        Update: { campaign_id?: number; account_id?: number };
        Relationships: [
          Rel<"campaign_accounts_campaign_id_fkey", "campaign_id", "campaigns">,
          Rel<
            "campaign_accounts_account_id_fkey",
            "account_id",
            "email_accounts"
          >,
        ];
      };
      campaign_leads: TableDef<
        CampaignLeadRow,
        "campaign_id" | "contact_id" | "email",
        [
          Rel<"campaign_leads_campaign_id_fkey", "campaign_id", "campaigns">,
          Rel<"campaign_leads_contact_id_fkey", "contact_id", "contacts">,
          Rel<"campaign_leads_account_id_fkey", "account_id", "email_accounts">,
        ]
      >;
      inbox_messages: TableDef<
        InboxMessageRow,
        "provider_id" | "from_email",
        [
          Rel<"inbox_messages_account_id_fkey", "account_id", "email_accounts">,
          Rel<"inbox_messages_campaign_id_fkey", "campaign_id", "campaigns">,
          Rel<
            "inbox_messages_campaign_lead_id_fkey",
            "campaign_lead_id",
            "campaign_leads"
          >,
          Rel<"inbox_messages_contact_id_fkey", "contact_id", "contacts">,
          Rel<"inbox_messages_email_id_fkey", "email_id", "emails">,
        ]
      >;
      email_blocklist: TableDef<BlocklistRow, "value">;
      companies: TableDef<CompanyRow, "name">;
      partnerships: TableDef<
        PartnershipRow,
        "project_id" | "company_id",
        [
          Rel<"partnerships_project_id_fkey", "project_id", "projects">,
          Rel<"partnerships_company_id_fkey", "company_id", "companies">,
        ]
      >;
      tasks: TableDef<
        TaskRow,
        "project_id" | "user_id" | "title" | "due_date",
        [
          Rel<"tasks_project_id_fkey", "project_id", "projects">,
          Rel<"tasks_contact_id_fkey", "contact_id", "contacts">,
          Rel<"tasks_user_id_fkey", "user_id", "users">,
        ]
      >;
      notifications: TableDef<
        NotificationRow,
        "user_id" | "kind" | "title",
        [Rel<"notifications_user_id_fkey", "user_id", "users">]
      >;
      push_subscriptions: TableDef<
        PushSubscriptionRow,
        "user_id" | "endpoint" | "p256dh" | "auth",
        [Rel<"push_subscriptions_user_id_fkey", "user_id", "users">]
      >;
      apns_devices: TableDef<
        ApnsDeviceRow,
        "user_id" | "token",
        [Rel<"apns_devices_user_id_fkey", "user_id", "users">]
      >;
      cron_heartbeats: TableDef<CronHeartbeatRow, "name">;
      audit_log: TableDef<
        AuditLogRow,
        "actor" | "action",
        [Rel<"audit_log_project_id_fkey", "project_id", "projects">]
      >;
    };
    Views: Record<string, never>;
    Functions: {
      merge_contacts: {
        Args: { p_keep: number; p_remove: number[]; p_actor: string };
        Returns: undefined;
      };
      merge_companies: {
        Args: { p_keep: number; p_remove: number[] };
        Returns: undefined;
      };
      rename_company: {
        Args: { p_id: number; p_name: string };
        Returns: undefined;
      };
    };
    Enums: {
      status: CommunicationStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
