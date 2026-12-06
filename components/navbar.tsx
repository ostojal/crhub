import { signOut } from "@/auth";
import { ProjectSwitcher } from "@/components/project-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { APP_NAME, ROLE_LABELS } from "@/lib/constants";
import { getCurrentUser, getSession } from "@/lib/dal";
import { NAV_LINKS } from "@/lib/nav";
import { getActiveProject, getProjects } from "@/lib/projects";
import { ChevronDownIcon, LogOutIcon } from "lucide-react";
import Link from "next/link";
import { FdLogo } from "./fd-logo";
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
  const mainLinks = links.filter((link) => !link.group);
  const settingsLinks = links.filter((link) => link.group === "settings");

  // Nalog na čekanju ne vidi nikakve podatke, pa mu ni projekat ništa ne znači
  const [projects, activeProject] = user
    ? await Promise.all([getProjects(), getActiveProject()])
    : [[], null];

  const { name, email, image } = session.user;
  const initial = (name ?? email ?? "?").charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-10 border-b border-foreground/10 bg-background/80 py-2 backdrop-blur">
      <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center justify-center gap-4">
            <div className="grid size-10 place-items-center">
              <FdLogo width={64} height={64} />
            </div>

            <p className="font-heading font-semibold">{APP_NAME}</p>
          </Link>

          {links.length > 0 && (
            <div className="hidden items-center gap-1 sm:flex">
              {mainLinks.map((link) => (
                <Button key={link.href} variant="ghost" size="sm" asChild>
                  <Link href={link.href}>
                    {link.label}
                    <LinkPending />
                  </Link>
                </Button>
              ))}

              {settingsLinks.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      Podešavanja
                      <ChevronDownIcon data-icon="inline-end" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    {settingsLinks.map((link) => (
                      <DropdownMenuItem key={link.href} asChild>
                        <Link
                          href={link.href}
                          className="flex flex-col items-start gap-0.5"
                        >
                          <span className="flex items-center">
                            {link.label}
                            <LinkPending />
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {link.description}
                          </span>
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <ProjectSwitcher
            projects={projects}
            activeSlug={activeProject?.slug ?? null}
          />

          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-3">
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
