"use client";

import { Input } from "@/components/ui/input";
import { PLACEHOLDER_INFO } from "@/lib/email/placeholders";
import { foldDiacritics } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import {
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";

export type PlaceholderOption = {
  key: string;
  label: string;
  example?: string;
};

// Najčešće korišćena polja idu na vrh liste
const PRIORITY = [
  "oslovljavanje",
  "ime",
  "ime_vokativ",
  "poštovani",
  "dragi",
  "prezime",
  "firma",
];

// Opcije za listu predloga: ugrađena polja sa opisom, pa polja iz CSV-a
export function placeholderOptions(
  keys: string[],
  customKeys: string[] = [],
): PlaceholderOption[] {
  const seen = new Set<string>();
  const options: PlaceholderOption[] = [];
  const rank = (key: string) => {
    const index = PRIORITY.indexOf(key);
    return index === -1 ? PRIORITY.length : index;
  };
  const ordered = [...keys].sort((a, b) => rank(a) - rank(b));
  for (const key of ordered) {
    if (seen.has(key)) continue;
    seen.add(key);
    const info = PLACEHOLDER_INFO[key];
    options.push({ key, label: info?.label ?? key, example: info?.example });
  }
  for (const key of customKeys) {
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ key, label: "Polje iz CSV-a" });
  }
  return options;
}

// Prvo polja koja počinju upitom, pa ona koja ga sadrže (u nazivu ili opisu)
export function filterPlaceholderOptions(
  options: PlaceholderOption[],
  query: string,
): PlaceholderOption[] {
  const q = foldDiacritics(query.trim());
  if (!q) return options;
  const starts = options.filter((o) => foldDiacritics(o.key).startsWith(q));
  const contains = options.filter(
    (o) =>
      !starts.includes(o) &&
      (foldDiacritics(o.key).includes(q) ||
        foldDiacritics(o.label).includes(q)),
  );
  return [...starts, ...contains];
}

// Tekst pre kursora koji otvara predloge: "{{" i eventualno početak naziva
export const PLACEHOLDER_TRIGGER = /\{\{\s*([\p{L}\p{N}_]*)$/u;

export function SuggestionList({
  id,
  options,
  active,
  onPick,
  onHover,
  className,
  style,
}: {
  id: string;
  options: PlaceholderOption[];
  active: number;
  onPick: (option: PlaceholderOption) => void;
  onHover: (index: number) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Polja za personalizaciju"
      className={cn(
        "absolute z-50 max-h-64 w-72 overflow-y-auto rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-lg",
        className,
      )}
      style={style}
    >
      {options.map((option, index) => (
        <li
          key={option.key}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === active}
          // Klik ne sme da odnese fokus iz polja u koje se piše
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(option)}
          onMouseEnter={() => onHover(index)}
          className={cn(
            "flex cursor-pointer flex-col rounded-lg px-2 py-1.5",
            index === active && "bg-accent text-accent-foreground",
          )}
        >
          <span className="font-mono text-xs">{`{{${option.key}}}`}</span>
          <span className="text-xs text-muted-foreground">
            {option.label}
            {option.example ? ` — npr. ${option.example}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Tastatura za otvorenu listu: strelice biraju, Enter/Tab ubacuje, Esc zatvara.
// Vraća true kad je taster obrađen.
export function handleSuggestionKey(
  event: KeyboardEvent,
  count: number,
  active: number,
  setActive: (index: number) => void,
  pick: () => void,
  close: () => void,
): boolean {
  if (count === 0) return false;
  if (event.key === "ArrowDown") {
    setActive((active + 1) % count);
  } else if (event.key === "ArrowUp") {
    setActive((active - 1 + count) % count);
  } else if (event.key === "Enter" || event.key === "Tab") {
    pick();
  } else if (event.key === "Escape") {
    close();
  } else {
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

type InputProps = Omit<ComponentProps<typeof Input>, "value" | "onChange">;

// Jednoredno polje (npr. naslov mejla) sa predlozima posle "{{"
export function PlaceholderInput({
  value,
  onChange,
  options,
  ...props
}: InputProps & {
  value: string;
  onChange: (value: string) => void;
  options: PlaceholderOption[];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [trigger, setTrigger] = useState<{
    start: number;
    query: string;
  } | null>(null);
  const [active, setActive] = useState(0);

  const matches = trigger
    ? filterPlaceholderOptions(options, trigger.query).slice(0, 8)
    : [];
  const open = matches.length > 0;

  const detect = (text: string, caret: number | null) => {
    if (caret === null) return setTrigger(null);
    const match = PLACEHOLDER_TRIGGER.exec(text.slice(0, caret));
    if (!match) return setTrigger(null);
    setTrigger({ start: caret - match[0].length, query: match[1] });
    setActive(0);
  };

  const pick = (option: PlaceholderOption) => {
    const input = inputRef.current;
    if (!input || !trigger) return;
    const caret = input.selectionStart ?? value.length;
    // Već otkucana zatvorena zagrada se ne duplira
    const after = value.slice(caret).replace(/^\s*\}\}/, "");
    const inserted = `{{${option.key}}}`;
    const next = `${value.slice(0, trigger.start)}${inserted}${after}`;
    onChange(next);
    setTrigger(null);
    const position = trigger.start + inserted.length;
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(position, position);
    });
  };

  return (
    <div className="relative">
      <Input
        {...props}
        ref={inputRef}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          detect(event.target.value, event.target.selectionStart);
        }}
        onKeyDown={(event) => {
          if (
            open &&
            handleSuggestionKey(
              event,
              matches.length,
              active,
              setActive,
              () => pick(matches[active]),
              () => setTrigger(null),
            )
          ) {
            return;
          }
          props.onKeyDown?.(event);
        }}
        onBlur={(event) => {
          setTrigger(null);
          props.onBlur?.(event);
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        autoComplete="off"
      />
      {open && (
        <SuggestionList
          id={listId}
          options={matches}
          active={active}
          onPick={pick}
          onHover={setActive}
          className="top-full left-0 mt-1"
        />
      )}
    </div>
  );
}
