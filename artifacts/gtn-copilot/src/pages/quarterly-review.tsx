import { useState } from "react";
import { Link } from "wouter";
import { useGetQuarterlyReview } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  ArrowDown,
  ArrowUp,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Minus,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

function ActionBadge({ action }: { action: string }) {
  if (action === "INCREASE") {
    return (
      <span className="inline-flex items-center gap-1 text-destructive font-semibold text-xs">
        <ArrowUp className="h-3 w-3" /> INCREASE
      </span>
    );
  }
  if (action === "RELEASE") {
    return (
      <span className="inline-flex items-center gap-1 text-success font-semibold text-xs">
        <ArrowDown className="h-3 w-3" /> RELEASE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground font-semibold text-xs">
      <Minus className="h-3 w-3" /> NO CHANGE
    </span>
  );
}

function CategoryLabel({ name }: { name: string }) {
  return <span>{name.replace(/_/g, " ")}</span>;
}

export default function QuarterlyReview() {
  const [selectedQuarter, setSelectedQuarter] = useState<string | undefined>(undefined);

  const { data, isLoading } = useGetQuarterlyReview(
    selectedQuarter ? { quarter: selectedQuarter } : undefined
  );

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  const isIncrease = data.netAction.action === "INCREASE";
  const isRelease = data.netAction.action === "RELEASE";
  const isNoChange = data.netAction.action === "NO_CHANGE";

  return (
    <div className="space-y-6">
      {/* Header + quarter selector */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="bg-primary/20 p-2 rounded-md">
              <ClipboardList className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">Quarterly Reserve Review</h2>
            {data.isCurrent ? (
              <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                CURRENT QUARTER
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px]">
                HISTORICAL
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Portfolio-level reserve adjustment review for <span className="font-medium text-foreground">{data.label}</span>.
            One number, the drivers behind it, and the action.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CalendarRange className="h-4 w-4 text-muted-foreground" />
          <Select
            value={data.quarter}
            onValueChange={(v) => setSelectedQuarter(v)}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...data.availableQuarters].reverse().map((q) => (
                <SelectItem key={q.quarter} value={q.quarter}>
                  {q.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* THE NET ACTION CARD — the single most important thing on this page */}
      <Card
        className={cn(
          "border-2",
          isIncrease && "border-destructive/40 bg-destructive/5",
          isRelease && "border-success/40 bg-success/5",
          isNoChange && "border-border bg-muted/20"
        )}
      >
        <CardHeader>
          <CardDescription className="text-xs uppercase tracking-wider">
            Net Quarterly Action — {data.label}
          </CardDescription>
          <div className="flex items-baseline gap-3 flex-wrap">
            <CardTitle
              className={cn(
                "text-4xl font-bold",
                isIncrease && "text-destructive",
                isRelease && "text-success",
                isNoChange && "text-foreground"
              )}
            >
              {isNoChange
                ? "No Adjustment"
                : `${isIncrease ? "INCREASE" : "RELEASE"} ${formatDollars(data.netAction.adjustmentDollars)}`}
            </CardTitle>
            {!isNoChange && (
              <span className="text-sm text-muted-foreground">
                Net Sales Impact:{" "}
                <span
                  className={cn(
                    "font-mono font-semibold",
                    data.netAction.netSalesImpact > 0 ? "text-success" : "text-destructive"
                  )}
                >
                  {data.netAction.netSalesImpact > 0 ? "+" : ""}
                  {formatDollars(data.netAction.netSalesImpact)}
                </span>
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm leading-relaxed">{data.netAction.rationale}</p>

          {/* Top drivers */}
          {data.topDrivers.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
                Top Portfolio Drivers
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {data.topDrivers.map((d, i) => {
                  const positive = d.dollars > 0;
                  return (
                    <div
                      key={i}
                      className="rounded-md border border-border bg-card p-3 flex items-center justify-between"
                    >
                      <div className="text-xs font-medium">{d.label}</div>
                      <div
                        className={cn(
                          "font-mono text-sm font-semibold",
                          positive ? "text-destructive" : "text-success"
                        )}
                      >
                        {positive ? "+" : ""}
                        {formatDollars(d.dollars)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Portfolio totals strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wider">Gross Sales</div>
          <div className="text-xl font-mono font-semibold mt-1">{formatDollars(data.portfolio.grossSales)}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wider">Reserves (Forecast)</div>
          <div className="text-xl font-mono font-semibold mt-1">{formatDollars(data.portfolio.reservesForecast)}</div>
          <div className="text-[10px] text-muted-foreground font-mono mt-0.5">{formatPercent(data.portfolio.gtnPctForecast)} GTN</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wider">Reserves (Actual)</div>
          <div className="text-xl font-mono font-semibold mt-1">{formatDollars(data.portfolio.reservesActual)}</div>
          <div className="text-[10px] text-muted-foreground font-mono mt-0.5">{formatPercent(data.portfolio.gtnPctActual)} GTN</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wider">Net Sales (Actual)</div>
          <div className="text-xl font-mono font-semibold mt-1">{formatDollars(data.portfolio.netSalesActual)}</div>
          <div
            className={cn(
              "text-[10px] font-mono mt-0.5",
              data.portfolio.netSalesActual >= data.portfolio.netSalesForecast ? "text-success" : "text-destructive"
            )}
          >
            vs forecast {data.portfolio.netSalesActual >= data.portfolio.netSalesForecast ? "+" : ""}
            {formatDollars(data.portfolio.netSalesActual - data.portfolio.netSalesForecast)}
          </div>
        </div>
      </div>

      {/* Breakdowns side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">By Product</CardTitle>
            <CardDescription>Where the variance is concentrated</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Variance</TableHead>
                  <TableHead className="text-right">vs Forecast</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.byProduct.map((p) => (
                  <TableRow key={p.productCode}>
                    <TableCell className="font-mono font-semibold">{p.productCode}</TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-mono",
                        p.varianceDollars > 0 ? "text-destructive" : p.varianceDollars < 0 ? "text-success" : ""
                      )}
                    >
                      {p.varianceDollars > 0 ? "+" : ""}
                      {formatDollars(p.varianceDollars)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">
                      {p.variancePct > 0 ? "+" : ""}
                      {formatPercent(p.variancePct)}
                    </TableCell>
                    <TableCell className="text-right">
                      <ActionBadge action={p.action} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">By Reserve Category</CardTitle>
            <CardDescription>Which categories drove the swing</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Variance</TableHead>
                  <TableHead className="text-right">vs Forecast</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.byCategory.map((c) => (
                  <TableRow key={c.reserveCategory}>
                    <TableCell className="text-sm">
                      <CategoryLabel name={c.reserveCategory} />
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-mono",
                        c.varianceDollars > 0 ? "text-destructive" : c.varianceDollars < 0 ? "text-success" : ""
                      )}
                    >
                      {c.varianceDollars > 0 ? "+" : ""}
                      {formatDollars(c.varianceDollars)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">
                      {c.variancePct > 0 ? "+" : ""}
                      {formatPercent(c.variancePct)}
                    </TableCell>
                    <TableCell className="text-right">
                      <ActionBadge action={c.action} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Underlying alerts driving this */}
      {data.alerts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              Material Alerts in {data.label}
            </CardTitle>
            <CardDescription>Each one rolls up into the net action above. Click to inspect.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Variance</TableHead>
                  <TableHead className="text-right">Severity</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.alerts.map((a) => (
                  <TableRow key={a.id} className="hover:bg-muted/40 cursor-pointer">
                    <TableCell className="font-mono font-semibold">{a.productCode}</TableCell>
                    <TableCell className="text-sm">
                      <CategoryLabel name={a.reserveCategory} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground font-mono">{a.monthLabel}</TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-mono",
                        a.varianceDollars > 0 ? "text-destructive" : "text-success"
                      )}
                    >
                      {a.varianceDollars > 0 ? "+" : ""}
                      {formatDollars(a.varianceDollars)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px] uppercase",
                          a.severity === "critical" && "border-destructive/50 text-destructive",
                          a.severity === "high" && "border-orange-500/50 text-orange-500",
                          a.severity === "medium" && "border-warning/50 text-warning"
                        )}
                      >
                        {a.severity}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Link href={`/alerts/${a.id}`}>
                        <Button variant="ghost" size="sm" className="h-7 px-2">
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Decisions log */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                {data.isCurrent ? "Recommended Decision" : "Decisions Booked"} — {data.label}
              </CardTitle>
              <CardDescription>
                {data.isCurrent
                  ? "No quarter-close decisions recorded yet. Log the action above when you're ready."
                  : "What was actually booked at quarter close, with rationale."}
              </CardDescription>
            </div>
            {data.isCurrent && !isNoChange && (
              <Button size="sm" disabled className="gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                Generate Memo Draft
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {data.decisions.length === 0 ? (
            <div className="text-sm text-muted-foreground italic py-6 text-center border border-dashed border-border rounded-md">
              {data.isCurrent
                ? "Quarter still open. Recommendation above is the engine's proposed action."
                : "No decisions logged for this quarter."}
            </div>
          ) : (
            <div className="space-y-3">
              {data.decisions.map((d) => (
                <div key={d.id} className="rounded-md border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ActionBadge action={d.action} />
                      <span className="font-mono font-semibold">{formatDollars(d.amountDollars)}</span>
                      {d.productCode && (
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {d.productCode}
                        </Badge>
                      )}
                      {d.reserveCategory && (
                        <Badge variant="outline" className="text-[10px]">
                          <CategoryLabel name={d.reserveCategory} />
                        </Badge>
                      )}
                      {!d.productCode && !d.reserveCategory && (
                        <Badge variant="outline" className="text-[10px]">
                          PORTFOLIO
                        </Badge>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        d.status === "approved" && "border-success/40 text-success"
                      )}
                    >
                      {d.status.toUpperCase()}
                    </Badge>
                  </div>
                  <p className="text-sm leading-relaxed">{d.rationale}</p>
                  <div className="mt-2 text-[11px] text-muted-foreground font-mono">
                    {d.decidedBy} · {new Date(d.decidedAt).toISOString().split("T")[0]}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
