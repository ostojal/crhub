"use client";

import { ContactLink } from "@/components/contact-link";
import { Spinner } from "@/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { addBlocklistEntries } from "@/lib/actions/accounts";
import {
  checkEmailDomains,
  getContactEmails,
  type ContactEmailEntry,
} from "@/lib/actions/contact-tools";
import {
  MX_CHUNK,
  emailDomain,
  isDomain,
  suggestDomainFix,
} from "@/lib/contacts/email-tools";
import { normalizeEmail } from "@/lib/validate";
import { BanIcon, CopyIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ProgressBar, deleteContactIds, type Progress } from "./tool-helpers";

type DomainStatus = "ok" | "no_mail" | "not_found" | "unknown";

type GroupKey = "invalid" | "not_found" | "no_mail" | "typo" | "unknown";

const GROUPS: {
  key: GroupKey;
  title: string;
  description: string;
  // Sigurno loše adrese su podrazumevano izabrane za akcije
  defaultSelected: boolean;
}[] = [
  {
    key: "not_found",
    title: "Domen ne postoji",
    description: "Na ove adrese mejl sigurno ne može da stigne.",
    defaultSelected: true,
  },
  {
    key: "no_mail",
    title: "Domen ne prima poštu",
    description:
      "Domen postoji, ali nema mail server (nema MX zapis) ili izričito odbija poštu.",
    defaultSelected: true,
  },
  {
    key: "invalid",
    title: "Neispravan format adrese",
    description:
      "Polje nije jedna ispravna adresa — npr. dve adrese odvojene zarezom ili razmak u adresi. Proveri ih pre brisanja: među njima mogu biti i ispravne adrese.",
    defaultSelected: false,
  },
  {
    key: "typo",
    title: "Verovatna greška u kucanju",
    description:
      "Liči na poznat domen sa slovnom greškom. Bolje je ispraviti adresu u kontaktu nego ga brisati.",
    defaultSelected: false,
  },
  {
    key: "unknown",
    title: "Nije moglo da se proveri",
    description:
      "DNS nije odgovorio na vreme. To ne znači da je adresa loša — pokušaj ponovo.",
    defaultSelected: false,
  },
];

const PREVIEW_LIMIT = 100;

function groupOf(
  contact: ContactEmailEntry,
  statuses: Record<string, DomainStatus>,
): GroupKey | null {
  const domain = emailDomain(contact.email);
  if (!normalizeEmail(contact.email) || !domain || !isDomain(domain)) {
    return "invalid";
  }
  if (suggestDomainFix(domain)) return "typo";
  const status = statuses[domain];
  if (status === "not_found" || status === "no_mail" || status === "unknown") {
    return status;
  }
  return null;
}

