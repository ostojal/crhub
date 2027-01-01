import { useRef, type MouseEvent } from "react";

// Izbor više redova kao u Finderu i Excelu, za liste sa kvadratićima:
// - Cmd (Ctrl) + klik bilo gde na red dodaje ga ili skida;
// - Shift + klik bira sve od poslednjeg kliknutog reda, na redu i kvadratiću.
// Veze, dugmad i meniji u redu zadržavaju svoj klik.
export function useRowSelect<Id extends string | number>({
  ids,
  isSelected,
  onChange,
}: {
  // Redosled na ekranu, po njemu ide raspon
  ids: Id[];
  isSelected: (id: Id) => boolean;
  onChange: (on: Id[], off: Id[]) => void;
}) {
  // Odakle kreće raspon, da li se od njega bira ili skida, i dokle je stigao
  const anchor = useRef<{ id: Id; on: boolean; range: Id[] } | null>(null);

  const isRowClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element;
    // Dijalozi i meniji iz reda su u React stablu ispod njega, ali ne i na strani
    if (!event.currentTarget.contains(target)) return null;
    if (target.closest("[role=checkbox]")) return "checkbox";
    return target.closest("a, button, input, select, textarea, label")
      ? null
      : "row";
  };

  const handleClick = (event: MouseEvent<HTMLElement>, id: Id) => {
    const place = isRowClick(event);
    if (!place) return;
    const toggleKey = event.metaKey || event.ctrlKey;
    if (place === "row" && !event.shiftKey && !toggleKey) return;

    const selected = isSelected(id);
    const from = anchor.current ? ids.indexOf(anchor.current.id) : -1;

    if (!event.shiftKey || !anchor.current || from < 0) {
      anchor.current = { id, on: !selected, range: [id] };
      // Običan klik na kvadratić menja sam kvadratić
      if (place === "row") onChange(selected ? [] : [id], selected ? [id] : []);
      return;
    }

    // Kvadratić bi promenio samo svoj red
    event.preventDefault();
    event.stopPropagation();
    const to = ids.indexOf(id);
    const range = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
    const on = anchor.current.on || !selected;
    // Kraći raspon od istog reda vraća ono što je prethodni zahvatio
    const left = anchor.current.range.filter(
      (other) => ids.includes(other) && !range.includes(other),
    );
    onChange(on ? range : left, on ? left : range);
    anchor.current = { ...anchor.current, on, range };
  };

  return (id: Id) => ({
    // Shift + klik bi inače obeležio tekst između dva reda
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      if (event.shiftKey && isRowClick(event)) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => handleClick(event, id),
  });
}

export function withSelection<T>(
  current: ReadonlySet<T>,
  on: T[],
  off: T[],
): Set<T> {
  const next = new Set(current);
  for (const id of off) next.delete(id);
  for (const id of on) next.add(id);
  return next;
}
