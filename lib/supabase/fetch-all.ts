// Supabase (PostgREST) podrazumevano vraća najviše 1000 redova po upitu, bez
// obzira na .limit(). Za brojanja i liste koje moraju biti potpune (blok lista,
// dnevni limiti, podsetnici, analitika) čitamo stranicu po stranicu.

const PAGE = 1000;
// Prva stranica ide sama (najčešće je i jedina), a ostale po nekoliko odjednom
const PARALLEL = 4;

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
  const page = async (from: number): Promise<T[]> => {
    const { data, error } = await build(from, Math.min(from + PAGE, max) - 1);
    if (error) throw new Error(error.message);
    return data ?? [];
  };

  const rows = await page(0);
  let from = PAGE;
  let done = rows.length < PAGE;

  while (!done && from < max) {
    const starts: number[] = [];
    for (let i = 0; i < PARALLEL && from < max; i += 1, from += PAGE) {
      starts.push(from);
    }
    for (const part of await Promise.all(starts.map(page))) {
      for (const row of part) rows.push(row);
      if (part.length < PAGE) done = true;
    }
  }
  return rows;
}

// Duga lista id-jeva ne staje u adresu upita, pa se deli na delove
export function chunks<T>(items: T[], size = 300): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}
