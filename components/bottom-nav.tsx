"use client";

import { activeHref } from "@/components/main-nav";
import { NavIcon } from "@/components/nav-icon";
import { useNotifications } from "@/components/notifications/notifications-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { NavLink } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { EllipsisIcon } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";

// Koliko se meni povuče nadole pre nego što se zatvori
const CLOSE_DRAG_PX = 80;

const TAB =
  "flex h-14 min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-1 text-[11px] leading-none font-medium outline-none select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const TAB_ON =
  "text-primary dark:text-foreground [&_svg]:fill-current/15 [&_svg]:stroke-[2.25]";

// Dodirnuta stavka se odmah označava, a prethodna gasi, i pre nego što se
// strana učita. Radi preko CSS-a: dok traje prelazak, u traci postoji
// [data-pending].
const TAB_LEAVING =
  "group-has-[[data-pending]]/tabs:not-has-[[data-pending]]:text-muted-foreground! group-has-[[data-pending]]/tabs:not-has-[[data-pending]]:[&_svg]:fill-none";
const TAB_ENTERING =
  "has-[[data-pending]]:text-primary dark:has-[[data-pending]]:text-foreground has-[[data-pending]]:[&_svg]:fill-current/15";

function PendingMark() {
  const { pending } = useLinkStatus();
  return pending ? <span data-pending hidden /> : null;
}

function TabIcon({
  badge = 0,
  children,
}: {
  badge?: number;
  children: React.ReactNode;
}) {
  return (
    <span className="relative transition-transform duration-150 in-active:scale-90 motion-reduce:transition-none">
      {children}
      {badge > 0 && (
        <span
          aria-hidden
          className="absolute -top-1.5 left-3.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-background"
        >
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </span>
  );
}

// Navigacija na telefonu i tabletu, po ugledu na traku u aplikacijama:
// najčešće stranice stalno pod palcem, a ostale u meniju koji klizi odozdo
export function BottomNav({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  const { data } = useNotifications();
  const [open, setOpen] = useState(false);
  const active = activeHref(pathname, links);

  const rest = links.filter((link) => !link.bottom);
  // Zbog jedne stranice nema svrhe otvarati meni — ona dobija svoje mesto
  const tabs = rest.length === 1 ? links : links.filter((link) => link.bottom);
  const menu = rest.length === 1 ? [] : rest;
  const inMenu = menu.some((link) => link.href === active);

  // Dodir na već otvorenu stranicu vraća na njen vrh
  const handleTabClick = (event: React.MouseEvent, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (pathname !== href || window.location.search) return;
    event.preventDefault();
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
  };

  return (
    <nav
      data-bottom-nav
      aria-label="Stranice"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-foreground/10 bg-background/85 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-xl backdrop-saturate-150 nav:hidden print:hidden"
    >
      <div className="group/tabs mx-auto flex max-w-lg px-1">
        {tabs.map((link) => {
          const isActive = link.href === active;
          const badge = link.icon === "inbox" ? (data?.inboxUnread ?? 0) : 0;
          return (
            <Link
              key={link.href}
              href={link.href}
              draggable={false}
              onClick={(event) => handleTabClick(event, link.href)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                TAB,
                isActive
                  ? [TAB_ON, TAB_LEAVING]
                  : ["text-muted-foreground", TAB_ENTERING],
              )}
            >
              <TabIcon badge={badge}>
                <NavIcon name={link.icon} className="size-6" />
              </TabIcon>
              <span className="max-w-full truncate px-0.5 py-px">
                {link.label.replace("Moji kontakti", "Kontakti")}
              </span>
              {badge > 0 && (
                <span className="sr-only">, nepročitanih: {badge}</span>
              )}
              <PendingMark />
            </Link>
          );
        })}

        {menu.length > 0 && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger
              className={cn(
                TAB,
                inMenu ? [TAB_ON, TAB_LEAVING] : "text-muted-foreground",
              )}
            >
              <TabIcon>
                <EllipsisIcon className="size-6" aria-hidden />
              </TabIcon>
              <span className="py-px">Još</span>
            </DialogTrigger>
            <MenuSheet
              links={menu}
              active={active}
              onClose={() => setOpen(false)}
            />
          </Dialog>
        )}
      </div>
    </nav>
  );
}

function MenuSheet({
  links,
  active,
  onClose,
}: {
  links: NavLink[];
  active: string | null;
  onClose: () => void;
}) {
  const startY = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);

  const endDrag = (event: React.PointerEvent) => {
    if (startY.current === null) return;
    const distance = event.clientY - startY.current;
    startY.current = null;
    setDragging(false);
    if (event.type === "pointerup" && distance > CLOSE_DRAG_PX) onClose();
    else setDrag(0);
  };

  const group = (title: string, items: NavLink[]) =>
    items.length > 0 && (
      <section>
        <h3 className="px-1 pb-2 text-xs font-medium text-muted-foreground">
          {title}
        </h3>
        <ul className="grid grid-cols-3 gap-2 min-[480px]:grid-cols-4">
          {items.map((link) => {
            const isActive = link.href === active;
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={onClose}
                  draggable={false}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-full min-h-20 touch-manipulation flex-col items-center justify-center gap-2 rounded-2xl bg-muted/60 px-1.5 py-3 text-center text-xs leading-tight font-medium transition-transform outline-none select-none [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transition-none",
                    isActive &&
                      "bg-primary/10 text-primary dark:bg-accent dark:text-foreground",
                  )}
                >
                  <NavIcon name={link.icon} className="size-6 shrink-0" />
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <DialogContent
      showCloseButton={false}
      style={{ translate: `-50% ${drag}px` }}
      className={cn(
        "top-auto bottom-0 max-h-[85dvh] max-w-full gap-4 rounded-b-none pt-0 pb-[calc(1rem+env(safe-area-inset-bottom))] duration-300 motion-reduce:animate-none sm:max-w-lg sm:gap-4 sm:px-4 sm:pt-0 sm:pb-[calc(1rem+env(safe-area-inset-bottom))] data-open:zoom-in-100 data-open:slide-in-from-bottom data-closed:duration-200 data-closed:zoom-out-100 data-closed:slide-out-to-bottom",
        !dragging && "transition-[translate]",
      )}
    >
      {/* Ručica: prevlačenjem nadole meni se zatvara */}
      <div
        className="-mx-4 cursor-grab touch-none px-5 pt-2.5 select-none"
        onPointerDown={(event) => {
          startY.current = event.clientY;
          setDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (startY.current === null) return;
          setDrag(Math.max(0, event.clientY - startY.current));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          aria-hidden
          className="mx-auto h-1.5 w-10 rounded-full bg-foreground/20"
        />
        <DialogTitle className="pt-3">Još stranica</DialogTitle>
      </div>
      <DialogDescription className="sr-only">
        Stranice koje nisu na donjoj traci
      </DialogDescription>
      {group(
        "Stranice",
        links.filter((link) => !link.group),
      )}
      {group(
        "Podešavanja",
        links.filter((link) => link.group === "settings"),
      )}
    </DialogContent>
  );
}
