import { useState } from "react";
import { Link, useParams } from "wouter";
import {
  useGetRateRecommendation,
  useDecideRateRecommendation,
  getGetRateRecommendationQueryKey,
  getGetRateRecommendationsQueryKey,
  getGetAgentCenterQueryKey,
} from "@workspace/api-client-react";
import type { UpdateRecommendationStatusBodyStatus } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { formatDollars } from "@/lib/format";
import { ConfidenceBadge, RecStatusBadge, formatBps } from "@/lib/agent-ui";
import {
  TrendingUp,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Check,
  X,
  Eye,
  CalendarClock,
  Repeat,
  History,
} from "lucide-react";
import { cn } from "@/lib/utils";

export default function RateDetail() {
  const params = useParams();
  const productCode = params.productCode ?? "";
  const reserveCategory = params.reserveCategory ?? "";
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [pending, setPending] = useState<string | null>(null);

  const { data, isLoading, isError } = useGetRateRecommendation(productCode, reserveCategory, {
    query: {
      enabled: !!productCode && !!reserveCategory,
      queryKey: getGetRateRecommendationQueryKey(productCode, reserveCategory),
    },
  });

  const decide = useDecideRateRecommendation({
    mutation: {
      onSuccess: (_res, vars) => {
        queryClient.invalidateQueries({
          queryKey: getGetRateRecommendationQueryKey(productCode, reserveCategory),
        });
        queryClient.invalidateQueries({ queryKey: getGetRateRecommendationsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAgentCenterQueryKey() });
        const verb =
          vars.data.status === "ACCEPTED"
            ? "accepted"
            : vars.data.status === "DISMISSED"
              ? "dismissed"
              : "sent for review";
        toast({ title: `Recommendation ${verb}` });
        setPending(null);
      },
      onError: () => {
        toast({ title: "Could not update the recommendation", variant: "destructive" });
        setPending(null);
      },
    },
  });

  const act = (status: UpdateRecommendationStatusBodyStatus) => {
    setPending(status);
    decide.mutate({ productCode, reserveCategory, data: { status } });
  };

  if (isError) {
    return (
      <div className="space-y-4">
        <Link
          href="/agents/rate-adjustment"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-3 w-3" /> Rate Adjustment
        </Link>
        <div className="text-sm text-destructive" data-testid="error-rate-detail">
          Unable to load this recommendation. It may not exist.
        </div>
      </div>
    );
  }

  const isIncrease = data?.action === "INCREASE";
  const isOpen = data?.status === "OPEN";

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/agents/rate-adjustment"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-2"
        >
          <ArrowLeft className="h-3 w-3" /> Rate Adjustment
        </Link>
        <div className="flex items-center gap-3 mb-1 flex-wrap">
          <div className="bg-primary/15 p-2 rounded-md">
            <TrendingUp className="h-5 w-5 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {isLoading || !data ? "Loading…" : `${data.productName} · ${data.reserveCategoryLabel}`}
          </h1>
          {data && <RecStatusBadge status={data.status} />}
        </div>
      </div>

      {isLoading || !data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          {/* Hero recommendation */}
          <Card
            className={cn(
              "border-2",
              isIncrease ? "border-destructive/40 bg-destructive/5" : "border-success/40 bg-success/5",
            )}
            data-testid="card-rate-hero"
          >
            <CardHeader>
              <CardDescription className="text-xs uppercase tracking-wider">
                Recommended Action — {data.quarter}
              </CardDescription>
              <div className="flex items-baseline gap-3 flex-wrap">
                <CardTitle
                  className={cn(
                    "text-3xl font-bold flex items-center gap-2",
                    isIncrease ? "text-destructive" : "text-success",
                  )}
                >
                  {isIncrease ? <ArrowUp className="h-7 w-7" /> : <ArrowDown className="h-7 w-7" />}
                  {data.action} rate to {data.recommendedRatePct.toFixed(1)}%
                </CardTitle>
                <span className="text-sm text-muted-foreground font-mono">
                  from {data.currentForecastRatePct.toFixed(1)}% ({formatBps(data.changeBps)})
                </span>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm leading-relaxed text-foreground/90">{data.rationale}</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Mini label="Catch-up Booking" value={formatDollars(data.catchUpDollars)} strong />
                <Mini
                  label="Forward / Quarter"
                  value={formatDollars(data.forwardQuarterlyImpactDollars)}
                />
                <Mini
                  label="Net Sales Impact"
                  value={`${data.netSalesImpactDollars > 0 ? "+" : ""}${formatDollars(data.netSalesImpactDollars)}`}
                  tone={data.netSalesImpactDollars >= 0 ? "success" : "destructive"}
                />
                <Mini label="Months Sustained" value={String(data.monthsSustained)} />
              </div>

              <div className="flex items-center gap-2 flex-wrap pt-2">
                <ConfidenceBadge confidence={data.confidence} />
                <span className="text-xs text-muted-foreground">{data.confidenceReason}</span>
              </div>
            </CardContent>
          </Card>

          {/* Decision actions */}
          <Card data-testid="card-rate-decision">
            <CardHeader>
              <CardTitle className="text-base">Decision</CardTitle>
              <CardDescription>
                {isOpen
                  ? "Record your call. The decision is stored as an overlay and reflected across the Agent Center."
                  : `Last decision: ${data.statusBy ?? "—"}${data.statusAtLabel ? ` · ${data.statusAtLabel}` : ""}${data.statusNote ? ` — "${data.statusNote}"` : ""}`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  onClick={() => act("ACCEPTED")}
                  disabled={decide.isPending}
                  className="gap-1.5"
                  data-testid="button-accept-rec"
                >
                  <Check className="h-3.5 w-3.5" />
                  {pending === "ACCEPTED" ? "Saving…" : "Accept"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => act("IN_REVIEW")}
                  disabled={decide.isPending}
                  className="gap-1.5"
                  data-testid="button-review-rec"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {pending === "IN_REVIEW" ? "Saving…" : "Send for Review"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => act("DISMISSED")}
                  disabled={decide.isPending}
                  className="gap-1.5 text-muted-foreground"
                  data-testid="button-dismiss-rec"
                >
                  <X className="h-3.5 w-3.5" />
                  {pending === "DISMISSED" ? "Saving…" : "Dismiss"}
                </Button>
                {!isOpen && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => act("OPEN")}
                    disabled={decide.isPending}
                    className="gap-1.5 text-muted-foreground ml-auto"
                    data-testid="button-reopen-rec"
                  >
                    Reset to Open
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Linked event */}
          {data.linkedEvent && (
            <Card data-testid="card-linked-event">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-primary" />
                  Linked Business Event
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="font-mono text-[10px] uppercase">
                    {data.linkedEvent.eventType}
                  </Badge>
                  <span className="text-xs text-muted-foreground font-mono">
                    {data.linkedEvent.eventDateLabel}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px] gap-1",
                      data.linkedEvent.recurring
                        ? "border-destructive/40 text-destructive"
                        : "border-muted-foreground/40 text-muted-foreground",
                    )}
                  >
                    <Repeat className="h-3 w-3" />
                    {data.linkedEvent.recurring ? "Recurring" : "One-time"}
                  </Badge>
                </div>
                <p className="text-sm text-foreground/90">{data.linkedEvent.description}</p>
              </CardContent>
            </Card>
          )}

          {/* Historical comparison */}
          <Card data-testid="card-historical">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <History className="h-4 w-4 text-muted-foreground" />
                What Happened Last Time
              </CardTitle>
              <CardDescription>
                Confidence is grounded in how similar past adjustments played out.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Mini label="Decisions" value={String(data.historicalComparison.decisionsConsidered)} />
                <Mini label="Correct" value={String(data.historicalComparison.correct)} tone="success" />
                <Mini
                  label="Over-reserved"
                  value={String(data.historicalComparison.overReserved)}
                  tone={data.historicalComparison.overReserved > 0 ? "destructive" : undefined}
                />
                <Mini
                  label="Under-reserved"
                  value={String(data.historicalComparison.underReserved)}
                  tone={data.historicalComparison.underReserved > 0 ? "destructive" : undefined}
                />
              </div>
              {data.historicalComparison.lesson && (
                <div className="rounded-md border border-border bg-muted/30 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-1">
                    Lesson Learned
                  </div>
                  <p className="text-sm text-foreground/90">{data.historicalComparison.lesson}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Evidence */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Evidence — Realized vs Forecast</CardTitle>
              <CardDescription>
                The realized rate is computed from settled actuals; the recommended rate is sized
                from this trailing window.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Forecast</TableHead>
                    <TableHead className="text-right">Actual</TableHead>
                    <TableHead className="text-right">Drift</TableHead>
                    <TableHead className="text-right">Variance $</TableHead>
                    <TableHead className="text-right">Gross Sales</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.evidence.map((e) => (
                    <TableRow key={e.month}>
                      <TableCell className="font-mono text-xs">{e.monthLabel}</TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        {e.forecastRatePct.toFixed(1)}%
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        {e.actualRatePct.toFixed(1)}%
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-mono text-xs font-semibold",
                          e.driftBps > 0 ? "text-destructive" : "text-success",
                        )}
                      >
                        {formatBps(e.driftBps)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-mono text-xs",
                          e.varianceDollars > 0 ? "text-destructive" : "text-success",
                        )}
                      >
                        {e.varianceDollars > 0 ? "+" : ""}
                        {formatDollars(e.varianceDollars)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {formatDollars(e.grossSalesDollars)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Mini({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone?: "success" | "destructive";
  strong?: boolean;
}) {
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
        {label}
      </div>
      <div
        className={cn(
          "font-mono mt-1",
          strong ? "text-lg font-semibold" : "text-sm font-semibold",
          tone === "success" && "text-success",
          tone === "destructive" && "text-destructive",
        )}
      >
        {value}
      </div>
    </div>
  );
}
