import { COMMUNICATION_STATUSES } from "@/lib/constants";
import type { CommunicationStatus } from "@/lib/database.types";
import {
  diacriticPattern,
  foldDiacritics,
  phoneDigitsPattern,
  searchWords,
} from "@/lib/search-text";
import { PostgrestFilterBuilder } from "@supabase/supabase-js";

function escapeSearchTerm(searchTerm: string) {
  return searchTerm.replaceAll("%", "\\%").replaceAll("_", "\\_");
}

type BinaryFilter = {
  kind: "binary";
  column: string;
  operator:
    | "eq"
    | "neq"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "ilike"
    | "not.ilike"
    | "like"
    | "not.like"
    | "imatch";
  value: unknown;
};

type UnaryFilter = {
  kind: "unary";
  column: string;
  operator: "is-null" | "is-not-null";
};

type ColumnFilter = BinaryFilter | UnaryFilter;

type SearchFilter = {
  type: "or" | "and";
  filters: (ColumnFilter | SearchFilter)[];
};

// Uslov po statusu. Status je u drugoj tabeli i važi po projektu, pa stranica
// mora sama da doda ugnežđen upit `alias:contact_status(id)` sa ovim statusima;
// filter samo pita da li je taj upit vratio red.
export type StatusCondition = {
  alias: string;
  statuses: CommunicationStatus[];
};

const ALWAYS: ColumnFilter = {
  kind: "binary",
  column: "id",
  operator: "gt",
  value: 0,
};
const NEVER: ColumnFilter = {
  kind: "binary",
  column: "id",
  operator: "lt",
  value: 0,
};

function statusFilter(
  value: string,
  negate: boolean,
  conditions: StatusCondition[],
): ColumnFilter {
  const needle = foldDiacritics(value.trim());
  const wanted = COMMUNICATION_STATUSES.filter(
    (status) => foldDiacritics(status).includes(needle) !== negate,
  );
  if (wanted.length === 0) return NEVER;
  if (wanted.length === COMMUNICATION_STATUSES.length) return ALWAYS;

  // Kontakt bez ijednog reda je "Nije kontaktiran", pa se tada traži
  // odsustvo svih ostalih statusa
  const includesDefault = wanted.includes("Nije kontaktiran");
  const alias = `ss${conditions.length}`;
  conditions.push({
    alias,
    statuses: includesDefault
      ? COMMUNICATION_STATUSES.filter((status) => !wanted.includes(status))
      : wanted,
  });
  return {
    kind: "unary",
    column: alias,
    operator: includesDefault ? "is-null" : "is-not-null",
  };
}

