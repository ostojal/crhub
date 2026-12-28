"use client";

import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  deleteEmailAccount,
  saveSmtpAccount,
  testEmailAccount,
  updateAccountSettings,
} from "@/lib/actions/accounts";
import {
  DEFAULT_ACCOUNT_DAILY_LIMIT,
  DEFAULT_INTERVAL_MINUTES,
  DEFAULT_MAX_INTERVAL_MINUTES,
  MAX_ACCOUNT_DAILY_LIMIT,
  MAX_INTERVAL_MINUTES,
  SMTP_PRESETS,
} from "@/lib/campaigns/constants";
import { formatDateTime, formatRelative } from "@/lib/dates";
import {
  ClockIcon,
  MailIcon,
  PlugZapIcon,
  PlusIcon,
  ServerIcon,
  Settings2Icon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

export type AccountItem = {
  id: number;
  email: string;
  fromName: string | null;
  provider: "gmail" | "smtp";
  status: "active" | "paused" | "broken";
  lastError: string | null;
  dailyLimit: number;
  effectiveLimit: number;
  minIntervalMinutes: number;
  maxIntervalMinutes: number;
  rampUp: boolean;
  rampStart: number;
  rampStep: number;
  signature: string | null;
  sentToday: number;
  canRead: boolean;
  // Poslednje uspešno čitanje odgovora
  lastSyncOkAt: string | null;
  // Pauza zbog ograničenja ili ispada provajdera; null = nema je
  pausedUntil: string | null;
  lastSyncError: string | null;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    imapHost: string;
    imapPort: number;
    imapSecure: boolean;
    imapUser: string;
  } | null;
};

const CALLBACK_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Gmail nalog je povezan za kampanje." },
  scope: {
    ok: false,
    text: "Nalog je povezan, ali bez dozvole za čitanje — aplikacija neće videti odgovore. Poveži ga ponovo i čekiraj sve dozvole.",
  },
  denied: { ok: false, text: "Pristup nalogu nije odobren." },
  state: { ok: false, text: "Povezivanje je prekinuto. Pokušaj ponovo." },
  google: { ok: false, text: "Google nije izdao dozvolu. Pokušaj ponovo." },
  db: {
    ok: false,
    text: "Nalog nije sačuvan — proveri da je pokrenut db/campaigns.sql.",
  },
};

const STATUS_LABELS: Record<AccountItem["status"], string> = {
  active: "Aktivan",
  paused: "Pauziran",
  broken: "Veza prekinuta",
};

