import { Link } from "wouter";
import { useGetAgentCenter } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDollars, formatPercent } from "@/lib/format";
import { AgentStatusBadge } from "@/lib/agent-ui";
import {
  ShieldCheck,
  TrendingUp,
  GitCompareArrows,
  GraduationCap,
  ArrowRight,
  Bot,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const AGENT_META: Record<string, { icon: LucideIcon; href: string }> = {
  sentinel: { icon: ShieldCheck, href: "/agents/sentinel" },
  "rate-adjustment": { icon: TrendingUp, href: "/agents/rate-adjustment" },
  "variance-attribution": { icon: GitCompareArrows, href: "/agents/variance-attribution" },
  "outcome-learning": { icon: GraduationCap, href: "/agents/outcomes" },
};

function HeaderStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "destructive" | "warning" | "success";
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
        {label}
      </div>
      <div
        className={cn(
          "text-2xl font-mono font-semibold mt-1",
          tone === "destructive" && "text-destructive",
          tone === "warning" && "text-warning",
          tone === "success" && "text-success",
        )}
      >
        {value}
      </div>
    </div>
  );
}

export default function AgentCenter() {
  const { data, isLoading, isError } = useGetAgentCenter();

  if (isError) {
    return (
      <div className="text-sm text-destructive" data-testid="error-agent-center">
        Unable to load the Agent Center. Please refresh the page.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-3 mb-1 flex-wrap">
            <div className="bg-primary/15 p-2 rounded-md">
              <Bot className="h-5 w-5 text-primary" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Agent Center</h1>
            {data && (
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-2 py-1 bg-muted rounded">
                {data.quarterLabel}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Four reserve-intelligence agents continuously analyze the portfolio. Each computes
            live from <span className="font-mono">reserve_data</span> and{" "}
            <span className="font-mono">monthly_data</span> — drop new data and every finding
            recomputes.
          </p>
        </div>
        {data && (
          <div className="text-xs text-muted-foreground font-mono">
            Last run {new Date(data.lastRun).toLocaleString()}
          </div>
        )}
      </div>

      {/* Portfolio header stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {isLoading || !data ? (
          [...Array(6)].map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <HeaderStat
              label="Open Findings"
              value={String(data.header.openFindings)}
              tone={data.header.openFindings > 0 ? "warning" : "success"}
            />
            <HeaderStat
              label="Critical"
              value={String(data.header.criticalFindings)}
              tone={data.header.criticalFindings > 0 ? "destructive" : "success"}
            />
            <HeaderStat
              label="Approvals Needed"
              value={String(data.header.approvalsNeeded)}
              tone={data.header.approvalsNeeded > 0 ? "warning" : "success"}
            />
            <HeaderStat
              label="Assumptions At Risk"
              value={String(data.header.assumptionsAtRisk)}
              tone={data.header.assumptionsAtRisk > 0 ? "warning" : "success"}
            />
            <HeaderStat
              label="Material Exposure"
              value={formatDollars(data.header.materialExposureDollars)}
              tone={data.header.materialExposureDollars > 0 ? "destructive" : "success"}
            />
            <HeaderStat
              label="Decision Accuracy"
              value={formatPercent(data.header.decisionAccuracyPct)}
              tone="success"
            />
          </>
        )}
      </div>

      {/* Agent cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {isLoading || !data
          ? [...Array(4)].map((_, i) => <Skeleton key={i} className="h-44" />)
          : data.agents.map((agent) => {
              const meta = AGENT_META[agent.id] ?? { icon: Bot, href: "/agents" };
              const Icon = meta.icon;
              return (
                <Link key={agent.id} href={meta.href}>
                  <Card
                    className={cn(
                      "h-full cursor-pointer transition-colors hover:border-primary/40 hover:bg-muted/20 group",
                      agent.status === "ATTENTION" && "border-destructive/30",
                    )}
                    data-testid={`agent-card-${agent.id}`}
                  >
                    <CardHeader>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={cn(
                              "p-2 rounded-md shrink-0",
                              agent.status === "ATTENTION"
                                ? "bg-destructive/10 text-destructive"
                                : "bg-primary/10 text-primary",
                            )}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="text-base">{agent.name}</CardTitle>
                            <CardDescription className="text-xs">{agent.tagline}</CardDescription>
                          </div>
                        </div>
                        <AgentStatusBadge status={agent.status} />
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="text-lg font-semibold leading-snug">{agent.headline}</div>
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {agent.subline}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-border/50">
                        <span className="text-[10px] font-mono text-muted-foreground">
                          Last run {new Date(agent.lastRun).toLocaleTimeString()}
                        </span>
                        <span className="text-xs font-medium text-primary flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          Open agent <ArrowRight className="h-3 w-3" />
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
      </div>

      {/* Assumption Registry entry point */}
      <Link href="/agents/assumptions">
        <Card
          className="cursor-pointer transition-colors hover:border-primary/40 hover:bg-muted/20 group"
          data-testid="card-assumption-registry-link"
        >
          <CardContent className="flex items-center justify-between gap-4 py-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-md bg-muted text-foreground">
                <GitCompareArrows className="h-5 w-5" />
              </div>
              <div>
                <div className="font-semibold text-sm">Assumption Registry</div>
                <p className="text-xs text-muted-foreground">
                  Every product × reserve-category rate assumption, scored for drift against
                  settled actuals.
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
          </CardContent>
        </Card>
      </Link>
    </div>
  );
}
