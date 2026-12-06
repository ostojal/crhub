import { Badge } from "@/components/ui/badge";
import {
  CAMPAIGN_STATUS_LABELS,
  LEAD_STATUS_LABELS,
} from "@/lib/campaigns/constants";
import type { CampaignStatus, LeadStatus } from "@/lib/database.types";

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const variant =
    status === "active"
      ? "default"
      : status === "draft"
        ? "outline"
        : "secondary";

  return <Badge variant={variant}>{CAMPAIGN_STATUS_LABELS[status]}</Badge>;
}

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  const variant =
    status === "replied"
      ? "default"
      : status === "bounced" || status === "error"
        ? "destructive"
        : status === "active"
          ? "outline"
          : "secondary";

  return <Badge variant={variant}>{LEAD_STATUS_LABELS[status]}</Badge>;
}
