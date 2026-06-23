import { Link, useLocation } from "wouter";
import { useGetRateRecommendations } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDollars } from "@/lib/format";
import { ConfidenceBadge, RecStatusBadge, formatBps } from "@/lib/agent-ui";
import { TrendingUp, ArrowLeft, ArrowRight, ArrowUp, ArrowDown } from "lucide-react";
import { cn } from "@/lib/utils";

export default function RateAdjustment() {
  const { data, isLoading, isError } = useGetRateRecommendations();
  const [, setLocation] = useLocation();

  const open = (data ?? []).filter((r) => r.status === "OPEN").length;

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
            <TrendingUp className="h-5 w-5 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Rate Adjustment Agent</h1>
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl">
          When a reserve assumption sustains a material drift, this agent proposes a specific
          forecast-rate change — sized from realized actuals, with the catch-up dollars, forward
          impact, linked business event, and a confidence score grounded in prior decisions.
        </p>
      </div>

      {isError ? (
        <div className="text-sm text-destructive" data-testid="error-rate-recs">
          Unable to load rate recommendations. Please refresh.
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              Recommendations
              {open > 0 && (
                <span className="text-[10px] font-mono uppercase tracking-wider text-primary bg-primary/10 border border-primary/30 rounded px-2 py-0.5">
                  {open} awaiting decision
                </span>
              )}
            </CardTitle>
            <CardDescription>
              Sorted by catch-up magnitude. Click a row for full evidence and to accept, dismiss,
              or send for review.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Rate Move</TableHead>
                  <TableHead className="text-right">Catch-up</TableHead>
                  <TableHead className="text-right">Confidence</TableHead>
                  <TableHead className="w-[140px]">Status</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(3)].map((_, i) => (
                    <TableRow key={i}>
                      {[...Array(7)].map((_, j) => (
                        <TableCell key={j}><Skeleton className="h-5 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (data ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                      No rate adjustments recommended — all assumptions are within tolerance.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data ?? []).map((r) => {
                    const isIncrease = r.action === "INCREASE";
                    return (
                      <TableRow
                        key={r.recKey}
                        role="button"
                        tabIndex={0}
                        className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        onClick={() =>
                          setLocation(
                            `/agents/rate-adjustment/${r.productCode}/${r.reserveCategory}`,
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setLocation(
                              `/agents/rate-adjustment/${r.productCode}/${r.reserveCategory}`,
                            );
                          }
                        }}
                        data-testid={`rate-rec-row-${r.recKey}`}
                      >
                        <TableCell className="font-medium">
                          {r.productName}
                          <span className="block text-[10px] text-muted-foreground font-mono font-normal">
                            {r.productCode}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm">{r.reserveCategoryLabel}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5 font-mono text-sm">
                            <span className="text-muted-foreground">
                              {r.currentForecastRatePct.toFixed(1)}%
                            </span>
                            {isIncrease ? (
                              <ArrowUp className="h-3 w-3 text-destructive" />
                            ) : (
                              <ArrowDown className="h-3 w-3 text-success" />
                            )}
                            <span className={cn("font-semibold", isIncrease ? "text-destructive" : "text-success")}>
                              {r.recommendedRatePct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-muted-foreground">
                            {formatBps(r.changeBps)}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-sm font-semibold">
                          {formatDollars(r.catchUpDollars)}
                        </TableCell>
                        <TableCell className="text-right">
                          <ConfidenceBadge confidence={r.confidence} />
                        </TableCell>
                        <TableCell>
                          <RecStatusBadge status={r.status} />
                        </TableCell>
                        <TableCell>
                          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
