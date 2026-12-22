export type SearchParams = Record<string, string | string[] | undefined>;

// Ponovljen parametar (?q=a&q=b) stiže kao niz — uzima se prvi
export function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

// Redni broj strane iz adrese; sve što nije ceo pozitivan broj je prva strana
export function pageParam(params: SearchParams, key = "page"): number {
  const value = Number(param(params, key) ?? 1);
  return Number.isInteger(value) && value > 0 && value < 1_000_000 ? value : 1;
}