export function MxCheckDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [contacts, setContacts] = useState<ContactEmailEntry[] | null>(null);
  const [statuses, setStatuses] = useState<Record<string, DomainStatus>>({});
  const [progress, setProgress] = useState<Progress | null>(null);
  const [progressLabel, setProgressLabel] = useState("");
  const [selected, setSelected] = useState<Set<GroupKey>>(
    () => new Set(GROUPS.filter((g) => g.defaultSelected).map((g) => g.key)),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);

  const busy = !!progress || blocking;

  const checkDomains = async (domains: string[]) => {
    setProgressLabel("Provereno domena:");
    setProgress({ done: 0, total: domains.length });
    for (let i = 0; i < domains.length; i += MX_CHUNK) {
      const chunk = domains.slice(i, i + MX_CHUNK);
      const result = await checkEmailDomains(chunk);
      if (!result.ok) {
        toast.error(result.error);
        break;
      }
      setStatuses((current) => ({ ...current, ...result.results }));
      setProgress({
        done: Math.min(i + MX_CHUNK, domains.length),
        total: domains.length,
      });
    }
    setProgress(null);
  };

  const run = async () => {
    setProgressLabel("Učitavanje kontakata…");
    setProgress({ done: 0, total: 0 });
    const result = await getContactEmails();
    if (!result.ok) {
      toast.error(result.error);
      setProgress(null);
      return;
    }
    setContacts(result.contacts);
    setStatuses({});

    const domains = [
      ...new Set(
        result.contacts
          .map((c) => emailDomain(c.email))
          .filter(
            (d): d is string => !!d && isDomain(d) && !suggestDomainFix(d),
          ),
      ),
    ];
    await checkDomains(domains);
  };

  const groups = useMemo(() => {
    const map = new Map<GroupKey, ContactEmailEntry[]>(
      GROUPS.map((g) => [g.key, []]),
    );
    for (const contact of contacts ?? []) {
      const key = groupOf(contact, statuses);
      if (key) map.get(key)!.push(contact);
    }
    return map;
  }, [contacts, statuses]);

  const domainCount = Object.keys(statuses).length;
  const selectedContacts = GROUPS.filter(
    (g) => selected.has(g.key) && g.key !== "unknown",
  ).flatMap((g) => groups.get(g.key) ?? []);
  const selectedEmails = [...new Set(selectedContacts.map((c) => c.email))];
  const unknownDomains = [
    ...new Set(
      (groups.get("unknown") ?? [])
        .map((c) => emailDomain(c.email))
        .filter((d): d is string => !!d),
    ),
  ];
  const problemCount = GROUPS.reduce(
    (sum, g) => sum + (groups.get(g.key)?.length ?? 0),
    0,
  );

  const toggle = (key: GroupKey, value: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });

  const copy = async () => {
    await navigator.clipboard.writeText(selectedEmails.join("\n"));
    toast.success(`Kopirano adresa: ${selectedEmails.length}.`);
  };

  const block = async () => {
    const valid = selectedEmails.filter((e) => normalizeEmail(e));
    if (valid.length === 0) {
      toast.error("Nema ispravnih adresa za blokiranje.");
      return;
    }
    setBlocking(true);
    let added = 0;
    for (let i = 0; i < valid.length; i += 1000) {
      const result = await addBlocklistEntries(
        valid.slice(i, i + 1000).join("\n"),
      );
      if (!result.ok) {
        toast.error(result.error);
        setBlocking(false);
        return;
      }
      added += Math.min(1000, valid.length - i);
    }
    setBlocking(false);
    toast.success(
      `Adresa na listi blokiranih: ${added}. Kampanje ih preskaču.`,
    );
  };

  const runDelete = async () => {
    setConfirmOpen(false);
    setProgressLabel("Obrisano:");
    const ids = selectedContacts.map((c) => c.id);
    const { deleted, error } = await deleteContactIds(ids, setProgress);
    setProgress(null);
    router.refresh();

    if (error) toast.error(`${error} Obrisano pre greške: ${deleted}.`);
    else toast.success(`Prebačeno u korpu: ${deleted}.`);

    const gone = new Set(ids.slice(0, deleted));
    setContacts((current) =>
      current ? current.filter((c) => !gone.has(c.id)) : current,
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Provera mejl domena</DialogTitle>
          <DialogDescription>
            Za svaki domen se u DNS-u proverava da li ima mail server (MX
            zapis). Hvata adrese sa nepostojećim ili ugašenim domenima i greške
            u kucanju, ali ne može da potvrdi da konkretno sanduče postoji — za
            to je potreban servis za verifikaciju.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {progress && (
            <ProgressBar progress={progress} label={progressLabel} />
          )}

          {contacts && !progress && (
            <p className="text-sm">
              Provereno {contacts.length} kontakata sa mejlom na {domainCount}{" "}
              domena.{" "}
              {problemCount === 0 ? (
                <strong>Nije pronađena nijedna problematična adresa.</strong>
              ) : (
                <>
                  Problematičnih adresa: <strong>{problemCount}</strong>.
                </>
              )}
            </p>
          )}

          {contacts &&
            GROUPS.map((group) => {
              const items = groups.get(group.key) ?? [];
              if (items.length === 0) return null;
              const selectable = group.key !== "unknown";
              return (
                <section key={group.key} className="rounded-md border">
                  <header className="flex items-start gap-2 border-b p-3">
                    {selectable && (
                      <Checkbox
                        className="mt-0.5"
                        checked={selected.has(group.key)}
                        onCheckedChange={(v) => toggle(group.key, v === true)}
                        disabled={busy}
                        aria-label={`Uključi grupu ${group.title}`}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {group.title}{" "}
                        <span className="text-muted-foreground tabular-nums">
                          ({items.length})
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {group.description}
                      </p>
                    </div>
                    {group.key === "unknown" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => checkDomains(unknownDomains)}
                      >
                        <RefreshCwIcon data-icon="inline-start" />
                        Proveri ponovo
                      </Button>
                    )}
                  </header>
                  <ul className="max-h-48 divide-y overflow-y-auto text-sm">
                    {items.slice(0, PREVIEW_LIMIT).map((c) => {
                      const fix =
                        group.key === "typo"
                          ? suggestDomainFix(emailDomain(c.email) ?? "")
                          : null;
                      return (
                        <li
                          key={c.id}
                          className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5"
                        >
                          <span className="font-mono text-xs break-all">
                            {c.email}
                            {fix && (
                              <span className="text-muted-foreground">
                                {" "}
                                → @{fix}?
                              </span>
                            )}
                          </span>
                          <ContactLink
                            contactId={c.id}
                            target="_blank"
                            className="truncate text-xs text-muted-foreground hover:underline"
                          >
                            {c.name || c.company || "Kontakt"}
                          </ContactLink>
                        </li>
                      );
                    })}
                    {items.length > PREVIEW_LIMIT && (
                      <li className="px-3 py-1.5 text-xs text-muted-foreground">
                        … i još {items.length - PREVIEW_LIMIT}
                      </li>
                    )}
                  </ul>
                </section>
              );
            })}
        </div>

        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Zatvori
          </Button>
          {!contacts ? (
            <Button onClick={run} disabled={busy}>
              {progress && <Spinner data-icon="inline-start" />}
              {progress ? "Proveravam…" : "Pokreni proveru"}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={run} disabled={busy}>
                <RefreshCwIcon data-icon="inline-start" />
                Ponovo
              </Button>
              {selectedContacts.length > 0 && (
                <>
                  <Button variant="outline" onClick={copy} disabled={busy}>
                    <CopyIcon data-icon="inline-start" />
                    Kopiraj ({selectedEmails.length})
                  </Button>
                  <Button variant="outline" onClick={block} disabled={busy}>
                    <BanIcon data-icon="inline-start" />
                    Blokiraj za kampanje
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => setConfirmOpen(true)}
                    disabled={busy}
                  >
                    <Trash2Icon data-icon="inline-start" />
                    Obriši ({selectedContacts.length})
                  </Button>
                </>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Obrisati {selectedContacts.length} kontakata?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Kontakti iz označenih grupa idu u korpu na svim projektima, a
              njihovi zakazani mejlovi se otkazuju. Iz korpe možeš da ih vratiš.
              Ako želiš samo da im se ne šalje mejl, izaberi „Blokiraj za
              kampanje”.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Odustani</AlertDialogCancel>
            <AlertDialogAction onClick={runDelete}>Obriši</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