function formatPostgrestValue(value: unknown) {
  if (typeof value === "string") {
    // Zarez, zagrade i ostali posebni znakovi bi pokvarili or(...) izraz
    return /[,()[\]{}|:"\\]/.test(value)
      ? `"${value.replace(/["\\]/g, "\\$&")}"`
      : value;
  }

  return `${value}`;
}

function toPostgrestExpression(filter: ColumnFilter | SearchFilter): string {
  if ("kind" in filter) {
    if (filter.kind === "unary") {
      return `${filter.column}.${
        filter.operator === "is-null" ? "is.null" : "not.is.null"
      }`;
    }

    return `${filter.column}.${filter.operator}.${formatPostgrestValue(
      filter.value,
    )}`;
  }

  return `${filter.type}(${filter.filters.map(toPostgrestExpression).join(",")})`;
}

// Prazno polje može biti NULL, ali i '' ili samo razmaci (stari podaci,
// default '' u tabeli) — "nema" i "ima" moraju da pokriju oba slučaja
function missing(column: string): SearchFilter {
  return {
    type: "or",
    filters: [
      { kind: "unary", column, operator: "is-null" },
      { kind: "binary", column, operator: "imatch", value: "^\\s*$" },
    ],
  };
}

function present(column: string): ColumnFilter {
  return { kind: "binary", column, operator: "imatch", value: "\\S" };
}

// todo: keep the docs up-to-date
/**
 * Parse the free-text search syntax used by the contacts page.
 *
 * Supported forms:
 * - Plain text: every word must appear in one of `first_name`, `last_name`,
 *   `company`, `job_title`, `city`, `email`, `phone`, `mobile_phone`
 *   (any order, with or without diacritics: "petrovic marko" finds
 *   "Marko Petrović").
 * - Field filters: `field=value`
 * - Negated field filters: `field!=value`
 * - Unary presence filters: bare keywords like `kontakt`, `notes`
 * - Grouping: `?` for `or` groups and `??` for `and` groups
 * - Multiple filters: comma-separated values inside a grouped query
 *
 * Field aliases:
 * - `ime` -> `first_name`
 * - `prezime`, `prez` -> `last_name`
 * - `kompanija`, `komp`, `firma` -> `company`
 * - `pozicija`, `poz` -> `job_title`
 * - `grad` -> `city`
 * - `email` -> `email`
 * - `telefon` -> `phone` or `mobile_phone`
 * - `status` -> status komunikacije na aktivnom projektu
 *
 * Unary keywords:
 * - Phone present: `imabroj`, `imatelefon`, `imafon`, `fon`, `broj`, `telefon`
 * - Phone missing: `nemabroj`, `nematelefon`, `nemafon`
 * - Email present: `imaemail`, `imamail`, `imamejl`, `mail`, `email`, `mejl`
 * - Email missing: `nemaemail`, `nemamail`, `nemamejl`
 * - Any contact present: `imakontakt`, `kontakt`
 * - No contact information: `nemakontakt`
 * - Notes present: `imanote`, `imanotes`, `note`, `notes`
 * - Notes missing: `nemanote`, `nemanotes`
 *
 * Examples:
 * - `q=marko` searches across the default text columns.
 * - `q=?ime=marko,grad=beograd` matches either name or city.
 * - `q=??telefon,email` requires both a phone number and an email address.
 * - `q=?ime!=petar` excludes rows where `first_name` matches `petar`.
 */
export function createSearchFilter(
  searchTerm?: string | null,
  // Bez ovoga se uslovi po statusu zanemaruju (brza pretraga)
  statusConditions?: StatusCondition[],
): SearchFilter | null {
  searchTerm = searchTerm?.trim();
  if (!searchTerm) {
    return null;
  }

  if (searchTerm.startsWith("?")) {
    const and = searchTerm.startsWith("??");

    const filters: (ColumnFilter | SearchFilter)[] = searchTerm
      .substring(searchTerm.lastIndexOf("?") + 1)
      .split(",")
      .map<ColumnFilter | SearchFilter | null>((filter) => {
        filter = filter.trim();

        if (filter.includes("=")) {
          const [field, value] = filter.split("=", 2);
          const reverseQuery = field.endsWith("!");

          const escapedField = reverseQuery
            ? field
                .substring(0, field.length - 1)
                .trim()
                .toLowerCase()
            : field.trim().toLowerCase();
          const escapedValue = escapeSearchTerm(value.trim().toLowerCase());
          const operator = reverseQuery ? "not.ilike" : "ilike";

          switch (escapedField) {
            case "ime":
              return {
                kind: "binary",
                column: "first_name",
                operator,
                value: `%${escapedValue}%`,
              };

            case "prezime":
            case "prez":
              return {
                kind: "binary",
                column: "last_name",
                operator,
                value: `%${escapedValue}%`,
              };

            case "kompanija":
            case "komp":
            case "firma":
              return {
                kind: "binary",
                column: "company",
                operator,
                value: `%${escapedValue}%`,
              };

            case "pozicija":
            case "poz":
              return {
                kind: "binary",
                column: "job_title",
                operator,
                value: `%${escapedValue}%`,
              };

            case "grad":
              return {
                kind: "binary",
                column: "city",
                operator,
                value: `%${escapedValue}%`,
              };

            case "email":
              return {
                kind: "binary",
                column: "email",
                operator,
                value: `%${escapedValue}%`,
              };

            case "telefon":
              return {
                type: "or",
                filters: [
                  {
                    kind: "binary",
                    column: "phone",
                    operator,
                    value: `%${escapedValue}%`,
                  },
                  {
                    kind: "binary",
                    column: "mobile_phone",
                    operator,
                    value: `%${escapedValue}%`,
                  },
                ],
              };

            case "status":
              return statusConditions
                ? statusFilter(value, reverseQuery, statusConditions)
                : null;

            default:
              return null;
          }
        } else {
          switch (filter) {
            case "imabroj":
            case "imatelefon":
            case "imafon":
            case "fon":
            case "broj":
            case "telefon":
              return {
                type: "or",
                filters: [present("phone"), present("mobile_phone")],
              };

            case "nemabroj":
            case "nematelefon":
            case "nemafon":
              return {
                type: "and",
                filters: [missing("phone"), missing("mobile_phone")],
              };

            case "imafiksni":
            case "fiksni":
              return present("phone");

            case "nemafiksni":
              return missing("phone");

            case "imamobilni":
            case "mobilni":
              return present("mobile_phone");

            case "nemamobilni":
              return missing("mobile_phone");

            case "imaemail":
            case "imamail":
            case "imamejl":
            case "mail":
            case "email":
            case "mejl":
              return present("email");

            case "nemaemail":
            case "nemamail":
            case "nemamejl":
              return missing("email");

            case "imakontakt":
            case "kontakt":
              return {
                type: "or",
                filters: [
                  present("phone"),
                  present("mobile_phone"),
                  present("email"),
                ],
              };

            case "nemakontakt":
              return {
                type: "and",
                filters: [
                  missing("phone"),
                  missing("mobile_phone"),
                  missing("email"),
                ],
              };

            case "imanote":
            case "imanotes":
            case "note":
            case "notes":
              return present("notes");

            case "nemanote":
            case "nemanotes":
              return missing("notes");

            default:
              return null;
          }
        }
      })
      .filter((filter) => filter !== null);

    if (filters.length === 0) {
      return null;
    }

    return {
      type: and ? "and" : "or",
      filters,
    };
  }

  // Podrazumevana pretraga: svaka reč mora da se nađe u nekoj od kolona
  // (ime i prezime, firma, mejl…), redosled i kvačice nisu bitni
  const words = searchWords(searchTerm);
  if (words.length === 0) return null;

  return {
    type: "and",
    filters: words.map<SearchFilter>((word) => {
      const phone = phoneDigitsPattern(word);
      return {
        type: "or",
        filters: [
          ...DEFAULT_SEARCH_COLUMNS.map<ColumnFilter>((column) => ({
            kind: "binary",
            column,
            operator: "imatch",
            value: diacriticPattern(word),
          })),
          // Telefon u drugom formatu (sa/bez razmaka, 0 ili +381)
          ...(phone
            ? ["phone", "mobile_phone"].map<ColumnFilter>((column) => ({
                kind: "binary",
                column,
                operator: "imatch",
                value: phone,
              }))
            : []),
        ],
      };
    }),
  };
}

const DEFAULT_SEARCH_COLUMNS = [
  "first_name",
  "last_name",
  "company",
  "job_title",
  "city",
  "email",
  "phone",
  "mobile_phone",
];

export function applyFilter<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  T extends PostgrestFilterBuilder<any, any, any, any>,
>(query: T, searchFilter: SearchFilter): T {
  return query.or(toPostgrestExpression(searchFilter));
}
