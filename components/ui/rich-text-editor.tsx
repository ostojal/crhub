"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fetchImageAsDataUrl,
  type FetchedImage,
  type ImageFetchFailure,
} from "@/lib/actions/images";
import { MAX_INLINE_IMAGE_BYTES } from "@/lib/constants";
import {
  htmlToText,
  imageSources,
  isRemoteImageSource,
  looksLikeHtml,
  mapImageSources,
  textToHtml,
} from "@/lib/email/html";
import { sanitizeInBrowser } from "@/lib/email/sanitize-client";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  filterPlaceholderOptions,
  handleSuggestionKey,
  PLACEHOLDER_TRIGGER,
  SuggestionList,
  type PlaceholderOption,
} from "@/components/ui/placeholder-autocomplete";
import {
  BaselineIcon,
  BoldIcon,
  BracesIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  RemoveFormattingIcon,
  UnderlineIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";

// Vrednosti koje prima execCommand("fontSize"); uz styleWithCSS daju
// <span style="font-size: …"> koji mejl klijenti razumeju
const FONT_SIZES = [
  { value: "2", label: "Mala" },
  { value: "3", label: "Normalna" },
  { value: "5", label: "Velika" },
  { value: "6", label: "Vrlo velika" },
];

const DEFAULT_FONT_SIZE = "3";

// Boje se upisuju kao hex u inline style — svaki mejl klijent ih razume
const FONT_COLORS = [
  { value: "#000000", label: "Crna" },
  { value: "#4b5563", label: "Siva" },
  { value: "#b91c1c", label: "Crvena" },
  { value: "#ea580c", label: "Narandžasta" },
  { value: "#ca8a04", label: "Žuta" },
  { value: "#15803d", label: "Zelena" },
  { value: "#0e7490", label: "Tirkizna" },
  { value: "#1d4ed8", label: "Plava" },
  { value: "#6d28d9", label: "Ljubičasta" },
  { value: "#be185d", label: "Roze" },
];

// „Podrazumevana boja" znači da u tekstu nema `color` — tako poruku prikazuje
// podrazumevanom bojom klijent primaoca (bitno za tamnu temu). Boja se prvo
// postavi na ovu neverovatnu vrednost, jer execCommand time iseca <span>-ove
// tačno na granicama izbora, pa se onda samo ona uklanja.
const COLOR_RESET_SENTINEL = "#010203";
const COLOR_RESET_COMPUTED = "rgb(1, 2, 3)";

const IMAGE_FAILURE_MESSAGES: Record<ImageFetchFailure, string> = {
  unauthorized: "Slika je zaključana za tvoj Gmail nalog.",
  not_image: "Na adresi slike stoji strana za prijavu, a ne slika.",
  too_large: "Slika je prevelika za ugrađivanje u tekst.",
  not_found: "Slika više ne postoji na svojoj adresi.",
  network: "Server sa slikom se nije odazvao.",
  blocked_url: "Adresa slike nije dozvoljena.",
};

// Slika koja se ne može preuzeti ostavlja vidljivo mesto u editoru: klik na
// njega bira fajl koji staje tačno tu, u istoj veličini i pod istim linkom.
// Prepoznaje se po adresi, pa preživi i kopiranje unutar editora. Nikad ne
// izlazi iz editora (vidi editorHtml).
const MISSING_IMAGE_SRC = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">' +
    '<rect x="1" y="1" width="22" height="22" rx="3" fill="#fef3c7" stroke="#d97706" stroke-width="1.5" stroke-dasharray="3 2"/>' +
    '<path d="M12 7v10M7 12h10" stroke="#d97706" stroke-width="2" stroke-linecap="round"/></svg>',
)}`;

const MISSING_IMAGE_HINT =
  "Klikni na žuto polje i izaberi sliku sa računara, ili kopiraj potpis iz Gmail podešavanja (Settings → Signature) umesto iz mejla.";

function isMissingImage(element: Element): element is HTMLImageElement {
  return (
    element instanceof HTMLImageElement &&
    element.getAttribute("src") === MISSING_IMAGE_SRC
  );
}

// Sadržaj editora bez praznih mesta za slike — ona su samo pomoć pri pisanju
function editorHtml(editor: HTMLElement): string {
  if (![...editor.querySelectorAll("img")].some(isMissingImage)) {
    return editor.innerHTML;
  }

  const copy = editor.cloneNode(true) as HTMLElement;
  for (const image of copy.querySelectorAll("img")) {
    if (isMissingImage(image)) image.remove();
  }
  return copy.innerHTML;
}

// Slika se prvo traži iz pretraživača: Google-ovi CDN-ovi (googleusercontent)
// šalju CORS zaglavlja i pretraživaču daju sliku i kad server iz data centra
// odbiju. Ako to ne prođe (CORS, prijava), sliku povlači server.
async function fetchImageInBrowser(src: string): Promise<string | null> {
  try {
    const response = await fetch(src, {
      mode: "cors",
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;

    const blob = await response.blob();
    // SVG može da nosi skript, a HTML znači stranu za prijavu
    if (!/^image\/(png|jpe?g|gif|webp|bmp)$/i.test(blob.type)) return null;
    if (blob.size > MAX_INLINE_IMAGE_BYTES) return null;

    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function fetchRemoteImage(src: string): Promise<FetchedImage> {
  const dataUrl = await fetchImageInBrowser(src);
  if (dataUrl) return { ok: true, dataUrl };
  return fetchImageAsDataUrl(src);
}

export function RichTextEditor({
  defaultValue,
  onChange,
  placeholder,
  minHeight = "12rem",
  ariaLabel,
  placeholders,
}: {
  defaultValue: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: string;
  ariaLabel?: string;
  // Polja za personalizaciju: lista predloga posle "{{" i dugme "Ubaci polje"
  placeholders?: PlaceholderOption[];
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [suggest, setSuggest] = useState<{
    query: string;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const suggestions = suggest
    ? filterPlaceholderOptions(placeholders ?? [], suggest.query).slice(0, 8)
    : [];
  const suggestOpen = suggestions.length > 0;
  const fileRef = useRef<HTMLInputElement>(null);
  // Prazno mesto na koje je kliknuto — izabrani fajl ide tu, a ne na kursor
  const missingImageRef = useRef<HTMLImageElement | null>(null);
  // Izbor teksta se pamti jer ga otvaranje padajućeg menija (veličina, boja)
  // ruši — bez toga bi se komanda primenila na prazan izbor
  const selectionRef = useRef<Range | null>(null);
  const [colorOpen, setColorOpen] = useState(false);

  // Nekontrolisano polje: sadržaj se upisuje jednom, inače bi kursor skakao
  // na svaki otkucani znak. Zamena sadržaja se radi preko `key` propa.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    editor.innerHTML = defaultValue
      ? sanitizeInBrowser(
          looksLikeHtml(defaultValue) ? defaultValue : textToHtml(defaultValue),
        )
      : "";

    // Formatiranje se upisuje kao inline style umesto zastarelih <font> tagova
    document.execCommand("styleWithCSS", false, "true");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const remember = () => {
      const editor = editorRef.current;
      const selection = window.getSelection();
      if (!editor || !selection?.rangeCount) return;

      const range = selection.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        selectionRef.current = range.cloneRange();
      }
    };

    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);

  const restoreSelection = () => {
    const editor = editorRef.current;
    const range = selectionRef.current;
    if (!editor || !range) return;
    if (!editor.contains(range.commonAncestorContainer)) return;

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const emitChange = () => {
    if (editorRef.current) onChange(editorHtml(editorRef.current));
  };

  // Da li je kursor odmah posle "{{naziv" — tada se otvaraju predlozi
  const caretTrigger = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount || !selection.isCollapsed)
      return null;
    const range = selection.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE || !editor.contains(node)) return null;
    const before = (node.textContent ?? "").slice(0, range.startOffset);
    const match = PLACEHOLDER_TRIGGER.exec(before);
    if (!match) return null;
    return { range, node, offset: range.startOffset, match };
  };

  const detectTrigger = () => {
    if (!placeholders?.length) return;
    const trigger = caretTrigger();
    const wrapper = wrapperRef.current;
    if (!trigger || !wrapper) {
      setSuggest(null);
      return;
    }

    const box = wrapper.getBoundingClientRect();
    let rect = trigger.range.getBoundingClientRect();
    if (!rect.height) {
      rect = editorRef.current!.getBoundingClientRect();
    }
    const left = Math.max(0, Math.min(rect.left - box.left, box.width - 288));
    // Pri dnu ekrana lista ide iznad reda u kom se kuca
    const below = window.innerHeight - rect.bottom > 280;
    setSuggest({
      query: trigger.match[1],
      left,
      ...(below
        ? { top: rect.bottom - box.top + 4 }
        : { bottom: box.bottom - rect.top + 4 }),
    });
    setActiveSuggestion(0);
  };

  const insertPlaceholder = (option: PlaceholderOption) => {
    const trigger = caretTrigger();
    const selection = window.getSelection();
    if (!trigger || !selection) return;
    const { node, offset, match } = trigger;
    const range = document.createRange();
    range.setStart(node, offset - match[0].length);
    // Već otkucana zatvorena zagrada se ne duplira
    const closing = /^\s*\}\}/.exec((node.textContent ?? "").slice(offset));
    range.setEnd(node, offset + (closing ? closing[0].length : 0));
    selection.removeAllRanges();
    selection.addRange(range);
    // insertText čuva istoriju za Ctrl+Z
    document.execCommand("insertText", false, `{{${option.key}}}`);
    setSuggest(null);
    emitChange();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!suggestOpen) return;
    handleSuggestionKey(
      event,
      suggestions.length,
      activeSuggestion,
      setActiveSuggestion,
      () => insertPlaceholder(suggestions[activeSuggestion]),
      () => setSuggest(null),
    );
  };

  const run = (command: string, value?: string) => {
    editorRef.current?.focus();
    restoreSelection();
    document.execCommand(command, false, value);
    emitChange();
  };

  // Vraća izabrani tekst na podrazumevanu boju tako što mu uklanja `color`
  const resetColor = () => {
    const editor = editorRef.current;
    if (!editor) return;

    editor.focus();
    restoreSelection();

    // Bez izabranog teksta execCommand ne bi ništa obojio, ali bi zapamtio
    // sentinel za sledeći otkucani znak — zato se tu ne dira ništa
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.getRangeAt(0).collapsed) return;

    // Sentinel boja služi samo tome da execCommand iseca <span>-ove tačno na
    // granicama izbora; ručno cepanje opsega to ne bi uradilo pouzdano.
    // styleWithCSS se potvrđuje ovde jer se ovaj korak oslanja na to da boja
    // završi u `style`, a ne u zastarelom <font color>.
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand("foreColor", false, COLOR_RESET_SENTINEL);

    for (const element of editor.querySelectorAll<HTMLElement>("[style]")) {
      if (element.style.color !== COLOR_RESET_COMPUTED) continue;

      element.style.removeProperty("color");
      if (!element.getAttribute("style")) element.removeAttribute("style");

      // <span> bez ijednog atributa više ništa ne radi
      if (element.tagName === "SPAN" && element.attributes.length === 0) {
        element.replaceWith(...element.childNodes);
      }
    }

    // Boju zadatu zastarelim <font color> (dolazi iz nalepljenog Gmail
    // sadržaja) ovo ne dira — za to postoji „Ukloni formatiranje".
    emitChange();
  };

  const insertImageFile = (file: File, target?: HTMLImageElement | null) => {
    if (!file.type.startsWith("image/")) return;

    if (file.size > MAX_INLINE_IMAGE_BYTES) {
      toast.error(
        `Slika je prevelika (najviše ${formatBytes(MAX_INLINE_IMAGE_BYTES)}).`,
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (target && editorRef.current?.contains(target)) {
        target.src = String(reader.result);
        target.removeAttribute("title");
        emitChange();
        return;
      }
      run(
        "insertHTML",
        `<img src="${reader.result}" style="max-width:100%;height:auto" alt="">`,
      );
    };
    reader.readAsDataURL(file);
  };

  // Nalepljeni sadržaj se propušta kroz sanitizaciju, a slike iz clipboard-a
  // se ubacuju kao data: URL (kasnije postaju cid: delovi mejla)
  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const html = event.clipboardData.getData("text/html");
    const clean = html ? sanitizeInBrowser(html) : "";

    const image = Array.from(event.clipboardData.files).find((file) =>
      file.type.startsWith("image/"),
    );

    // Kopirana je gola slika (bez teksta): bajtovi sa clipboard-a su pouzdaniji
    // od ponovnog preuzimanja s mreže. Kad ima i teksta — kao kod potpisa —
    // mora HTML put, inače bi se ceo potpis sveo na jednu sliku.
    if (image && !htmlToText(clean).trim()) {
      event.preventDefault();
      insertImageFile(image);
      return;
    }

    if (!html) return;

    event.preventDefault();

    // Samo data: slike se prikazuju svuda. Umesto ostalih iz tuđeg mejla
    // (cid:, blob:, relativne putanje) ostaje prazno mesto za sliku.
    const keepEmbedded = (src: string) =>
      src.startsWith("data:") ? src : MISSING_IMAGE_SRC;

    const unreachable = imageSources(clean).filter(
      (src) => !src.startsWith("data:") && !isRemoteImageSource(src),
    ).length;
    if (unreachable > 0) {
      toast.warning(
        `${unreachable === 1 ? "Jedna slika nije preneta" : `${unreachable} slika nije preneto`} — Gmail je drži kao prilog, pa se ne može kopirati. ${MISSING_IMAGE_HINT}`,
        { duration: 15_000 },
      );
    }

    const remote = [
      ...new Set(imageSources(clean).filter(isRemoteImageSource)),
    ];
    if (remote.length === 0) {
      run("insertHTML", mapImageSources(clean, keepEmbedded));
      return;
    }

    // Slike iz Gmail potpisa ostaju na Google-ovom serveru i ovde se
    // prikazuju kao prekinute — povlače se preko servera i ugrađuju u tekst
    const pending = toast.loading(
      remote.length === 1 ? "Preuzimanje slike…" : "Preuzimanje slika…",
    );

    Promise.all(remote.map((src) => fetchRemoteImage(src)))
      .then((results) => {
        const inlined = new Map(
          remote.map((src, index) => {
            const result = results[index];
            return [src, result.ok ? result.dataUrl : null];
          }),
        );

        // Umesto slike koja se ne može povući ostaje prazno mesto
        const failures = results.flatMap((result, index) =>
          result.ok ? [] : [{ src: remote[index], ...result }],
        );

        run(
          "insertHTML",
          mapImageSources(
            clean,
            (src) => inlined.get(src) ?? keepEmbedded(src),
          ),
        );

        if (failures.length === 0) return;

        // Cela adresa i razlog idu u konzolu — bez toga se pri prijavi
        // problema samo nagađa koja je slika pala i zašto
        for (const failure of failures) {
          console.warn(
            `[potpis] slika nije preuzeta (${failure.reason}${failure.status ? `, HTTP ${failure.status}` : ""}): ${failure.src}`,
          );
        }

        // Razlozi su po slici, ali gotovo uvek isti za sve — poruka nosi
        // najčešći, uz broj neuspelih kad ih je više
        const reasons = failures.map((failure) => failure.reason);
        const commonReason = reasons
          .slice()
          .sort(
            (a, b) =>
              reasons.filter((r) => r === b).length -
              reasons.filter((r) => r === a).length,
          )[0];

        const count =
          failures.length === remote.length
            ? remote.length === 1
              ? "Slika iz nalepljenog sadržaja nije ugrađena."
              : "Nijedna slika iz nalepljenog sadržaja nije ugrađena."
            : `${failures.length} od ${remote.length} slika nije ugrađeno.`;

        toast.warning(
          `${count} ${IMAGE_FAILURE_MESSAGES[commonReason]} ${MISSING_IMAGE_HINT}`,
          { duration: 15_000 },
        );
      })
      .catch(() => {
        run("insertHTML", mapImageSources(clean, keepEmbedded));
        toast.error("Greška pri preuzimanju slika iz nalepljenog sadržaja.");
      })
      .finally(() => toast.dismiss(pending));
  };

  const pickImage = (target: HTMLImageElement | null) => {
    missingImageRef.current = target;
    fileRef.current?.click();
  };

  const handleLink = () => {
    const url = window.prompt("Adresa linka (URL):");
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      toast.error("Link mora da počinje sa http:// ili https://");
      return;
    }
    run("createLink", url);
  };

  // Dugmad ne smeju da otmu fokus editoru, inače se gubi izbor teksta
  const keepFocus = (event: { preventDefault: () => void }) =>
    event.preventDefault();

  return (
    <div
      ref={wrapperRef}
      className="relative rounded-2xl border border-transparent bg-input/50 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30"
    >
      <div className="flex flex-wrap items-center gap-1 border-b border-foreground/10 px-2 py-1.5">
        <ToolbarButton label="Podebljano" onClick={() => run("bold")}>
          <BoldIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton label="Kurziv" onClick={() => run("italic")}>
          <ItalicIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton label="Podvučeno" onClick={() => run("underline")}>
          <UnderlineIcon className="size-4" />
        </ToolbarButton>

        <Select
          defaultValue={DEFAULT_FONT_SIZE}
          onValueChange={(value) => run("fontSize", value)}
        >
          <SelectTrigger
            size="sm"
            className="h-7 w-32"
            aria-label="Veličina fonta"
            onMouseDown={keepFocus}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FONT_SIZES.map((size) => (
              <SelectItem key={size.value} value={size.value}>
                {size.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <DropdownMenu open={colorOpen} onOpenChange={setColorOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              title="Boja slova"
              aria-label="Boja slova"
              onMouseDown={keepFocus}
            >
              <BaselineIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-auto min-w-max space-y-1 p-2"
          >
            <div className="grid grid-cols-5 gap-1">
              {FONT_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  title={color.label}
                  aria-label={color.label}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    run("foreColor", color.value);
                    setColorOpen(false);
                  }}
                  className="size-6 rounded-full border border-foreground/20 transition-transform hover:scale-110"
                  style={{ backgroundColor: color.value }}
                />
              ))}
            </div>

            {/* Bez boje u tekstu poruku prikazuje podrazumevanom bojom
                klijent primaoca */}
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={() => {
                resetColor();
                setColorOpen(false);
              }}
              className="w-full rounded-xl px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
            >
              Podrazumevana boja
            </button>
          </DropdownMenuContent>
        </DropdownMenu>

        <ToolbarButton label="Lista" onClick={() => run("insertUnorderedList")}>
          <ListIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="Numerisana lista"
          onClick={() => run("insertOrderedList")}
        >
          <ListOrderedIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton label="Link" onClick={handleLink}>
          <LinkIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton label="Slika" onClick={() => pickImage(null)}>
          <ImageIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="Ukloni formatiranje"
          onClick={() => run("removeFormat")}
        >
          <RemoveFormattingIcon className="size-4" />
        </ToolbarButton>

        {placeholders && placeholders.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2"
                title="Ubaci polje za personalizaciju (ili otkucaj {{)"
                onMouseDown={keepFocus}
              >
                <BracesIcon className="size-4" />
                <span className="hidden sm:inline">Ubaci polje</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="max-h-72 w-72 overflow-y-auto"
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              {placeholders.map((option) => (
                <DropdownMenuItem
                  key={option.key}
                  onSelect={() => run("insertText", `{{${option.key}}}`)}
                  className="flex flex-col items-start gap-0"
                >
                  <span className="font-mono text-xs">{`{{${option.key}}}`}</span>
                  <span className="text-xs text-muted-foreground">
                    {option.label}
                    {option.example ? ` — npr. ${option.example}` : ""}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) insertImageFile(file, missingImageRef.current);
            missingImageRef.current = null;
            event.target.value = "";
          }}
        />
      </div>

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        aria-autocomplete={placeholders?.length ? "list" : undefined}
        aria-controls={suggestOpen ? listId : undefined}
        aria-activedescendant={
          suggestOpen ? `${listId}-${activeSuggestion}` : undefined
        }
        data-placeholder={placeholder}
        onInput={() => {
          emitChange();
          detectTrigger();
        }}
        onKeyDown={handleKeyDown}
        onClick={(event) => {
          const element = event.target as Element;
          if (isMissingImage(element)) pickImage(element);
        }}
        onBlur={() => {
          emitChange();
          setSuggest(null);
        }}
        onPaste={handlePaste}
        style={{ minHeight }}
        className={cn(
          "w-full overflow-y-auto px-3 py-2 text-base outline-none md:text-sm",
          "[&_a]:text-primary [&_a]:underline [&_img]:max-w-full",
          "[&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6",
          "empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]",
        )}
      />

      {suggestOpen && suggest && (
        <SuggestionList
          id={listId}
          options={suggestions}
          active={activeSuggestion}
          onPick={insertPlaceholder}
          onHover={setActiveSuggestion}
          style={{
            left: suggest.left,
            top: suggest.top,
            bottom: suggest.bottom,
          }}
        />
      )}
    </div>
  );
}

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7"
      title={label}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
