import "server-only";

import { DEFAULT_INTEREST_TAGS, type InterestTag } from "@/lib/constants";
import { readLabels, type LabelList } from "@/lib/label-lists";
import { cache } from "react";

export const INTEREST_TAG_LIST: LabelList = {
  table: "interest_tags",
  script: "db/2027-01-1-oznake-i-termini.sql",
  nominative: "Oznaka",
  genitive: "oznake",
  // Ključ je čitljiv naziv, jer se vidi i u istoriji izmena
  toValue: (label) => label,
};

export const getInterestTags = cache((): Promise<InterestTag[]> =>
  readLabels(INTEREST_TAG_LIST, DEFAULT_INTEREST_TAGS),
);

export async function isInterestTag(value: string): Promise<boolean> {
  return (await getInterestTags()).some((tag) => tag.value === value);
}
