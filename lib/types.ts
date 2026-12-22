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
  items: NotificationItem[];
  // Stanje sistema (samo za admina); ne može da se označi kao pročitano
  alerts: { title: string; body: string }[];
};
