// Pretraga leadova po mejlu: bez znakova koji u PostgREST filteru i LIKE izrazu
// imaju posebno značenje. Isti izraz koriste lista i "Izaberi sve".
export function leadSearchTerm(search: string): string {
  return search
    .trim()
    .toLowerCase()
    .replace(/[%_,()\\]/g, "");
}
