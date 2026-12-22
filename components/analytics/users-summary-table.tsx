import { Button } from "@/components/ui/button";
import { MobileCard, MobileField } from "@/components/ui/mobile-list";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { UserSummaryRow } from "@/lib/analytics";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/dates";
import Link from "next/link";

export function UsersSummaryTable({ rows }: { rows: UserSummaryRow[] }) {
  return (
    <>
      <div className="space-y-3 md:hidden">
        {rows.length ? (
          rows.map((row) => (
            <MobileCard key={row.userId} className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-medium break-words">
                    {row.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {ROLE_LABELS[row.role]}
                  </span>
                </span>
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/analitika?user=${row.userId}`}>Detalji</Link>
                </Button>
              </div>
              <div className="border-t pt-2">
                <MobileField label="Dodeljeno">
                  <span className="tabular-nums">{row.assigned}</span>
                </MobileField>
                <MobileField label="Kontaktirano">
                  <span className="tabular-nums">{row.contacted}</span>
                </MobileField>
                <MobileField label="Poslato mejlova">
                  <span className="tabular-nums">{row.sent}</span>
                </MobileField>
                <MobileField label="Od toga follow up">
                  <span className="tabular-nums">{row.followUpsSent}</span>
                </MobileField>
                <MobileField label="Odgovorilo">
                  <span className="tabular-nums">{row.replied}</span>
                </MobileField>
                <MobileField label="Poslednja aktivnost">
                  {row.lastActivity ? formatDateTime(row.lastActivity) : "-"}
                </MobileField>
              </div>
            </MobileCard>
          ))
        ) : (
          <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            Još niko nema pristup aplikaciji.
          </div>
        )}
      </div>

      <div className="hidden overflow-hidden rounded-md border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">Korisnik</TableHead>
              <TableHead className="px-4 text-right">Dodeljeno</TableHead>
              <TableHead className="px-4 text-right">Kontaktirano</TableHead>
              <TableHead className="px-4 text-right">Mejlova</TableHead>
              <TableHead className="px-4 text-right">Follow up</TableHead>
              <TableHead className="px-4 text-right">Odgovorilo</TableHead>
              <TableHead className="px-4">Poslednja aktivnost</TableHead>
              <TableHead className="px-4 text-right">
                <span className="sr-only">Detalji</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((row) => (
                <TableRow key={row.userId}>
                  <TableCell className="px-4 font-medium whitespace-normal">
                    {row.name}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {ROLE_LABELS[row.role]}
                    </span>
                  </TableCell>
                  <TableCell className="px-4 text-right tabular-nums">
                    {row.assigned}
                  </TableCell>
                  <TableCell className="px-4 text-right tabular-nums">
                    {row.contacted}
                  </TableCell>
                  <TableCell className="px-4 text-right tabular-nums">
                    {row.sent}
                  </TableCell>
                  <TableCell className="px-4 text-right tabular-nums">
                    {row.followUpsSent}
                  </TableCell>
                  <TableCell className="px-4 text-right tabular-nums">
                    {row.replied}
                  </TableCell>
                  <TableCell className="px-4">
                    {row.lastActivity ? (
                      formatDateTime(row.lastActivity)
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="px-4 text-right">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/analitika?user=${row.userId}`}>
                        Detalji
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center">
                  Još niko nema pristup aplikaciji.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
