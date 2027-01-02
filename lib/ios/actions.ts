import "server-only";

import { editNote } from "@/components/contacts-table/edit-note";
import * as accounts from "@/lib/actions/accounts";
import * as assignments from "@/lib/actions/assignments";
import * as campaigns from "@/lib/actions/campaigns";
import * as categories from "@/lib/actions/categories";
import * as companies from "@/lib/actions/companies";
import * as contactTools from "@/lib/actions/contact-tools";
import * as contacts from "@/lib/actions/contacts";
import * as emailAdmin from "@/lib/actions/email-admin";
import * as emails from "@/lib/actions/emails";
import * as followUp from "@/lib/actions/follow-up";
import * as inbox from "@/lib/actions/inbox";
import * as interactions from "@/lib/actions/interactions";
import * as interestTags from "@/lib/actions/interest-tags";
import * as notifications from "@/lib/actions/notifications";
import * as projects from "@/lib/actions/projects";
import * as push from "@/lib/actions/push";
import * as search from "@/lib/actions/search";
import * as tasks from "@/lib/actions/tasks";
import * as users from "@/lib/actions/users";
import * as tools from "@/lib/ios/tools";

// Akcije koje aplikacija sme da pozove, po nazivu. Iste su kao dugmad na
// sajtu: svaka sama proverava ulogu, pristup i podatke, pa ovaj spisak ne
// dodaje nikakva prava.
const ACTIONS = {
  ...accounts,
  ...assignments,
  ...campaigns,
  ...categories,
  ...companies,
  ...contactTools,
  ...contacts,
  ...emailAdmin,
  ...emails,
  ...followUp,
  ...inbox,
  ...interactions,
  ...interestTags,
  ...notifications,
  ...projects,
  ...push,
  ...search,
  ...tasks,
  ...users,
  ...tools,
  editNote,
};

type Action = (...args: unknown[]) => Promise<unknown>;

export function findAction(name: unknown): Action | null {
  if (typeof name !== "string" || !Object.hasOwn(ACTIONS, name)) return null;
  const action = ACTIONS[name as keyof typeof ACTIONS] as unknown;
  return typeof action === "function" ? (action as Action) : null;
}
