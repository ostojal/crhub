"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { markNotificationsRead } from "@/lib/actions/notifications";
import type { NotificationKind } from "@/lib/database.types";
import { formatRelative } from "@/lib/dates";
import type { NotificationsPayload } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  BellIcon,
  CalendarCheckIcon,
  MailWarningIcon,
  MailXIcon,
  ReplyIcon,
  TriangleAlertIcon,
  UnplugIcon,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const POLL_MS = 60_000;

const ICONS: Record<NotificationKind, typeof BellIcon> = {
  reply: ReplyIcon,
  bounce: MailXIcon,
  account: UnplugIcon,
  gmail: UnplugIcon,
  send_failed: MailWarningIcon,
  task: CalendarCheckIcon,
};

export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<NotificationsPayload | null>(null);

  const load = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (response.ok) setData((await response.json()) as NotificationsPayload);
    } catch {
      // Bez mreže ostaje poslednje poznato stanje; sledeći krug pokušava opet
    }
  }, []);

  useEffect(() => {
    // Prvi poziv ide posle iscrtavanja stranice, da je ne usporava
    const first = window.setTimeout(load, 300);
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [load, pathname]);

  const unread = data?.unread ?? 0;
  const alerts = data?.alerts ?? [];
  const count = unread + alerts.length;

  const markRead = (id?: number) => {
    setData((current) =>
      current
        ? {
            ...current,
            unread: id
              ? Math.max(
                  0,
                  current.unread -
                    (current.items.some((i) => i.id === id && !i.read) ? 1 : 0),
                )
              : 0,
            items: current.items.map((item) =>
              !id || item.id === id ? { ...item, read: true } : item,
            ),
          }
        : current,
    );
    void markNotificationsRead(id ? [id] : undefined);
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            count > 0 ? `Obaveštenja, novih: ${count}` : "Obaveštenja"
          }
        >
          <BellIcon />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white tabular-nums"
            >
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="max-h-[70svh] w-[min(22rem,calc(100vw-1rem))] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <span className="text-sm font-medium">Obaveštenja</span>
          {unread > 0 && (
            <Button variant="ghost" size="xs" onClick={() => markRead()}>
              Označi sve kao pročitano
            </Button>
          )}
        </div>

        {alerts.map((alert) => (
          <div
            key={alert.body}
            role="alert"
            className="mb-1 flex gap-2 rounded-lg bg-destructive/10 px-2 py-2 text-sm"
          >
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
            <span className="min-w-0">
              <span className="block font-medium">{alert.title}</span>
              <span className="block text-xs text-muted-foreground">
                {alert.body}
              </span>
            </span>
          </div>
        ))}

        {data === null ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            Učitavanje…
          </p>
        ) : data.items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            Nema obaveštenja. Ovde stižu novi odgovori, neisporučeni mejlovi i
            prekinuti nalozi.
          </p>
        ) : (
          data.items.map((item) => {
            const Icon = ICONS[item.kind] ?? BellIcon;
            return (
              <DropdownMenuItem
                key={item.id}
                className="items-start gap-2 py-2"
                onSelect={() => {
                  if (!item.read) markRead(item.id);
                  if (item.href) router.push(item.href);
                }}
              >
                <Icon className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block text-sm break-words",
                      !item.read && "font-semibold",
                    )}
                  >
                    {item.title}
                  </span>
                  {item.body && (
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {item.body}
                    </span>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {formatRelative(item.createdAt)}
                  </span>
                </span>
                {!item.read && (
                  <span
                    className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                    aria-label="Novo"
                  />
                )}
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
