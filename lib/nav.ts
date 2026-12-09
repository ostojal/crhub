import type { Role } from "@/lib/constants";

export type NavLink = {
  href: string;
  label: string;
  description: string;
  // Administracija ide u padajući meni "Podešavanja", da traka ne bude
  // pretrpana
  group?: "settings";
};

export const NAV_LINKS: Record<Role, NavLink[]> = {
  admin: [
    {
      href: "/contacts",
      label: "Kontakti",
      description: "Svi kontakti, dodele i izmene",
    },
    {
      href: "/mejlovi",
      label: "Mejlovi",
      description: "Poslati i zakazani mejlovi",
    },
    {
      href: "/kampanje",
      label: "Kampanje",
      description: "Automatizovane kampanje sa follow up-ovima",
    },
    {
      href: "/inbox",
      label: "Inbox",
      description: "Odgovori sa svih naloga na jednom mestu",
    },
    {
      href: "/analitika",
      label: "Analitika",
      description: "Kontaktiranja po korisnicima",
    },
    {
      href: "/kampanje/nalozi",
      label: "Email nalozi",
      description: "Gmail i SMTP nalozi za slanje kampanja",
      group: "settings",
    },
    {
      href: "/admin/users",
      label: "Korisnici",
      description: "Uloge i pristup članova tima",
      group: "settings",
    },
    {
      href: "/admin/mejlovi",
      label: "Mejl šabloni",
      description: "Šabloni, prilozi i CC/BCC adrese",
      group: "settings",
    },
    {
      href: "/admin/projekti",
      label: "Projekti",
      description: "Odvojeni projekti i njihova istorija",
      group: "settings",
    },
    {
      href: "/admin/kategorije",
      label: "Kategorije",
      description: "Kategorije kontakata i njihove boje",
      group: "settings",
    },
  ],
  editor: [
    {
      href: "/contacts",
      label: "Kontakti",
      description: "Kontakti, dodele i slanje mejlova",
    },
    {
      href: "/mejlovi",
      label: "Mejlovi",
      description: "Poslati i zakazani mejlovi",
    },
    {
      href: "/kampanje",
      label: "Kampanje",
      description: "Automatizovane kampanje sa follow up-ovima",
    },
    {
      href: "/inbox",
      label: "Inbox",
      description: "Odgovori sa svih naloga na jednom mestu",
    },
    {
      href: "/analitika",
      label: "Analitika",
      description: "Tvoja kontaktiranja i rad tima",
    },
  ],
  user: [
    {
      href: "/moji-kontakti",
      label: "Moji kontakti",
      description: "Kontakti dodeljeni tebi",
    },
    {
      href: "/mejlovi",
      label: "Mejlovi",
      description: "Poslati i zakazani mejlovi",
    },
    {
      href: "/inbox",
      label: "Inbox",
      description: "Odgovori na tvoje mejlove",
    },
    {
      href: "/analitika",
      label: "Analitika",
      description: "Tvoja kontaktiranja i ishodi",
    },
  ],
};
