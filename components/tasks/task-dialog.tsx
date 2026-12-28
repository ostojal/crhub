"use client";

import { Spinner } from "@/components/ui/spinner";
import {
  ContactPicker,
  type PickedContact,
} from "@/components/tasks/contact-picker";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createTask, updateTask } from "@/lib/actions/tasks";
import { addDaysToIso, isoDay } from "@/lib/dates";
import type { TaskItem } from "@/lib/tasks";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export type TeamMember = { id: number; name: string };

const QUICK_DATES = [
  { label: "Danas", days: 0 },
  { label: "Sutra", days: 1 },
  { label: "Za 7 dana", days: 7 },
  { label: "Za 30 dana", days: 30 },
];

// Renderuje se uslovno (kad je otvoren) da polja uvek krenu sveža
export function TaskDialog({
  task,
  contact,
  meId,
  team,
  onClose,
}: {
  // Izostavljeno = nov zadatak
  task?: TaskItem;
  // Kontakt je zadat stranicom i ne menja se
  contact?: PickedContact;
  meId: number;
  // Prazno = zadatak ide samo sebi (uloga korisnik)
  team: TeamMember[];
  onClose: () => void;
}) {
  const router = useRouter();
  const today = isoDay();
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? today);
  const [userId, setUserId] = useState(String(task?.userId ?? meId));
  const [picked, setPicked] = useState<PickedContact | null>(
    contact ??
      (task?.contactId
        ? { id: task.contactId, name: task.contactName ?? "Kontakt" }
        : null),
  );
  const [isPending, startTransition] = useTransition();

  const submit = () => {
    startTransition(async () => {
      const input = {
        title,
        notes,
        dueDate,
        contactId: picked?.id ?? null,
        userId: Number(userId),
      };
      const result = task
        ? await updateTask(task.id, input)
        : await createTask(input);
      if (result.ok) {
        toast.success(result.message);
        onClose();
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{task ? "Izmeni zadatak" : "Novi zadatak"}</DialogTitle>
          <DialogDescription>
            {contact
              ? `Za kontakt ${contact.name}.`
              : "Stoji na strani Zadaci dok ga ne završiš."}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="task-title">Šta treba uraditi</Label>
            <Input
              id="task-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="npr. Pozovi zbog ponude"
              maxLength={200}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-date">Rok</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="task-date"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="w-auto"
                required
              />
              {QUICK_DATES.map((quick) => (
                <Button
                  key={quick.label}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDueDate(addDaysToIso(today, quick.days))}
                >
                  {quick.label}
                </Button>
              ))}
            </div>
          </div>

          {!contact && (
            <div className="space-y-2">
              <Label htmlFor="task-contact">Kontakt (nije obavezno)</Label>
              <ContactPicker
                id="task-contact"
                value={picked}
                onChange={setPicked}
              />
            </div>
          )}

          {team.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="task-user">Ko radi</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger id="task-user" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {team.map((member) => (
                    <SelectItem key={member.id} value={String(member.id)}>
                      {member.id === meId ? `${member.name} (ja)` : member.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="task-notes">Napomena</Label>
            <Textarea
              id="task-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              rows={3}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Otkaži
              </Button>
            </DialogClose>
            <Button type="submit" disabled={isPending || !title.trim()}>
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Čuvanje..." : "Sačuvaj"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
