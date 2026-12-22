import type { Currency, PartnershipStage } from "@/lib/database.types";

// Faze partnerstva, redom kojim stoje na tabli
export const STAGES = [
  "potential",
  "contacted",
  "negotiation",
  "won",
  "lost",
] as const satisfies readonly PartnershipStage[];

export const STAGE_LABELS: Record<PartnershipStage, string> = {
  potential: "Potencijalni",
  contacted: "Kontaktirani",
  negotiation: "U pregovorima",
  won: "Dogovoreno",
  lost: "Odbijeno",
};

export const CURRENCIES = ["EUR", "RSD"] as const satisfies readonly Currency[];

// Fiksni razmaci i zarez umesto toLocaleString: Node i pretraživač nemaju
// uvek iste podatke za srpski, pa bi se prikaz razlikovao
export function formatMoney(value: number, currency: Currency): string {
  const [whole, decimals] = value.toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const amount = decimals === "00" ? grouped : `${grouped},${decimals}`;
  return `${amount} ${currency === "EUR" ? "€" : "RSD"}`;
}
