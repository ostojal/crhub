import { cn } from "@/lib/utils";

// Zaobljeni obojeni okvir oko statusa komunikacije. Boja nosi značenje:
// zeleno = poslato/prihvaćeno, narandžasto = traži akciju (follow up), žuto =
// na čekanju, sivo = nije kontaktiran, plavo = dobijen odgovor, crveno =
// odbijeno, puno crveno = mejl nije stigao. Prazan status → "Nije kontaktiran". Čista prezentaciona
// komponenta — radi i na serveru i na klijentu.
const STATUS_STYLES: Record<string, string> = {
  "Nije kontaktiran":
    "border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300",
  Poslato:
    "border-green-600/30 bg-green-500/10 text-green-700 dark:text-green-400",
  "Poslati follow up":
    "border-orange-600/35 bg-orange-500/15 text-orange-700 dark:text-orange-400",
  "Poslat follow up":
    "border-teal-600/30 bg-teal-500/10 text-teal-700 dark:text-teal-400",
  "Dobijen odgovor":
    "border-sky-600/30 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  "Na čekanju":
    "border-amber-600/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  Prihvaćeno:
    "border-emerald-600/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  Odbijeno: "border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-400",
  // Puna boja, da se ne pomeša sa "Odbijeno": mejl uopšte nije stigao
  Neuspelo:
    "border-rose-700 bg-rose-700 text-white dark:border-rose-500 dark:bg-rose-600",
  // Nije vrednost iz baze — vidi `pending` ispod
  Zakazano:
    "border-indigo-600/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400",
};

const FALLBACK_LABEL = "Nije kontaktiran";

// Zakazan mejl već pomera status na "Poslato" (lib/email/status.ts), da bi
// kontakt odmah izašao iz "nije kontaktiran" i bez ručnog upisa. Dok mejl
// stvarno ne ode, prikazuje se kao "Zakazano" — čim ode, piše "Poslato".
const PENDING_LABEL = "Zakazano";
const PENDING_OVER = new Set(["Poslato", "Poslat follow up"]);

export function StatusBadge({
  status,
  pending,
  className,
  children,
}: {
  status: string | null | undefined;
  // Kontakt ima mejl koji čeka slanje
  pending?: boolean;
  className?: string;
  // Dodatak unutar okvira (strelica kad se status menja klikom)
  children?: React.ReactNode;
}) {
  const label =
    pending && status && PENDING_OVER.has(status)
      ? PENDING_LABEL
      : status || FALLBACK_LABEL;
  const style = STATUS_STYLES[label] ?? STATUS_STYLES[FALLBACK_LABEL];

  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap normal-case",
        style,
        className,
      )}
    >
      {label}
      {children}
    </span>
  );
}
