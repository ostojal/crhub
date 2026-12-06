import { signOut } from "@/auth";
import { ProjectSwitcher } from "@/components/project-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { APP_NAME, ROLE_LABELS } from "@/lib/constants";
import { getCurrentUser, getSession } from "@/lib/dal";
import { NAV_LINKS } from "@/lib/nav";
import { getActiveProject, getProjects } from "@/lib/projects";
import { LogOutIcon } from "lucide-react";
import Link from "next/link";
import { FdLogo } from "./fd-logo";
import { MainNav } from "./main-nav";
import { QuickSearch } from "./quick-search";
import { LinkPending } from "./link-pending";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export default async function Navbar() {
  const session = await getSession();

  if (!session?.user) return null;

  const user = await getCurrentUser();
  const links = user ? NAV_LINKS[user.role] : [];

  // Nalog na čekanju ne vidi nikakve podatke, pa mu ni projekat ništa ne znači
  const [projects, activeProject] = user
    ? await Promise.all([getProjects(), getActiveProject()])
    : [[], null];

  const { name, email, image } = session.user;
  const initial = (name ?? email ?? "?").charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-10 border-b border-foreground/10 bg-background/80 py-2 backdrop-blur">
      <nav
        aria-label="Glavna navigacija"
        className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4"
      >
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center justify-center gap-4">
            <div className="grid size-10 place-items-center">
              <FdLogo width={64} height={64} />
            </div>

            <p className="font-heading font-semibold">{APP_NAME}</p>
          </Link>

          {links.length > 0 && <MainNav links={links} />}
        </div>

        <div className="flex items-center gap-3">
          {links.length > 0 && <QuickSearch links={links} />}

          <ProjectSwitcher
            projects={projects}
            activeSlug={activeProject?.slug ?? null}
          />

          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex items-center gap-3 rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              aria-label="Meni naloga i navigacija"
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

              <span className="hidden text-sm text-foreground/70 sm:inline">
                {name ?? email}
              </span>
            </DropdownMenuTrigger>

            <DropdownMenuContent className="w-min">
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                {user ? ROLE_LABELS[user.role] : "Bez pristupa"}
              </div>

              {links.length > 0 && (
                <div className="sm:hidden">
                  <DropdownMenuSeparator />
                  {links.map((link) => (
                    <DropdownMenuItem key={link.href} asChild>
                      <Button
                        variant="ghost"
                        className="w-full justify-start"
                        asChild
                      >
                        <Link
                          href={link.href}
                          className="flex w-full items-center"
                        >
                          <span>{link.label}</span>
                          <LinkPending />
                        </Link>
                      </Button>
                    </DropdownMenuItem>
                  ))}
                </div>
              )}

              <DropdownMenuItem asChild>
                <ThemeToggle />
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/login" });
                }}
              >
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
  );
}
