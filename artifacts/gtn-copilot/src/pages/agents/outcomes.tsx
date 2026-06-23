import { Link } from "wouter";
import { useGetOutcomeLearning } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDollars } from "@/lib/format";
import { QualityBadge } from "@/lib/agent-ui";
import { GraduationCap, ArrowLeft, ArrowUp, ArrowDown, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

function ActionIcon({ action }: { action: string }) {
  if (action === "INCREASE") return <ArrowUp className="h-3.5 w-3.5 text-destructive" />;
  if (action === "RELEASE") return <ArrowDown className="h-3.5 w-3.5 text-success" />;
  return <Minus className="h-3.5 w-3.5 text-muted-foreground" />;
}

export default function Outcomes() {
  const { data, isLoading, isError } = useGetOutcomeLearning();

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/agents"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-2"
        >
          <ArrowLeft className="h-3 w-3" /> Agent Center
        </Link>
        <div className="flex items-center gap-3 mb-1 flex-wrap">
          <div className="bg-primary/15 p-2 rounded-md">
            <GraduationCap className="h-5 w-5 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Outcome Learning Agent</h1>
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl">
          The feedback loop. Every approved reserve decision is scored against what actually
          happened — was it correct, over-reserved, or under-reserved? The resulting accuracy and
          residual drift feed the confidence scores the Rate Adjustment agent shows you.
        </p>
      </div>

      {isError ? (
        <div className="text-sm text-destructive" data-testid="error-outcomes">
          Unable to load outcome learning. Please refresh.
        </div>
      ) : (
        <>
          {/* Accuracy hero */}
          <Card data-testid="card-accuracy">
            <CardHeader>
              <CardTitle className="text-base">Decision Accuracy</CardTitle>
              <CardDescription>
                Share of evaluated decisions that landed within tolerance of the actual outcome.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading || !data ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <div className="space-y-4">
                  <div className="flex items-end gap-3">
                    <span className="text-4xl font-mono font-bold text-success">
                      {Math.round(data.stats.accuracyPct)}%
                    </span>
                    <span className="text-sm text-muted-foreground mb-1">
                      {data.stats.correct} of {data.stats.total - data.stats.stillEvaluating}{" "}
                      evaluated decisions correct
                    </span>
                  </div>
                  <Progress value={data.stats.accuracyPct} className="h-2" />
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2">
                    <Stat label="Total" value={String(data.stats.total)} />
                    <Stat label="Correct" value={String(data.stats.correct)} tone="success" />
                    <Stat
                      label="Over-reserved"
                      value={String(data.stats.overReserved)}
                      tone={data.stats.overReserved > 0 ? "warning" : undefined}
                    />
                    <Stat
                      label="Under-reserved"
                      value={String(data.stats.underReserved)}
                      tone={data.stats.underReserved > 0 ? "destructive" : undefined}
                    />
                    <Stat
                      label="Avg Residual Drift"
                      value={`${Math.round(data.stats.avgResidualDriftBps)}bps`}
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Outcome ledger */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Decision Ledger</CardTitle>
              <CardDescription>
                Approved decisions, the action taken, and how reserves actually settled afterward.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>Quarter</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Residual Drift</TableHead>
                    <TableHead className="w-[130px]">Quality</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading || !data ? (
                    [...Array(4)].map((_, i) => (
                      <TableRow key={i}>
                        {[...Array(6)].map((_, j) => (
                          <TableCell key={j}><Skeleton className="h-5 w-full" /></TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : data.outcomes.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                        No scored decisions yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.outcomes.map((o) => (
                      <TableRow key={o.id} data-testid={`outcome-row-${o.id}`}>
                        <TableCell className="font-mono text-xs">{o.quarterLabel}</TableCell>
                        <TableCell className="font-medium text-sm">
                          {o.productName}
                          <span className="block text-[10px] text-muted-foreground font-mono font-normal">
                            {o.productCode} · {o.reserveCategoryLabel}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5 text-sm">
                            <ActionIcon action={o.approvedAction} />
                            {o.approvedAction}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-sm">
                          {formatDollars(o.approvedAmountDollars)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-mono text-sm",
                            Math.abs(o.varianceAfterDecisionBps) >= 100
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {o.varianceAfterDecisionBps > 0 ? "+" : ""}
                          {Math.round(o.varianceAfterDecisionBps)}bps
                        </TableCell>
                        <TableCell>
                          <QualityBadge quality={o.decisionQuality} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "destructive" | "warning" | "success";
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
        {label}
      </div>
      <div
        className={cn(
          "text-xl font-mono font-semibold mt-1",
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
