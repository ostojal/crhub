import type { NotificationKind } from "@/lib/database.types";

export type ActionResult =
  { ok: true; message?: string } | { ok: false; error: string };

export type NotificationItem = {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  read: boolean;
  createdAt: string;
};

export type NotificationsPayload = {
  unread: number;
  // Nepročitane poruke u Inboxu aktivnog projekta (brojač na donjoj traci)
  inboxUnread: number;
  // Isto, za sve projekte — broj na ikonici aplikacije; null van nje
  badge: number | null;
  items: NotificationItem[];
  // Stanje sistema (samo za admina); ne može da se označi kao pročitano
  alerts: { title: string; body: string }[];
  // Push na ovom uređaju; null dok VAPID ključevi nisu podešeni
  push: { publicKey: string; enabled: boolean } | null;
};
