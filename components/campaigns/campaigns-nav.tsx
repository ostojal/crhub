import { LinkPending } from "@/components/link-pending";
import { cn } from "@/lib/utils";
import Link from "next/link";

const TABS = [
  { href: "/kampanje", label: "Kampanje", key: "campaigns" },
  { href: "/inbox", label: "Inbox", key: "inbox" },
  { href: "/kampanje/nalozi", label: "Email nalozi", key: "accounts" },
] as const;

// Podnavigacija modula kampanja
export function CampaignsNav({
  active,
}: {
  active: (typeof TABS)[number]["key"];
}) {
  return (
    <nav
      aria-label="Kampanje"
      className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b px-4"
    >
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={cn(
            "-mb-px flex shrink-0 items-center border-b-2 px-3 py-2 text-sm transition-colors",
            tab.key === active
              ? "border-primary font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
          <LinkPending />
        </Link>
      ))}
    </nav>
  );
}
