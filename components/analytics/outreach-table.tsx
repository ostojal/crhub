import { MobileCard, MobileField } from "@/components/ui/mobile-list";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { OutreachRow } from "@/lib/analytics";
import Link from "next/link";

// Ispod ovoliko kontakata procenat ne znači ništa (1 od 2 = 50%)
const MIN_FOR_PERCENT = 10;

function Share({ part, of }: { part: number; of: number }) {
  return (
    <span className="tabular-nums">
      {part}
      {of >= MIN_FOR_PERCENT && (
        <span className="ms-1.5 text-muted-foreground">
          {((part / of) * 100).toLocaleString("sr-Latn-RS", {
            maximumFractionDigits: 1,
          })}
          %
        </span>
      )}
    </span>
  );
}

function Name({ row }: { row: OutreachRow }) {
  if (!row.href) return <>{row.name}</>;
  return (
    <Link href={row.href} className="underline-offset-4 hover:underline">
      {row.name}
    </Link>
  );
}

export function OutreachTable({
  title,
  description,
  rows,
  empty,
}: {
  title: string;
  description?: string;
  rows: OutreachRow[];
  empty: string;
}) {
  const showOpened = rows.some((row) => row.opened !== null);

  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {description && (
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      )}

      {rows.length === 0 ? (
        <p className="mt-4 rounded-md border p-6 text-center text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <>
          <div className="mt-4 space-y-3 md:hidden">
            {rows.map((row) => (
              <MobileCard key={row.key} className="space-y-2">
                <p className="font-medium break-words">
                  <Name row={row} />
                </p>
                <div className="border-t pt-2">
                  <MobileField label="Odgovorilo">
                    <Share part={row.replied} of={row.contacts} />
                  </MobileField>
                  <MobileField label="Kontakata">
                    <span className="tabular-nums">{row.contacts}</span>
                  </MobileField>
                  <MobileField label="Poslato mejlova">
                    <span className="tabular-nums">{row.sent}</span>
                  </MobileField>
                  {row.opened !== null && (
                    <MobileField label="Otvorilo">
                      <Share part={row.opened} of={row.contacts} />
                    </MobileField>
                  )}
                  <MobileField label="Neisporučeno">
                    <Share part={row.bounced} of={row.contacts} />
                  </MobileField>
                </div>
              </MobileCard>
            ))}
          </div>

          <div className="mt-4 hidden overflow-hidden rounded-md border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">Naziv</TableHead>
                  <TableHead className="px-4 text-right">Poslato</TableHead>
                  <TableHead className="px-4 text-right">Kontakata</TableHead>
                  <TableHead className="px-4 text-right">Odgovorilo</TableHead>
                  {showOpened && (
                    <TableHead className="px-4 text-right">Otvorilo</TableHead>
                  )}
                  <TableHead className="px-4 text-right">
                    Neisporučeno
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="px-4 font-medium whitespace-normal">
                      <Name row={row} />
                    </TableCell>
                    <TableCell className="px-4 text-right tabular-nums">
                      {row.sent}
                    </TableCell>
                    <TableCell className="px-4 text-right tabular-nums">
                      {row.contacts}
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Share part={row.replied} of={row.contacts} />
                    </TableCell>
                    {showOpened && (
                      <TableCell className="px-4 text-right">
                        {row.opened === null ? (
                          <span className="text-muted-foreground">
                            ne prati se
                          </span>
                        ) : (
                          <Share part={row.opened} of={row.contacts} />
                        )}
                      </TableCell>
                    )}
                    <TableCell className="px-4 text-right">
                      <Share part={row.bounced} of={row.contacts} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}
