"use client";

import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateCampaignSettings } from "@/lib/actions/campaigns";
import {
  CAMPAIGN_TIMEZONES,
  formatWindowMinutes,
  MAX_CAMPAIGN_DAILY_LIMIT,
  parseWindowTime,
  WEEKDAY_LABELS,
} from "@/lib/campaigns/constants";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

type CampaignSettings = {
  id: number;
  name: string;
  timezone: string;
  sendDays: number[];
  windowStart: number;
  windowEnd: number;
  dailyLimit: number;
  newLeadsDailyLimit: number | null;
  stopOnReply: boolean;
  stopOnAutoReply: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
  unsubscribeLink: boolean;
  textOnly: boolean;
};

type AccountOption = {
  id: number;
  email: string;
  provider: "gmail" | "smtp";
  status: "active" | "paused" | "broken";
  dailyLimit: number;
  canRead: boolean;
};

function Toggle({
  checked,
  onChange,
  title,
  disabled = false,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex items-start gap-3 text-sm",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <Checkbox
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)}
      />
      <span>
        <span className="font-medium">{title}</span>
        {children && (
          <span className="block text-muted-foreground">{children}</span>
        )}
      </span>
    </label>
  );
}

export function CampaignSettingsForm({
  campaign,
  accounts,
  selectedAccountIds,
}: {
  campaign: CampaignSettings;
  accounts: AccountOption[];
  selectedAccountIds: number[];
}) {
  const router = useRouter();
  const [name, setName] = useState(campaign.name);
  const [timezone, setTimezone] = useState(campaign.timezone);
  const [sendDays, setSendDays] = useState<number[]>(campaign.sendDays);
  const [from, setFrom] = useState(formatWindowMinutes(campaign.windowStart));
  const [to, setTo] = useState(formatWindowMinutes(campaign.windowEnd));
  const [dailyLimit, setDailyLimit] = useState(campaign.dailyLimit);
  const [newLimit, setNewLimit] = useState<string>(
    campaign.newLeadsDailyLimit ? String(campaign.newLeadsDailyLimit) : "",
  );
  const [stopOnReply, setStopOnReply] = useState(campaign.stopOnReply);
  const [stopOnAutoReply, setStopOnAutoReply] = useState(
    campaign.stopOnAutoReply,
  );
  const [trackOpens, setTrackOpens] = useState(campaign.trackOpens);
  const [trackClicks, setTrackClicks] = useState(campaign.trackClicks);
  const [unsubscribeLink, setUnsubscribeLink] = useState(
    campaign.unsubscribeLink,
  );
  const [textOnly, setTextOnly] = useState(campaign.textOnly);
  const [selected, setSelected] = useState<Set<number>>(
    new Set(selectedAccountIds),
  );
  const [isPending, startTransition] = useTransition();
  const current = JSON.stringify([
    name,
    timezone,
    sendDays,
    from,
    to,
    dailyLimit,
    newLimit,
    stopOnReply,
    stopOnAutoReply,
    trackOpens,
    trackClicks,
    unsubscribeLink,
    textOnly,
    [...selected].sort(),
  ]);
  const [saved, setSaved] = useState(current);
  const dirty = current !== saved;
  useUnsavedChanges(dirty);

  const timezones = CAMPAIGN_TIMEZONES.includes(
    timezone as (typeof CAMPAIGN_TIMEZONES)[number],
  )
    ? [...CAMPAIGN_TIMEZONES]
    : [timezone, ...CAMPAIGN_TIMEZONES];

  const capacity = accounts
    .filter((a) => selected.has(a.id) && a.status === "active")
    .reduce((sum, a) => sum + a.dailyLimit, 0);

  const toggleDay = (day: number, on: boolean) =>
    setSendDays((days) =>
      on ? [...new Set([...days, day])].sort() : days.filter((d) => d !== day),
    );

  const toggleAccount = (id: number, on: boolean) =>
    setSelected((current) => {
      const nextSet = new Set(current);
      if (on) nextSet.add(id);
      else nextSet.delete(id);
      return nextSet;
    });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const windowStart = parseWindowTime(from);
    const windowEnd = parseWindowTime(to);
    if (windowStart === null || windowEnd === null) {
      toast.error("Unesi vreme u obliku SS:MM.");
      return;
    }

    startTransition(async () => {
      const result = await updateCampaignSettings(campaign.id, {
        name,
        timezone,
        sendDays,
        windowStart,
        windowEnd,
        dailyLimit,
        newLeadsDailyLimit: newLimit.trim() ? Number(newLimit) : null,
        stopOnReply,
        stopOnAutoReply,
        trackOpens,
        trackClicks,
        unsubscribeLink,
        textOnly,
        accountIds: [...selected],
      });
      if (result.ok) {
        toast.success(result.message);
        setSaved(current);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Osnovno</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="c-name">Naziv kampanje</Label>
          <Input
            id="c-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            required
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Nalozi za slanje (rotacija)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Novi leadovi se ravnomerno raspoređuju na izabrane naloge; follow up
            uvek ide sa istog naloga kao prvi mejl, u istoj niti. Dnevni
            kapacitet izabranih naloga: <strong>{capacity}</strong> mejlova.
          </p>
          {accounts.length === 0 ? (
            <p className="rounded-md border p-4 text-sm text-muted-foreground">
              Još nema naloga.{" "}
              <Link href="/kampanje/nalozi" className="underline">
                Poveži nalog
              </Link>
              .
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {accounts.map((account) => (
                <li key={account.id}>
                  <label className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <Checkbox
                      checked={selected.has(account.id)}
                      onCheckedChange={(v) =>
                        toggleAccount(account.id, v === true)
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {account.email}
                    </span>
                    {account.status !== "active" && (
                      <Badge
                        variant={
                          account.status === "broken"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {account.status === "broken"
                          ? "Veza prekinuta"
                          : "Pauziran"}
                      </Badge>
                    )}
                    {!account.canRead && (
                      <Badge variant="outline">Ne čita odgovore</Badge>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {account.dailyLimit}/dan
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Raspored i limiti</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Dani slanja</Label>
            <div className="flex flex-wrap gap-3">
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <label
                  key={day}
                  className="flex items-center gap-1.5 text-sm pointer-coarse:min-h-10"
                >
                  <Checkbox
                    checked={sendDays.includes(day)}
                    onCheckedChange={(v) => toggleDay(day, v === true)}
                  />
                  {WEEKDAY_LABELS[day]}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="c-from">Od</Label>
              <Input
                id="c-from"
                type="time"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-to">Do</Label>
              <Input
                id="c-to"
                type="time"
                value={to === "24:00" ? "23:59" : to}
                onChange={(e) => setTo(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Vremenska zona</Label>
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {timezones.map((tz) => (
                    <SelectItem key={tz} value={tz}>
                      {tz}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="c-limit">Najviše mejlova dnevno (kampanja)</Label>
              <Input
                id="c-limit"
                type="number"
                min={1}
                max={MAX_CAMPAIGN_DAILY_LIMIT}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-new">Najviše novih leadova dnevno</Label>
              <Input
                id="c-new"
                type="number"
                min={1}
                max={MAX_CAMPAIGN_DAILY_LIMIT}
                value={newLimit}
                onChange={(e) => setNewLimit(e.target.value)}
                placeholder="bez posebnog limita"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Pored limita kampanje važi i dnevni limit i razmak svakog naloga.
            Follow up-ovi imaju prednost nad novim leadovima.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Odgovori i praćenje</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Toggle
            checked={stopOnReply}
            onChange={setStopOnReply}
            title="Zaustavi niz kad lead odgovori"
          >
            Preporučeno. Odgovor se prepoznaje automatski (Gmail ili IMAP), a
            kontakt u CRM-u dobija status „Dobijen odgovor”.
          </Toggle>
          <Toggle
            checked={stopOnAutoReply}
            onChange={setStopOnAutoReply}
            title="Zaustavi niz i na automatski odgovor"
          >
            Inače „van kancelarije” ne prekida niz i follow up ide po rasporedu.
            Datum sledećeg follow up-a možeš da pomeriš iz Inbox-a, u samoj
            poruci.
          </Toggle>
          <Toggle
            checked={textOnly}
            onChange={setTextOnly}
            title="Šalji kao čist tekst"
          >
            Mejl odlazi bez formatiranja, slika i praćenja — i potpis gubi logo,
            boje i raspored. Najbolja isporučivost za lične, pojedinačne
            mejlove.
          </Toggle>
          <Toggle
            checked={unsubscribeLink}
            onChange={setUnsubscribeLink}
            title="Link za odjavu"
          >
            Treba samo za masovne mejlove i newslettere (Gmail i Yahoo ga traže
            od onih koji šalju hiljade mejlova dnevno). Za običan poslovni mejl
            ostavi isključeno. Kad je uključen, odjavljeni idu na listu
            blokiranih.
          </Toggle>
          <Toggle
            checked={trackOpens && !textOnly}
            onChange={setTrackOpens}
            title="Prati otvaranja"
            disabled={textOnly}
          >
            Nevidljiva slika u mejlu. Može da pogorša isporučivost hladnih
            mejlova, a Apple Mail broji otvaranja i kad ih nije bilo.
          </Toggle>
          <Toggle
            checked={trackClicks && !textOnly}
            onChange={setTrackClicks}
            title="Prati klikove na linkove"
            disabled={textOnly}
          >
            Linkovi idu preko aplikacije. Takođe može da utiče na isporučivost.
          </Toggle>
        </CardContent>
      </Card>

      <div className="sticky bottom-(--bottom-nav) z-10 -mx-4 flex items-center gap-3 border-t bg-background/90 px-4 py-3 backdrop-blur">
        <Button type="submit" disabled={isPending}>
          {isPending && <Spinner data-icon="inline-start" />}
          {isPending ? "Čuvanje…" : "Sačuvaj podešavanja"}
        </Button>
        {dirty && (
          <span className="text-sm text-muted-foreground">
            Ima nesačuvanih izmena.
          </span>
        )}
      </div>
    </form>
  );
}
