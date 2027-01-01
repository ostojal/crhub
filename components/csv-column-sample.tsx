import { isFullNameField, splitFullName } from "@/lib/person-name";

// Primer vrednosti ispod naziva kolone pri uvozu CSV-a. Za puno ime pokazuje
// kako će biti podeljeno, da se pogrešan redosled vidi pre uvoza.
export function CsvColumnSample({
  rows,
  index,
  target,
}: {
  rows: string[][];
  index: number;
  target: string | undefined;
}) {
  const values = rows
    .slice(0, 3)
    .map((row) => row[index])
    .filter(Boolean);
  const names =
    target && isFullNameField(target)
      ? values.map((value) => splitFullName(value, target))
      : [];
  const lines =
    names.length > 0
      ? [
          `Ime: ${names.map((n) => n.first_name || "–").join(" · ")}`,
          `Prezime: ${names.map((n) => n.last_name || "–").join(" · ")}`,
        ]
      : [values.join(" · ") || "prazno"];

  return lines.map((line) => (
    <span key={line} className="block truncate text-xs text-muted-foreground">
      {line}
    </span>
  ));
}
