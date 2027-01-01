"use client";

import { CsvColumnSample } from "@/components/csv-column-sample";
import { Spinner } from "@/components/ui/spinner";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { importContacts } from "@/lib/actions/contacts";
import { parseCsv } from "@/lib/campaigns/csv";
import { NO_CATEGORY_LABEL, type ContactCategory } from "@/lib/constants";
import {
  CONTACT_IMPORT_CHUNK,
  CONTACT_IMPORT_FIELDS,
  MAX_CONTACT_IMPORT_ROWS,
  guessContactColumns,
  type ContactImportField,
  type ContactImportRow,
} from "@/lib/contacts/import-fields";
import {
  FULL_NAME_FIELDS,
  isFullNameField,
  isSameImportField,
  splitFullName,
  withFullNameColumn,
  type FullNameField,
} from "@/lib/person-name";
import { readCsvFile } from "@/lib/read-csv-file";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

const SKIP = "__skip";
const NO_CATEGORY = "__none";

type Target = ContactImportField | FullNameField | typeof SKIP;

export function ImportContactsDialog({
  categories,
  onClose,
}: {
  categories: ContactCategory[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [targets, setTargets] = useState<Target[]>([]);
  const [category, setCategory] = useState<string>(NO_CATEGORY);
  const [fillEmpty, setFillEmpty] = useState(false);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) =>
    hasHeader ? rows[0]?.[i] || `Kolona ${i + 1}` : `Kolona ${i + 1}`,
  );
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const mapped = new Set(targets.filter((t) => t !== SKIP));
  const hasIdentity =
    mapped.has("email") ||
    mapped.has("first_name") ||
    mapped.has("last_name") ||
    FULL_NAME_FIELDS.some((f) => mapped.has(f.key)) ||
    mapped.has("company");

  const assignDefaults = (parsed: string[][], header: boolean) => {
    const cols = Math.max(0, ...parsed.slice(0, 50).map((r) => r.length));
    const guessed = header ? guessContactColumns(parsed[0] ?? []) : [];
    let next: Target[] = Array.from(
      { length: cols },
      (_, i) => guessed[i] ?? SKIP,
    );
    if (header) {
      next = withFullNameColumn(next, parsed[0] ?? [], parsed.slice(1), SKIP);
    }

    // Kolona u kojoj su vrednosti mejlovi, i kad se zaglavlje ne prepozna
    if (!next.includes("email")) {
      const sample = (header ? parsed.slice(1) : parsed).slice(0, 20);
      for (let col = 0; col < cols; col += 1) {
        if (next[col] !== SKIP) continue;
        const hits = sample.filter((r) => /@/.test(r[col] ?? "")).length;
        if (hits >= Math.max(1, Math.floor(sample.length / 2))) {
          next[col] = "email";
          break;
        }
      }
    }
    setTargets(next);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Fajl je veći od 10 MB.");
      return;
    }
    const parsed = parseCsv(await readCsvFile(file));
    if (parsed.length === 0) {
      toast.error("Fajl je prazan.");
      return;
    }
    setFileName(file.name);
    setRows(parsed);
    setHasHeader(true);
    assignDefaults(parsed, true);
  };

  // Svako polje kontakta može da dobije samo jednu kolonu
  const setTarget = (index: number, value: Target) =>
    setTargets((current) =>
      current.map((t, i) => {
        if (i === index) return value;
        if (value !== SKIP && isSameImportField(t, value)) return SKIP;
        return t;
      }),
    );

  const buildRows = (): ContactImportRow[] =>
    dataRows
      .map((row) => {
        const contact: ContactImportRow = {};
        targets.forEach((target, i) => {
          const value = (row[i] ?? "").trim();
          if (target === SKIP || !value) return;
          if (!isFullNameField(target)) {
            contact[target] = value;
            return;
          }
          const name = splitFullName(value, target);
          if (name.first_name) contact.first_name = name.first_name;
          if (name.last_name) contact.last_name = name.last_name;
        });
        return contact;
      })
      .filter((contact) => Object.keys(contact).length > 0);

  const runImport = async () => {
    const all = buildRows();
    if (all.length === 0) {
      toast.error("Nijedan red nema podatke u izabranim kolonama.");
      return;
    }
    if (all.length > MAX_CONTACT_IMPORT_ROWS) {
      toast.error(
        `Najviše ${MAX_CONTACT_IMPORT_ROWS} redova po uvozu — podeli fajl.`,
      );
      return;
    }

    const sum = { created: 0, updated: 0, skipped: 0, invalid: 0 };
    const unknown = new Set<string>();
    setProgress({ done: 0, total: all.length });

    for (let i = 0; i < all.length; i += CONTACT_IMPORT_CHUNK) {
      const result = await importContacts(
        all.slice(i, i + CONTACT_IMPORT_CHUNK),
        {
          category: category === NO_CATEGORY ? null : category,
          fillEmpty,
        },
      );
      if (!result.ok) {
        toast.error(`${result.error} Uvezeno pre greške: ${sum.created}.`);
        setProgress(null);
        router.refresh();
        return;
      }
      sum.created += result.created;
      sum.updated += result.updated;
      sum.skipped += result.skipped;
      sum.invalid += result.invalid;
      result.unknownCategories.forEach((c) => unknown.add(c));
      setProgress({
        done: Math.min(i + CONTACT_IMPORT_CHUNK, all.length),
        total: all.length,
      });
    }

    const details = [
      sum.updated ? `dopunjeno postojećih: ${sum.updated}` : null,
      sum.skipped ? `preskočeno (već postoje): ${sum.skipped}` : null,
      sum.invalid
        ? `neispravnih redova (loš mejl ili bez imena, firme i mejla): ${sum.invalid}`
        : null,
    ].filter(Boolean);
    toast.success(
      `Dodato novih kontakata: ${sum.created}.${details.length ? ` ${details.join(", ")}.` : ""}`,
    );
    if (unknown.size > 0) {
      toast.warning(
        `Nepoznate kategorije (kontakti su upisani bez njih): ${[...unknown].slice(0, 5).join(", ")}${unknown.size > 5 ? "…" : ""}. Dodaj ih u Podešavanja → Kategorije pa uvezi ponovo sa „Dopuni prazna polja”.`,
        { duration: 12_000 },
      );
    }
    router.refresh();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !progress && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Uvoz kontakata iz CSV-a</DialogTitle>
          <DialogDescription>
            Izaberi fajl, pa za svaku kolonu odredi kom polju kontakta pripada.
            Kontakt koji već postoji (isti mejl, a bez mejla isto ime, prezime i
            firma) neće biti dupliran.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(e) => handleFile(e.target.files?.[0])}
            disabled={!!progress}
          />

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">
                  {fileName} · {dataRows.length} redova
                </span>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={hasHeader}
                    onCheckedChange={(v) => {
                      const header = v === true;
                      setHasHeader(header);
                      assignDefaults(rows, header);
                    }}
                  />
                  Prvi red je zaglavlje
                </label>
              </div>

              <div className="divide-y rounded-md border">
                {headers.map((header, i) => (
                  <div
                    key={i}
                    className="grid items-center gap-2 p-2 sm:grid-cols-[1fr_12rem]"
                  >
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{header}</span>
                      <CsvColumnSample
                        rows={dataRows}
                        index={i}
                        target={targets[i]}
                      />
                    </div>
                    <Select
                      value={targets[i] ?? SKIP}
                      onValueChange={(v) => setTarget(i, v as Target)}
                    >
                      <SelectTrigger
                        className="w-full"
                        aria-label={`Polje za kolonu ${header}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={SKIP}>Preskoči</SelectItem>
                        {FULL_NAME_FIELDS.map((f) => (
                          <SelectItem key={f.key} value={f.key}>
                            {f.label}
                          </SelectItem>
                        ))}
                        {CONTACT_IMPORT_FIELDS.map((f) => (
                          <SelectItem key={f.key} value={f.key}>
                            {f.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              {!hasIdentity && (
                <p className="text-sm text-destructive">
                  Izaberi bar jednu kolonu za ime, prezime, firmu ili mejl.
                </p>
              )}

              <div className="space-y-2">
                <Label htmlFor="import-category">
                  Kategorija za sve uvezene kontakte
                </Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger id="import-category" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_CATEGORY}>
                      {NO_CATEGORY_LABEL}
                    </SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {mapped.has("category") && (
                  <p className="text-xs text-muted-foreground">
                    Gde kolona „Kategorija” ima vrednost, važi ona.
                  </p>
                )}
              </div>

              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={fillEmpty}
                  onCheckedChange={(v) => setFillEmpty(v === true)}
                />
                <span>
                  Dopuni prazna polja kod kontakata koji već postoje (npr. dodaj
                  telefon koji fali). Popunjeni podaci se nikad ne menjaju.
                </span>
              </label>
            </>
          )}

          {progress && (
            <div className="space-y-1" aria-live="polite">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${(progress.done / progress.total) * 100}%`,
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {progress.done} / {progress.total}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!progress}>
            Otkaži
          </Button>
          <Button
            onClick={runImport}
            disabled={!!progress || rows.length === 0 || !hasIdentity}
          >
            {progress && <Spinner data-icon="inline-start" />}
            {progress ? "Uvoz…" : `Uvezi ${dataRows.length || ""}`.trim()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
