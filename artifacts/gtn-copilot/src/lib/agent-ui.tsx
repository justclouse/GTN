import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import {
  ShieldAlert,
  Zap,
  CalendarClock,
  GitCompareArrows,
  Clock3,
  type LucideIcon,
} from "lucide-react";

// ────────────────────────────────────────────────────────────────────────
// Shared formatting + presentation helpers for the Reserve Intelligence
// agent surfaces. Keep all agent visual vocabulary (severity colors, status
// chips, finding-type icons) in one place so every agent page stays consistent.
// ────────────────────────────────────────────────────────────────────────

export function formatCategory(name: string): string {
  return name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatBps(bps: number): string {
  const sign = bps > 0 ? "+" : "";
  return `${sign}${Math.round(bps)}bps`;
}

// Severity chip — shared by Sentinel findings and agent-finding lists.
export function SeverityBadge({ severity }: { severity: string }) {
  const s = severity.toLowerCase();
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] uppercase font-mono tracking-wider",
        s === "critical" && "border-destructive/50 text-destructive bg-destructive/5",
        s === "high" && "border-orange-500/50 text-orange-500 bg-orange-500/5",
        s === "medium" && "border-warning/50 text-warning bg-warning/5",
      )}
      data-testid={`severity-${s}`}
    >
      {severity}
    </Badge>
  );
}

// Agent operational status — ATTENTION (needs human), ACTIVE (working), NOMINAL (quiet).
export function AgentStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    ATTENTION: {
      label: "Attention",
      cls: "border-destructive/50 text-destructive bg-destructive/5",
    },
    ACTIVE: {
      label: "Active",
      cls: "border-primary/50 text-primary bg-primary/5",
    },
    NOMINAL: {
      label: "Nominal",
      cls: "border-success/50 text-success bg-success/5",
    },
  };
  const meta = map[status] ?? { label: status, cls: "border-border text-muted-foreground" };
  return (
    <Badge
      variant="outline"
      className={cn("text-[10px] uppercase font-mono tracking-wider gap-1", meta.cls)}
      data-testid={`agent-status-${status}`}
    >
      <span className="text-[8px]">●</span>
      {meta.label}
    </Badge>
  );
}

// Assumption registry status chip.
export function AssumptionStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    ACTION_NEEDED: {
      label: "Action Needed",
      cls: "border-destructive/50 text-destructive bg-destructive/5",
    },
    WATCH: { label: "Watch", cls: "border-warning/50 text-warning bg-warning/5" },
    STABLE: { label: "Stable", cls: "border-success/40 text-success bg-success/5" },
  };
  const meta = map[status] ?? { label: status, cls: "border-border text-muted-foreground" };
  return (
    <Badge
      variant="outline"
      className={cn("text-[10px] uppercase font-mono tracking-wider", meta.cls)}
      data-testid={`assumption-status-${status}`}
    >
      {meta.label}
    </Badge>
  );
}

// Confidence chip — shared by Rate Adjustment + Variance Attribution.
export function ConfidenceBadge({ confidence }: { confidence: string }) {
  const c = confidence.toLowerCase();
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] uppercase font-mono tracking-wider",
        c === "high" && "border-success/40 text-success bg-success/5",
        c === "medium" && "border-warning/50 text-warning bg-warning/5",
        c === "low" && "border-muted-foreground/40 text-muted-foreground",
      )}
    >
      {confidence} confidence
    </Badge>
  );
}

// Rate-recommendation decision status chip.
export function RecStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    OPEN: { label: "Awaiting Decision", cls: "border-primary/50 text-primary bg-primary/5" },
    ACCEPTED: { label: "Accepted", cls: "border-success/40 text-success bg-success/5" },
    DISMISSED: {
      label: "Dismissed",
      cls: "border-muted-foreground/40 text-muted-foreground line-through",
    },
    IN_REVIEW: { label: "In Review", cls: "border-warning/50 text-warning bg-warning/5" },
  };
  const meta = map[status] ?? { label: status, cls: "border-border text-muted-foreground" };
  return (
    <Badge
      variant="outline"
      className={cn("text-[10px] uppercase font-mono tracking-wider", meta.cls)}
      data-testid={`rec-status-${status}`}
    >
      {meta.label}
    </Badge>
  );
}

// Decision-quality chip for Outcome Learning.
export function QualityBadge({ quality }: { quality: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    CORRECT: { label: "Correct", cls: "border-success/40 text-success bg-success/5" },
    OVER_RESERVED: {
      label: "Over-reserved",
      cls: "border-orange-500/50 text-orange-500 bg-orange-500/5",
    },
    UNDER_RESERVED: {
      label: "Under-reserved",
      cls: "border-destructive/50 text-destructive bg-destructive/5",
    },
    STILL_EVALUATING: {
      label: "Evaluating",
      cls: "border-muted-foreground/40 text-muted-foreground",
    },
  };
  const meta = map[quality] ?? { label: quality, cls: "border-border text-muted-foreground" };
  return (
    <Badge
      variant="outline"
      className={cn("text-[10px] uppercase font-mono tracking-wider", meta.cls)}
      data-testid={`quality-${quality}`}
    >
      {meta.label}
    </Badge>
  );
}

// Sentinel finding-type → icon mapping.
export const FINDING_TYPE_ICON: Record<string, LucideIcon> = {
  SUSTAINED_RATE_DRIFT: GitCompareArrows,
  MATERIAL_SHOCK: Zap,
  QUARTER_CLOSE_RISK: CalendarClock,
  OFFSET_RISK: ShieldAlert,
  FORECAST_STALENESS: Clock3,
};
