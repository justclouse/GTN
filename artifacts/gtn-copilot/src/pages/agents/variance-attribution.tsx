import { useState } from "react";
import { Link } from "wouter";
import { useGetVarianceAttributions } from "@workspace/api-client-react";
import type { VarianceAttribution } from "@workspace/api-client-react";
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
import { SeverityBadge, ConfidenceBadge } from "@/lib/agent-ui";
import { GitCompareArrows, ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export default function VarianceAttribution() {
  const { data, isLoading, isError } = useGetVarianceAttributions();
  const [selected, setSelected] = useState<VarianceAttribution | null>(null);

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
            <GitCompareArrows className="h-5 w-5 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Variance Attribution Agent</h1>
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl">
          For every material variance, this agent decomposes the dollars into their drivers — rate,
          volume, mix, and timing — names the primary cause, nets out offsets, and writes a plain
          finance interpretation. Click a row for the full decomposition.
        </p>
      </div>

      {isError ? (
        <div className="text-sm text-destructive" data-testid="error-variance-attr">
          Unable to load variance attributions. Please refresh.
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Material Variances</CardTitle>
            <CardDescription>
              Sorted by absolute variance. Each row decomposes to drivers that reconcile to the
              total.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="w-[80px]">Severity</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Primary Driver</TableHead>
                  <TableHead className="text-right">Variance</TableHead>
                  <TableHead className="text-right">Confidence</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i}>
                      {[...Array(7)].map((_, j) => (
                        <TableCell key={j}><Skeleton className="h-5 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (data ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                      No material variances to attribute this period.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data ?? []).map((v) => (
                    <TableRow
                      key={v.alertId}
                      role="button"
                      tabIndex={0}
                      className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      onClick={() => setSelected(v)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(v);
                        }
                      }}
                      data-testid={`variance-row-${v.alertId}`}
                    >
                      <TableCell><SeverityBadge severity={v.severity} /></TableCell>
                      <TableCell className="font-medium">
                        {v.productName}
                        <span className="block text-[10px] text-muted-foreground font-mono font-normal">
                          {v.productCode} · {v.monthLabel}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{v.reserveCategoryLabel}</TableCell>
                      <TableCell className="text-sm">
                        {v.primaryDriver.label}
                        <span className="block text-[10px] text-muted-foreground font-mono font-normal">
                          {Math.round(v.primaryDriver.pctOfTotal)}% of variance
                        </span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-mono text-sm font-semibold",
                          v.totalVarianceDollars > 0 ? "text-destructive" : "text-success",
                        )}
                      >
                        {v.totalVarianceDollars > 0 ? "+" : ""}
                        {formatDollars(v.totalVarianceDollars)}
                      </TableCell>
                      <TableCell className="text-right">
                        <ConfidenceBadge confidence={v.confidence} />
                      </TableCell>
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

      <AttributionSheet attribution={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function DriverRow({
  label,
  dollars,
  pct,
}: {
  label: string;
  dollars: number;
  pct: number;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-sm">{label}</span>
      <div className="flex items-center gap-3">
        <span className="text-[10px] font-mono text-muted-foreground">
          {Math.round(pct)}%
        </span>
        <span
          className={cn(
            "text-sm font-mono font-semibold w-24 text-right",
            dollars > 0 ? "text-destructive" : "text-success",
          )}
        >
          {dollars > 0 ? "+" : ""}
          {formatDollars(dollars)}
        </span>
      </div>
    </div>
  );
}

function AttributionSheet({
  attribution,
  onClose,
}: {
  attribution: VarianceAttribution | null;
  onClose: () => void;
}) {
  const open = attribution !== null;
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto" data-testid="sheet-attribution">
        {attribution && (
          <>
            <SheetHeader>
              <div className="flex items-center gap-2 flex-wrap">
                <SeverityBadge severity={attribution.severity} />
                <ConfidenceBadge confidence={attribution.confidence} />
              </div>
              <SheetTitle className="mt-2">
                {attribution.productName} · {attribution.reserveCategoryLabel}
              </SheetTitle>
              <SheetDescription>
                {attribution.monthLabel} · {attribution.quarter}
              </SheetDescription>
            </SheetHeader>

            <div className="px-4 pb-6 space-y-5 mt-4">
              <div className="flex items-baseline justify-between border-b border-border/40 pb-2">
                <span className="text-xs uppercase tracking-wider text-muted-foreground font-mono">
                  Total Variance
                </span>
                <span
                  className={cn(
                    "text-lg font-mono font-semibold",
                    attribution.totalVarianceDollars > 0 ? "text-destructive" : "text-success",
                  )}
                >
                  {attribution.totalVarianceDollars > 0 ? "+" : ""}
                  {formatDollars(attribution.totalVarianceDollars)} (
                  {attribution.variancePct.toFixed(1)}%)
                </span>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-1">
                  Primary Driver
                </div>
                <DriverRow
                  label={attribution.primaryDriver.label}
                  dollars={attribution.primaryDriver.dollars}
                  pct={attribution.primaryDriver.pctOfTotal}
                />
              </div>

              {attribution.secondaryDrivers.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-1">
                    Secondary Drivers
                  </div>
                  {attribution.secondaryDrivers.map((d) => (
                    <DriverRow key={d.key} label={d.label} dollars={d.dollars} pct={d.pctOfTotal} />
                  ))}
                </div>
              )}

              {attribution.offsets.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-1">
                    Offsets
                  </div>
                  {attribution.offsets.map((d) => (
                    <DriverRow key={d.key} label={d.label} dollars={d.dollars} pct={d.pctOfTotal} />
                  ))}
                </div>
              )}

              {attribution.rateChangeReason && (
                <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1">
                  {attribution.rateDriftType && (
                    <Badge variant="outline" className="text-[10px] font-mono uppercase">
                      {attribution.rateDriftType}
                    </Badge>
                  )}
                  <p className="text-xs text-foreground/90">{attribution.rateChangeReason}</p>
                </div>
              )}

              <Section title="What Happened" body={attribution.whatHappened} />
              <Section title="Finance Interpretation" body={attribution.financeInterpretation} />
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-primary font-mono mb-1">
                  Recommended Follow-up
                </div>
                <p className="text-sm text-foreground/90">{attribution.recommendedFollowUp}</p>
              </div>

              <Link
                href={`/alerts/${attribution.alertId}`}
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
                data-testid={`attribution-alert-link-${attribution.alertId}`}
              >
                View full alert #{attribution.alertId} <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-1">
        {title}
      </div>
      <p className="text-sm text-foreground/90 leading-relaxed">{body}</p>
    </div>
  );
}
