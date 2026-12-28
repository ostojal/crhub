import { cn } from "@/lib/utils";
import { LoaderCircleIcon } from "lucide-react";

// Kružić koji se vrti dok nešto traje. Ukras je: tekst pored njega ("Čuvanje…")
// ili oznaka na roditelju govori čitačima ekrana šta se dešava.
export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof LoaderCircleIcon>) {
  return (
    <LoaderCircleIcon
      aria-hidden
      className={cn("size-4 shrink-0 animate-spin", className)}
      {...props}
    />
  );
}
