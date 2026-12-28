import { RefreshButton } from "@/components/refresh-button";
import { formatTime } from "@/lib/dates";

// Dugme "Osveži" za zaglavlje strane. Sa `auto` se strana i sama osvežava, za
// podatke koji se menjaju bez korisnika (odgovori, slanje kampanja).
export function PageRefresh({
  auto = false,
  className,
}: {
  auto?: boolean;
  className?: string;
}) {
  const loaded = new Date();

  return (
    <RefreshButton
      stamp={loaded.toISOString()}
      time={formatTime(loaded)}
      auto={auto}
      className={className}
    />
  );
}