export function AccountsSection({
  accounts,
  canManage,
}: {
  accounts: AccountItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [smtpEditing, setSmtpEditing] = useState<AccountItem | "new" | null>(
    null,
  );
  const [settingsFor, setSettingsFor] = useState<AccountItem | null>(null);
  const [isPending, startTransition] = useTransition();

  const result = searchParams.get("gmail");
  useEffect(() => {
    if (!result) return;
    const message = CALLBACK_MESSAGES[result];
    if (message) {
      if (message.ok) toast.success(message.text);
      else toast.error(message.text);
    }
    router.replace("/kampanje/nalozi");
  }, [result, router]);

  const handleTest = (id: number) => {
    startTransition(async () => {
      const response = await testEmailAccount(id);
      if (response.ok) toast.success(response.message);
      else toast.error(response.error);
    });
  };

  const handleDelete = (account: AccountItem) => {
    if (
      !window.confirm(
        `Ukloniti nalog ${account.email}? Kampanje više neće slati sa njega. Poslati mejlovi i odgovori ostaju u istoriji.`,
      )
    ) {
      return;
    }
    startTransition(async () => {
      const response = await deleteEmailAccount(account.id);
      if (response.ok) toast.success(response.message);
      else toast.error(response.error);
    });
  };

  const totalCapacity = accounts
    .filter((a) => a.status === "active")
    .reduce((sum, a) => sum + a.effectiveLimit, 0);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Nalozi za slanje</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Ukupni dnevni kapacitet aktivnih naloga: {totalCapacity} mejlova
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/api/accounts/google/connect" prefetch={false}>
                <MailIcon data-icon="inline-start" />
                Poveži Gmail
              </Link>
            </Button>
            <Button onClick={() => setSmtpEditing("new")}>
              <PlusIcon data-icon="inline-start" />
              Dodaj SMTP/IMAP
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent>
        {accounts.length === 0 ? (
          <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            Još nema naloga. Poveži Gmail / Google Workspace nalog ili dodaj
            bilo koji nalog preko SMTP-a (Outlook, Zoho, cPanel hosting…). Više
            naloga = više mejlova dnevno i bolja isporučivost.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {accounts.map((account) => (
              <li key={account.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {account.provider === "gmail" ? (
                        <MailIcon className="size-4 text-muted-foreground" />
                      ) : (
                        <ServerIcon className="size-4 text-muted-foreground" />
                      )}
                      <span className="min-w-0 font-medium break-all">
                        {account.email}
                      </span>
                      <Badge
                        variant={
                          account.status === "active"
                            ? "outline"
                            : account.status === "broken"
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {STATUS_LABELS[account.status]}
                      </Badge>
                      <Badge variant="secondary">
                        {account.provider === "gmail" ? "Gmail" : "SMTP"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {account.fromName ? `${account.fromName} · ` : ""}
                      Danas {account.sentToday} / {account.effectiveLimit}
                      {account.rampUp &&
                      account.effectiveLimit < account.dailyLimit
                        ? ` (zagrevanje, cilj ${account.dailyLimit})`
                        : ""}
                      {" · "}razmak{" "}
                      {account.minIntervalMinutes === account.maxIntervalMinutes
                        ? account.minIntervalMinutes
                        : `${account.minIntervalMinutes}–${account.maxIntervalMinutes}`}{" "}
                      min
                      {" · "}
                      {account.canRead
                        ? account.lastSyncOkAt
                          ? `odgovori provereni ${formatRelative(account.lastSyncOkAt)}`
                          : "čita odgovore"
                        : "ne čita odgovore"}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleTest(account.id)}
                    >
                      <PlugZapIcon data-icon="inline-start" />
                      Proveri vezu
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSettingsFor(account)}
                        >
                          <Settings2Icon data-icon="inline-start" />
                          Podešavanja
                        </Button>
                        {account.provider === "smtp" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSmtpEditing(account)}
                          >
                            SMTP/IMAP
                          </Button>
                        ) : (
                          <Button variant="ghost" size="sm" asChild>
                            <Link
                              href="/api/accounts/google/connect"
                              prefetch={false}
                            >
                              Poveži ponovo
                            </Link>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Ukloni nalog ${account.email}`}
                          disabled={isPending}
                          onClick={() => handleDelete(account)}
                        >
                          <Trash2Icon className="size-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {account.pausedUntil && (
                  <p className="flex items-start gap-2 text-sm">
                    <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span>
                      Slanje je na pauzi do{" "}
                      {formatDateTime(account.pausedUntil)}. Nastavlja se samo,
                      a leadovi čekaju.
                    </span>
                  </p>
                )}
                {(account.lastError || account.lastSyncError) && (
                  <p className="flex items-start gap-2 text-sm text-amber-600 dark:text-amber-500">
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                    <span className="break-words">
                      {account.lastError ?? account.lastSyncError}
                    </span>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      {smtpEditing && (
        <SmtpDialog
          account={smtpEditing === "new" ? null : smtpEditing}
          onClose={() => setSmtpEditing(null)}
        />
      )}
      {settingsFor && (
        <SettingsDialog
          account={settingsFor}
          onClose={() => setSettingsFor(null)}
        />
      )}
    </Card>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  max,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(Number(e.target.value))}
        required
      />
    </div>
  );
}

// Razmak između dva mejla sa naloga: svaki put nasumično u opsegu od–do
function IntervalRange({
  idPrefix,
  min,
  max,
  onMinChange,
  onMaxChange,
}: {
  idPrefix: string;
  min: number;
  max: number;
  onMinChange: (value: number) => void;
  onMaxChange: (value: number) => void;
}) {
  const valid =
    Number.isFinite(min) && Number.isFinite(max) && min >= 1 && max >= min;
  const perHour = valid ? Math.floor(60 / ((min + max) / 2)) : null;

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">
        Razmak između mejlova (nasumično)
      </legend>
      <div className="flex items-center gap-2 text-sm">
        <Label htmlFor={`${idPrefix}-min`} className="font-normal">
          od
        </Label>
        <Input
          id={`${idPrefix}-min`}
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_INTERVAL_MINUTES}
          value={Number.isFinite(min) ? min : ""}
          onChange={(e) => onMinChange(Number(e.target.value))}
          className="w-20"
          required
        />
        <Label htmlFor={`${idPrefix}-max`} className="font-normal">
          do
        </Label>
        <Input
          id={`${idPrefix}-max`}
          type="number"
          inputMode="numeric"
          min={Number.isFinite(min) ? Math.max(1, min) : 1}
          max={MAX_INTERVAL_MINUTES}
          value={Number.isFinite(max) ? max : ""}
          onChange={(e) => onMaxChange(Number(e.target.value))}
          className="w-20"
          aria-invalid={valid ? undefined : true}
          required
        />
        <span>minuta</span>
      </div>
      <p
        className={cn(
          "text-xs",
          valid ? "text-muted-foreground" : "text-destructive",
        )}
        aria-live="polite"
      >
        {valid
          ? `Posle svakog mejla nalog čeka nasumično između ${min} i ${max} min — najviše oko ${perHour} mejlova na sat.`
          : "„Do” mora biti veće ili jednako „od”."}
      </p>
    </fieldset>
  );
}

function SmtpDialog({
  account,
  onClose,
}: {
  account: AccountItem | null;
  onClose: () => void;
}) {
  const smtp = account?.smtp;
  const [presetId, setPresetId] = useState(smtp ? "custom" : "gmail");
  const preset = SMTP_PRESETS.find((p) => p.id === presetId)!;

  const [email, setEmail] = useState(account?.email ?? "");
  const [fromName, setFromName] = useState(account?.fromName ?? "");
  const [smtpHost, setSmtpHost] = useState(smtp?.host ?? preset.smtpHost);
  const [smtpPort, setSmtpPort] = useState(smtp?.port ?? preset.smtpPort);
  const [smtpSecure, setSmtpSecure] = useState(
    smtp?.secure ?? preset.smtpSecure,
  );
  const [smtpUser, setSmtpUser] = useState(smtp?.user ?? "");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [imapHost, setImapHost] = useState(smtp?.imapHost ?? preset.imapHost);
  const [imapPort, setImapPort] = useState(smtp?.imapPort ?? preset.imapPort);
  const [imapSecure, setImapSecure] = useState(
    smtp?.imapSecure ?? preset.imapSecure,
  );
  const [imapUser, setImapUser] = useState(smtp?.imapUser ?? "");
  const [imapPassword, setImapPassword] = useState("");
  const [imapSame, setImapSame] = useState(true);
  const [dailyLimit, setDailyLimit] = useState(
    account?.dailyLimit ?? DEFAULT_ACCOUNT_DAILY_LIMIT,
  );
  const [intervalMinutes, setIntervalMinutes] = useState(
    account?.minIntervalMinutes ?? DEFAULT_INTERVAL_MINUTES,
  );
  const [maxIntervalMinutes, setMaxIntervalMinutes] = useState(
    account?.maxIntervalMinutes ?? DEFAULT_MAX_INTERVAL_MINUTES,
  );
  const [isPending, startTransition] = useTransition();

  const applyPreset = (id: string) => {
    setPresetId(id);
    const next = SMTP_PRESETS.find((p) => p.id === id);
    if (!next) return;
    setSmtpHost(next.smtpHost);
    setSmtpPort(next.smtpPort);
    setSmtpSecure(next.smtpSecure);
    setImapHost(next.imapHost);
    setImapPort(next.imapPort);
    setImapSecure(next.imapSecure);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const response = await saveSmtpAccount({
        ...(account && { id: account.id }),
        email,
        fromName,
        smtpHost,
        smtpPort,
        smtpSecure,
        smtpUser,
        smtpPassword,
        imapHost,
        imapPort,
        imapSecure,
        imapUser,
        imapPassword,
        imapSameAsSmtp: imapSame,
        dailyLimit,
        minIntervalMinutes: intervalMinutes,
        maxIntervalMinutes,
      });
      if (response.ok) {
        toast.success(response.message);
        onClose();
      } else {
        toast.error(response.error);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {account ? `SMTP/IMAP — ${account.email}` : "Novi SMTP/IMAP nalog"}
          </DialogTitle>
          <DialogDescription>
            SMTP služi za slanje, IMAP za čitanje odgovora. Veza se proverava
            pre čuvanja. Lozinke se čuvaju šifrovane.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {!account && (
            <div className="space-y-2">
              <Label>Provajder</Label>
              <Select value={presetId} onValueChange={applyPreset}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SMTP_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {preset.hint && (
                <p className="text-xs text-muted-foreground">{preset.hint}</p>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="acc-email">Email adresa</Label>
              <Input
                id="acc-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ime@firma.rs"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="acc-name">Ime pošiljaoca</Label>
              <Input
                id="acc-name"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="Ime Prezime"
              />
            </div>
          </div>

          <fieldset className="space-y-3 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">SMTP (slanje)</legend>
            <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
              <div className="space-y-2">
                <Label htmlFor="smtp-host">Server</Label>
                <Input
                  id="smtp-host"
                  required
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="mail.firma.rs"
                />
              </div>
              <NumberField
                id="smtp-port"
                label="Port"
                value={smtpPort}
                onChange={(v) => {
                  setSmtpPort(v);
                  setSmtpSecure(v === 465);
                }}
                min={1}
                max={65535}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={smtpSecure}
                onCheckedChange={(v) => setSmtpSecure(v === true)}
              />
              SSL/TLS od početka (port 465). Isključeno = STARTTLS (port 587).
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="smtp-user">Korisničko ime</Label>
                <Input
                  id="smtp-user"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="isto kao email ako je prazno"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="smtp-pass">Lozinka</Label>
                <Input
                  id="smtp-pass"
                  type="password"
                  autoComplete="new-password"
                  required={!account}
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  placeholder={account ? "ostaje ista ako je prazno" : ""}
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-3 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">
              IMAP (čitanje odgovora)
            </legend>
            <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
              <div className="space-y-2">
                <Label htmlFor="imap-host">Server</Label>
                <Input
                  id="imap-host"
                  value={imapHost}
                  onChange={(e) => setImapHost(e.target.value)}
                  placeholder="mail.firma.rs (prazno = bez čitanja odgovora)"
                />
              </div>
              <NumberField
                id="imap-port"
                label="Port"
                value={imapPort}
                onChange={(v) => {
                  setImapPort(v);
                  setImapSecure(v === 993);
                }}
                min={1}
                max={65535}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={imapSecure}
                onCheckedChange={(v) => setImapSecure(v === true)}
              />
              SSL/TLS (port 993)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={imapSame}
                onCheckedChange={(v) => setImapSame(v === true)}
              />
              Isto korisničko ime i lozinka kao za SMTP
            </label>
            {!imapSame && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="imap-user">Korisničko ime</Label>
                  <Input
                    id="imap-user"
                    value={imapUser}
                    onChange={(e) => setImapUser(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="imap-pass">Lozinka</Label>
                  <Input
                    id="imap-pass"
                    type="password"
                    autoComplete="new-password"
                    value={imapPassword}
                    onChange={(e) => setImapPassword(e.target.value)}
                    placeholder={account ? "ostaje ista ako je prazno" : ""}
                  />
                </div>
              </div>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField
              id="acc-limit"
              label="Dnevni limit (mejlova)"
              value={dailyLimit}
              onChange={setDailyLimit}
              min={1}
              max={MAX_ACCOUNT_DAILY_LIMIT}
            />
            <IntervalRange
              idPrefix="acc-interval"
              min={intervalMinutes}
              max={maxIntervalMinutes}
              onMinChange={setIntervalMinutes}
              onMaxChange={setMaxIntervalMinutes}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Otkaži
              </Button>
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Provera veze…" : "Proveri i sačuvaj"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({
  account,
  onClose,
}: {
  account: AccountItem;
  onClose: () => void;
}) {
  const [fromName, setFromName] = useState(account.fromName ?? "");
  const [dailyLimit, setDailyLimit] = useState(account.dailyLimit);
  const [intervalMinutes, setIntervalMinutes] = useState(
    account.minIntervalMinutes,
  );
  const [maxIntervalMinutes, setMaxIntervalMinutes] = useState(
    account.maxIntervalMinutes,
  );
  const [rampUp, setRampUp] = useState(account.rampUp);
  const [rampStart, setRampStart] = useState(account.rampStart);
  const [rampStep, setRampStep] = useState(account.rampStep);
  const [paused, setPaused] = useState(account.status === "paused");
  const [signature, setSignature] = useState(account.signature ?? "");
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const response = await updateAccountSettings({
        id: account.id,
        fromName,
        dailyLimit,
        minIntervalMinutes: intervalMinutes,
        maxIntervalMinutes,
        rampUp,
        rampStart,
        rampStep,
        signature,
        paused,
      });
      if (response.ok) {
        toast.success(response.message);
        onClose();
      } else {
        toast.error(response.error);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{account.email}</DialogTitle>
          <DialogDescription>
            Ime pošiljaoca, limiti i potpis koji kampanje dodaju na kraj svakog
            mejla sa ovog naloga.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="set-name">Ime pošiljaoca</Label>
            <Input
              id="set-name"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField
              id="set-limit"
              label="Dnevni limit (mejlova)"
              value={dailyLimit}
              onChange={setDailyLimit}
              min={1}
              max={MAX_ACCOUNT_DAILY_LIMIT}
            />
            <IntervalRange
              idPrefix="set-interval"
              min={intervalMinutes}
              max={maxIntervalMinutes}
              onMinChange={setIntervalMinutes}
              onMaxChange={setMaxIntervalMinutes}
            />
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={rampUp}
                onCheckedChange={(v) => setRampUp(v === true)}
              />
              <span>
                Postepeno zagrevanje — kreće od manjeg broja mejlova dnevno i
                svakog dana raste, do dnevnog limita. Preporučeno za nove naloge
                i domene.
              </span>
            </label>
            {rampUp && (
              <div className="grid gap-4 pl-6 sm:grid-cols-2">
                <NumberField
                  id="set-ramp-start"
                  label="Kreće od (mejlova dnevno)"
                  value={rampStart}
                  onChange={setRampStart}
                  min={1}
                  max={MAX_ACCOUNT_DAILY_LIMIT}
                />
                <NumberField
                  id="set-ramp-step"
                  label="Povećanje svakog dana za"
                  value={rampStep}
                  onChange={setRampStep}
                  min={1}
                  max={MAX_ACCOUNT_DAILY_LIMIT}
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={paused}
              disabled={account.status === "broken"}
              onCheckedChange={(v) => setPaused(v === true)}
            />
            Pauziraj slanje sa ovog naloga (odgovori se i dalje čitaju)
          </label>

          <div className="space-y-2">
            <Label>Potpis</Label>
            <RichTextEditor
              defaultValue={signature}
              onChange={setSignature}
              ariaLabel="Potpis"
              placeholder="Ime Prezime, pozicija, telefon…"
              minHeight="8rem"
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Otkaži
              </Button>
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Čuvanje…" : "Sačuvaj"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
