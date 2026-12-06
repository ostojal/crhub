// Supabase (PostgREST) podrazumevano vraća najviše 1000 redova po upitu, bez
// obzira na .limit(). Za brojanja i liste koje moraju biti potpune (blok lista,
// dnevni limiti) čitamo stranicu po stranicu.

const PAGE = 1000;

type PageResult<T> = PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>;

// `build` mora svaki put da napravi nov upit sa stabilnim redosledom
// (npr. .order("id")), inače stranice mogu da se preklapaju.
export async function fetchAll<T>(
  build: (from: number, to: number) => PageResult<T>,
  max = 100_000,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await build(from, Math.min(from + PAGE, max) - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}
