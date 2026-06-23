import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useGetAssumptionRegistry } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AssumptionStatusBadge, formatBps } from "@/lib/agent-ui";
import { GitCompareArrows, ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export default function Assumptions() {
  const { data, isLoading, isError } = useGetAssumptionRegistry();
  const [, setLocation] = useLocation();
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const rows = (data ?? []).filter(
    (r) => statusFilter === "all" || r.status === statusFilter,
  );

  const counts = {
    actionNeeded: (data ?? []).filter((r) => r.status === "ACTION_NEEDED").length,
    watch: (data ?? []).filter((r) => r.status === "WATCH").length,
    stable: (data ?? []).filter((r) => r.status === "STABLE").length,
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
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
            <h1 className="text-2xl font-bold tracking-tight">Assumption Registry</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Every product × reserve-category rate assumption, scored for drift between the booked
            forecast rate and settled actuals. Sorted by largest absolute drift. Click a row to
            see the drift history.
          </p>
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-48 bg-card" data-testid="select-assumption-status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="ACTION_NEEDED">Action Needed</SelectItem>
            <SelectItem value="WATCH">Watch</SelectItem>
            <SelectItem value="STABLE">Stable</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {isLoading ? (
          [...Array(3)].map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <Stat label="Action Needed" value={String(counts.actionNeeded)} tone="destructive" />
            <Stat label="Watch" value={String(counts.watch)} tone="warning" />
            <Stat label="Stable" value={String(counts.stable)} tone="success" />
          </>
        )}
      </div>

      {isError ? (
        <div className="text-sm text-destructive" data-testid="error-assumptions">
          Unable to load the Assumption Registry. Please refresh.
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assumptions</CardTitle>
            <CardDescription>
              Drift = settled actual rate − booked forecast rate, in basis points.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Forecast</TableHead>
                  <TableHead className="text-right">Actual</TableHead>
                  <TableHead className="text-right">Drift</TableHead>
                  <TableHead className="text-right">Mo. Drifting</TableHead>
                  <TableHead className="w-[120px]">Status</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(6)].map((_, i) => (
                    <TableRow key={i}>
                      {[...Array(8)].map((_, j) => (
                        <TableCell key={j}><Skeleton className="h-5 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                      No assumptions match this filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow
                      key={r.key}
                      role="button"
                      tabIndex={0}
                      className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      onClick={() =>
                        setLocation(`/agents/assumptions/${r.productCode}/${r.reserveCategory}`)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setLocation(
                            `/agents/assumptions/${r.productCode}/${r.reserveCategory}`,
                          );
                        }
                      }}
                      data-testid={`assumption-row-${r.key}`}
                    >
                      <TableCell className="font-medium">
                        {r.productName}
                        <span className="block text-[10px] text-muted-foreground font-mono font-normal">
                          {r.productCode}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{r.reserveCategoryLabel}</TableCell>
                      <TableCell className="text-right font-mono text-sm">
                        {r.currentForecastRatePct.toFixed(1)}%
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm">
                        {r.currentActualRatePct.toFixed(1)}%
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-mono text-sm font-semibold",
                          Math.abs(r.driftBps) >= 150
                            ? r.driftBps > 0
                              ? "text-destructive"
                              : "text-success"
                            : "text-muted-foreground",
                        )}
                      >
                        {formatBps(r.driftBps)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm text-muted-foreground">
                        {r.monthsDrifting}
                      </TableCell>
                      <TableCell>
                        <AssumptionStatusBadge status={r.status} />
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
