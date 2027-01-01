import type { NavIcon as NavIconName } from "@/lib/nav";
import {
  AtSignIcon,
  BuildingIcon,
  ChartColumnIcon,
  FolderKanbanIcon,
  HistoryIcon,
  InboxIcon,
  LayoutTemplateIcon,
  ListChecksIcon,
  MailIcon,
  MegaphoneIcon,
  SparklesIcon,
  TagsIcon,
  Trash2Icon,
  UserCogIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<NavIconName, LucideIcon> = {
  contacts: UsersIcon,
  companies: BuildingIcon,
  emails: MailIcon,
  campaigns: MegaphoneIcon,
  inbox: InboxIcon,
  tasks: ListChecksIcon,
  analytics: ChartColumnIcon,
  accounts: AtSignIcon,
  users: UserCogIcon,
  templates: LayoutTemplateIcon,
  projects: FolderKanbanIcon,
  categories: TagsIcon,
  tags: SparklesIcon,
  history: HistoryIcon,
  trash: Trash2Icon,
};

export function NavIcon({
  name,
  className,
}: {
  name: NavIconName;
  className?: string;
}) {
  const Icon = ICONS[name];
  return <Icon className={className} aria-hidden />;
}
