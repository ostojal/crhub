import { signOut } from "@/auth";
import { ProjectSwitcher } from "@/components/project-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { disablePush } from "@/lib/actions/push";
import { APP_NAME, ROLE_LABELS } from "@/lib/constants";
import { getCurrentUser, getSession } from "@/lib/dal";
import { NAV_LINKS } from "@/lib/nav";
import { getActiveProject, getProjects } from "@/lib/projects";
import { isIosApp } from "@/lib/ios/app";
import { LogOutIcon } from "lucide-react";
import Link from "next/link";
import { FdLogo } from "./fd-logo";
import { BottomNav } from "./bottom-nav";
import { IosBridge } from "./ios/ios-bridge";
import { MainNav } from "./main-nav";
import { NotificationBell } from "./notifications/notification-bell";
import { NotificationsProvider } from "./notifications/notifications-provider";
import { QuickSearch } from "./quick-search";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

async function logOut() {
  "use server";
  await disablePush();
  await signOut({ redirectTo: "/login" });
}

export default async function Navbar() {
  const session = await getSession();

  if (!session?.user) return null;

  // Projekat ne zavisi od korisnika, pa njegov upit kreće istovremeno
  void getActiveProject();
  const user = await getCurrentUser();
  const links = user ? NAV_LINKS[user.role] : [];

  // Nalog na čekanju ne vidi nikakve podatke, pa mu ni projekat ništa ne znači
  const [projects, activeProject] = user
    ? await Promise.all([getProjects(), getActiveProject()])
    : [[], null];

  const { name, email, image } = session.user;
  const initial = (name ?? email ?? "?").charAt(0).toUpperCase();

  // Aplikacija za iPhone zaglavlje i traku crta sama
  if (user && (await isIosApp())) {
    return (
      <NotificationsProvider projectSlug={activeProject?.slug ?? null}>
        <IosBridge
          shell={{
            user: {
              name: name ?? email ?? "",
              email: email ?? "",
              image: image ?? null,
              role: ROLE_LABELS[user.role],
            },
            projects: projects.map(({ slug, name }) => ({ slug, name })),
            activeProject: activeProject?.slug ?? null,
            links,
          }}
          signOut={logOut}
        />
      </NotificationsProvider>
    );
  }

  const content = (
    <>
      <header className="sticky top-0 z-20 border-b border-foreground/10 bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <nav
          aria-label="Glavna navigacija"
          className="mx-auto flex h-14 max-w-[96rem] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4"
        >
          <div className="flex min-w-0 items-center gap-4">
            <Link
              href="/"
              aria-label={`${APP_NAME}, početna`}
              className="flex items-center justify-center gap-2 sm:gap-3"
            >
              <div className="grid size-10 place-items-center">
                <FdLogo width={64} height={64} />
              </div>

              <p className="hidden font-heading font-semibold whitespace-nowrap sm:block">
                {APP_NAME}
              </p>
            </Link>

            {links.length > 0 && <MainNav links={links} />}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {links.length > 0 && <QuickSearch links={links} />}

            <ProjectSwitcher
              projects={projects}
              activeSlug={activeProject?.slug ?? null}
            />

            {user && <NotificationBell />}

            <DropdownMenu>
              <DropdownMenuTrigger
                className="flex shrink-0 items-center gap-3 rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label="Meni naloga"
              >
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt={name ?? email ?? "User"}
                    width={32}
                    height={32}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-full border border-foreground/10"
                  />
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full border border-foreground/10 bg-foreground/5 text-xs font-medium text-foreground">
                    {initial}
                  </div>
                )}

                <span className="hidden max-w-40 truncate text-sm text-foreground/70 min-[96rem]:inline">
                  {name ?? email}
                </span>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-52">
                <p className="truncate px-2 pt-1.5 text-sm font-medium">
                  {name ?? email}
                </p>
                <div className="px-2 pb-1.5 text-xs text-muted-foreground">
                  {user ? ROLE_LABELS[user.role] : "Bez pristupa"}
                </div>

                <DropdownMenuItem asChild>
                  <ThemeToggle />
                </DropdownMenuItem>

                <DropdownMenuSeparator />

                <form action={logOut}>
                  <DropdownMenuItem asChild>
                    <Button
                      variant="ghost"
                      className="w-full justify-start"
                      type="submit"
                    >
                      <LogOutIcon />
                      <span>Odjavi se</span>
                    </Button>
                  </DropdownMenuItem>
                </form>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </nav>
      </header>
      {links.length > 0 && <BottomNav links={links} />}
    </>
  );

  // Nalog na čekanju nema obaveštenja, pa se za njega ni ne proveravaju
  if (!user) return content;

  return (
    <NotificationsProvider projectSlug={activeProject?.slug ?? null}>
      {content}
    </NotificationsProvider>
  );
}
