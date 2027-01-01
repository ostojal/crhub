import type { Role } from "@/lib/constants";

export type NavIcon =
  | "contacts"
  | "companies"
  | "emails"
  | "campaigns"
  | "inbox"
  | "tasks"
  | "analytics"
  | "accounts"
  | "users"
  | "templates"
  | "projects"
  | "categories"
  | "tags"
  | "history"
  | "trash";

export type NavLink = {
  href: string;
  label: string;
  description: string;
  icon: NavIcon;
  // Administracija ide u padajući meni "Podešavanja", da traka ne bude
  // pretrpana
  group?: "settings";
  // Stalno vidljiva u donjoj traci na telefonu; ostale su pod "Još"
  bottom?: boolean;
};

const EMAILS: NavLink = {
  href: "/mejlovi",
  label: "Mejlovi",
  description: "Poslati i zakazani mejlovi",
  icon: "emails",
  bottom: true,
};

const TASKS: NavLink = {
  href: "/zadaci",
  label: "Zadaci",
  description: "Šta treba uraditi i do kada",
  icon: "tasks",
  bottom: true,
};

const COMPANIES: NavLink = {
  href: "/firme",
  label: "Firme",
  description: "Partnerstva po fazama i njihova vrednost",
  icon: "companies",
};

const CAMPAIGNS: NavLink = {
  href: "/kampanje",
  label: "Kampanje",
  description: "Automatizovane kampanje sa follow up-ovima",
  icon: "campaigns",
};

const INBOX: NavLink = {
  href: "/inbox",
  label: "Inbox",
  description: "Odgovori sa svih naloga na jednom mestu",
  icon: "inbox",
  bottom: true,
};

export const NAV_LINKS: Record<Role, NavLink[]> = {
  admin: [
    {
      href: "/contacts",
      label: "Kontakti",
      description: "Svi kontakti, dodele i izmene",
      icon: "contacts",
      bottom: true,
    },
    COMPANIES,
    EMAILS,
    CAMPAIGNS,
    INBOX,
    TASKS,
    {
      href: "/analitika",
      label: "Analitika",
      description: "Kontaktiranja, šabloni i kampanje",
      icon: "analytics",
    },
    {
      href: "/kampanje/nalozi",
      label: "Email nalozi",
      description: "Gmail i SMTP nalozi za slanje kampanja",
      icon: "accounts",
      group: "settings",
    },
    {
      href: "/admin/users",
      label: "Korisnici",
      description: "Uloge i pristup članova tima",
      icon: "users",
      group: "settings",
    },
    {
      href: "/admin/mejlovi",
      label: "Mejl šabloni",
      description: "Šabloni, prilozi i CC/BCC adrese",
      icon: "templates",
      group: "settings",
    },
    {
      href: "/admin/projekti",
      label: "Projekti",
      description: "Odvojeni projekti i njihova istorija",
      icon: "projects",
      group: "settings",
    },
    {
      href: "/admin/kategorije",
      label: "Kategorije",
      description: "Kategorije kontakata i njihove boje",
      icon: "categories",
      group: "settings",
    },
    {
      href: "/admin/oznake",
      label: "Oznake interesovanja",
      description: "Oznake koje se dodeljuju kontaktima na projektu",
      icon: "tags",
      group: "settings",
    },
    {
      href: "/admin/istorija",
      label: "Istorija izmena",
      description: "Ko je šta promenio i kada",
      icon: "history",
      group: "settings",
    },
    {
      href: "/admin/korpa",
      label: "Korpa",
      description: "Obrisani kontakti, vraćanje i trajno brisanje",
      icon: "trash",
      group: "settings",
    },
  ],
  editor: [
    {
      href: "/contacts",
      label: "Kontakti",
      description: "Kontakti, dodele i slanje mejlova",
      icon: "contacts",
      bottom: true,
    },
    COMPANIES,
    EMAILS,
    CAMPAIGNS,
    INBOX,
    TASKS,
    {
      href: "/analitika",
      label: "Analitika",
      description: "Tvoja kontaktiranja i rad tima",
      icon: "analytics",
    },
  ],
  user: [
    {
      href: "/moji-kontakti",
      label: "Moji kontakti",
      description: "Kontakti dodeljeni tebi",
      icon: "contacts",
      bottom: true,
    },
    EMAILS,
    {
      ...INBOX,
      description: "Odgovori na tvoje mejlove",
    },
    TASKS,
    {
      href: "/analitika",
      label: "Analitika",
      description: "Tvoja kontaktiranja i ishodi",
      icon: "analytics",
    },
  ],
};
