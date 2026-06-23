import { useState } from "react";
import { Link } from "wouter";
import { useGetSentinelFindings } from "@workspace/api-client-react";
import type { SentinelFinding } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDollars } from "@/lib/format";
import { SeverityBadge, FINDING_TYPE_ICON, formatCategory } from "@/lib/agent-ui";
import { ShieldCheck, ArrowRight, ArrowLeft, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

function FindingTypeCell({ type, label }: { type: string; label: string }) {
  const Icon = FINDING_TYPE_ICON[type] ?? ShieldAlert;
  return (
    <div className="flex items-center gap-2">
      <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
      <span className="text-xs font-medium">{label}</span>
    </div>
  );
}

export default function Sentinel() {
  const { data, isLoading, isError } = useGetSentinelFindings();
  const [selected, setSelected] = useState<SentinelFinding | null>(null);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <Link
          href="/agents"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-2"
        >
          <ArrowLeft className="h-3 w-3" /> Agent Center
        </Link>
        <div className="flex items-center gap-3 mb-1 flex-wrap">
          <div className="bg-primary/15 p-2 rounded-md">
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Reserve Sentinel</h1>
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl">
          A rules engine that runs five checks across every product and reserve category each
          close — sustained rate drift, material shocks, quarter-close risk, offset risk, and
          forecast staleness. Findings are computed live; click any row for the evidence.
        </p>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {isLoading || !data ? (
          [...Array(4)].map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <Stat label="Checks Run" value={String(data.checksRun)} />
            <Stat label="Critical" value={String(data.bySeverity.critical)} tone="destructive" />
            <Stat label="High" value={String(data.bySeverity.high)} tone="warning" />
            <Stat label="Medium" value={String(data.bySeverity.medium)} />
          </>
        )}
      </div>

      {isError ? (
        <div className="text-sm text-destructive" data-testid="error-sentinel">
          Unable to load Sentinel findings. Please refresh.
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Findings</CardTitle>
            <CardDescription>
              Sorted by severity then dollar magnitude. Each finding traces to underlying alerts.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="w-[90px]">Severity</TableHead>
                  <TableHead>Check</TableHead>
                  <TableHead>Finding</TableHead>
                  <TableHead className="text-right">Metric</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading || !data ? (
                  [...Array(6)].map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-64" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-5 w-16 ml-auto" /></TableCell>
                      <TableCell></TableCell>
                    </TableRow>
                  ))
                ) : data.findings.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                      No findings — the portfolio is within thresholds this quarter.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.findings.map((f) => (
                    <TableRow
                      key={f.id}
                      role="button"
                      tabIndex={0}
                      className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      onClick={() => setSelected(f)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(f);
                        }
                      }}
                      data-testid={`finding-row-${f.id}`}
                    >
                      <TableCell><SeverityBadge severity={f.severity} /></TableCell>
                      <TableCell><FindingTypeCell type={f.type} label={f.typeLabel} /></TableCell>
                      <TableCell className="text-sm">{f.title}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{f.metricValue}</TableCell>
                      <TableCell>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <FindingSheet finding={selected} onClose={() => setSelected(null)} />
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
  tone?: "destructive" | "warning";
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
        )}
      >
        {value}
      </div>
    </div>
  );
}

function FindingSheet({
  finding,
  onClose,
}: {
  finding: SentinelFinding | null;
  onClose: () => void;
}) {
  const open = finding !== null;
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto" data-testid="sheet-finding">
        {finding && (
          <>
            <SheetHeader>
              <div className="flex items-center gap-2 flex-wrap">
                <SeverityBadge severity={finding.severity} />
                <Badge variant="outline" className="text-[10px] font-mono uppercase">
                  {finding.typeLabel}
                </Badge>
              </div>
              <SheetTitle className="mt-2">{finding.title}</SheetTitle>
              <SheetDescription>{finding.detail}</SheetDescription>
            </SheetHeader>

            <div className="px-4 pb-6 space-y-5 mt-4">
              <div className="flex items-baseline justify-between border-b border-border/40 pb-2">
                <span className="text-xs uppercase tracking-wider text-muted-foreground font-mono">
                  {finding.metricLabel}
                </span>
                <span className="text-lg font-mono font-semibold">{finding.metricValue}</span>
              </div>

              {(finding.productCode || finding.reserveCategoryLabel) && (
                <div className="flex flex-wrap gap-1">
                  {finding.productName && (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {finding.productName} ({finding.productCode})
                    </Badge>
                  )}
                  {finding.reserveCategoryLabel && (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {finding.reserveCategoryLabel}
                    </Badge>
                  )}
                </div>
              )}

              {finding.evidence.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-2">
                    Evidence (monthly)
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Month</TableHead>
                        <TableHead className="text-xs text-right">Actual</TableHead>
                        <TableHead className="text-xs text-right">Forecast</TableHead>
                        <TableHead className="text-xs text-right">Drift</TableHead>
                        <TableHead className="text-xs text-right">Variance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {finding.evidence.map((e) => (
                        <TableRow key={e.month}>
                          <TableCell className="text-xs font-mono">{e.monthLabel}</TableCell>
                          <TableCell className="text-xs font-mono text-right">
                            {e.actualRatePct.toFixed(1)}%
                          </TableCell>
                          <TableCell className="text-xs font-mono text-right">
                            {e.forecastRatePct.toFixed(1)}%
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-xs font-mono text-right",
                              e.driftBps > 0 ? "text-destructive" : "text-success",
                            )}
                          >
                            {e.driftBps > 0 ? "+" : ""}
                            {Math.round(e.driftBps)}bps
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-xs font-mono text-right",
                              e.varianceDollars > 0 ? "text-destructive" : "text-success",
                            )}
                          >
                            {e.varianceDollars > 0 ? "+" : ""}
                            {formatDollars(e.varianceDollars)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div className="rounded-md border border-primary/30 bg-primary/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-primary font-mono mb-1">
                  Recommended Action
                </div>
                <p className="text-sm text-foreground/90">{finding.recommendedAction}</p>
              </div>

              {finding.alertIds.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-2">
                    Linked Alerts ({finding.alertIds.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {finding.alertIds.map((id) => (
                      <Link
                        key={id}
                        href={`/alerts/${id}`}
                        className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:border-primary/40"
                        data-testid={`finding-alert-link-${id}`}
                      >
                        Alert #{id} <ArrowRight className="h-3 w-3" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
