import { useMemo } from "react";
import { Link, useParams, useLocation } from "wouter";
import {
  useGetAuditPack,
  getGetAuditPackQueryKey,
  useListQuarters,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft,
  Printer,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  FileText,
  ClipboardList,
  TrendingUp,
  Clock,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ────────────────────────────────────────────────────────────────────────
// Formatting helpers
// ────────────────────────────────────────────────────────────────────────
function fmtDollars(value: number, opts?: { signed?: boolean }): string {
  const signed = opts?.signed ?? false;
  const abs = Math.abs(value);
  let body: string;
  if (abs >= 1e9) body = `$${(abs / 1e9).toFixed(2)}B`;
  else if (abs >= 1e6) body = `$${(abs / 1e6).toFixed(2)}M`;
  else if (abs >= 1e3) body = `$${(abs / 1e3).toFixed(0)}K`;
  else body = `$${abs.toFixed(0)}`;
  if (!signed || value === 0) return body;
  return value < 0 ? `–${body}` : `+${body}`;
}
function fmtPct(value: number, decimals = 1): string {
  return `${value >= 0 ? "" : ""}${value.toFixed(decimals)}%`;
}

// ────────────────────────────────────────────────────────────────────────
// Section primitives — mimic a formal financial document
// ────────────────────────────────────────────────────────────────────────
function SectionDivider() {
  return <div className="my-4 border-t-2 border-foreground/20 audit-divider" aria-hidden="true" />;
}
function SectionHeading({ num, children }: { num: string; children: React.ReactNode }) {
  return (
    <h2 className="text-[11px] font-mono tracking-[0.2em] uppercase text-muted-foreground audit-section-heading">
      § {num} &nbsp;·&nbsp; {children}
    </h2>
  );
}
function MetaRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[200px_1fr] gap-4 py-1 text-sm">
      <div className="font-mono uppercase tracking-wider text-[11px] text-muted-foreground pt-0.5">{label}</div>
      <div className="font-mono">{value}</div>
    </div>
  );
}

export default function AuditPack() {
  const params = useParams<{ quarter: string }>();
  const [, setLocation] = useLocation();
  const quarter = params.quarter;

  const { data: pack, isLoading, isError, error } = useGetAuditPack(quarter, {
    query: {
      enabled: Boolean(quarter),
      retry: false,
      queryKey: getGetAuditPackQueryKey(quarter),
    },
  });
  const { data: quartersList } = useListQuarters();

  // Only approved quarters can have an audit pack — filter the selector list
  const approvedQuarters = useMemo(
    () => (quartersList ?? []).filter((q) => q.status === "APPROVED"),
    [quartersList],
  );

  const handleQuarterChange = (q: string) => setLocation(`/audit-pack/${q}`);

  // Order matters: handle error state BEFORE the !pack catch-all so a 404
  // (e.g. typed-in URL for a non-approved quarter) doesn't sit forever
  // showing "Loading audit pack…".
  if (isError) {
    const message =
      (error as any)?.data?.error ??
      "Failed to load audit pack. The quarter may not exist or may not yet be approved.";
    return (
      <div className="audit-root mx-auto max-w-3xl px-6 py-12">
        <div className="border border-destructive/40 rounded-md p-6 bg-destructive/5">
          <h1 className="text-base font-semibold mb-2">Audit pack unavailable</h1>
          <p className="text-sm text-muted-foreground mb-4" data-testid="text-audit-pack-error">
            {message}
          </p>
          <Link href="/quarterly-review">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="h-4 w-4" />
              Back to Quarterly Review
            </Button>
          </Link>
        </div>
      </div>
    );
  }
  if (isLoading || !pack) {
    return (
      <div className="p-8 text-sm text-muted-foreground">Loading audit pack…</div>
    );
  }

  const p = pack as any;
  const exec = p.executiveSummary;
  const pos = p.portfolioPosition;
  const dec = p.varianceDecomposition;

  return (
    <div className="audit-root mx-auto max-w-5xl px-6 py-6">
      {/* ── Top toolbar (hidden in print) ─────────────────────────── */}
      <div className="audit-toolbar flex items-center justify-between gap-4 mb-6 print:hidden">
        <div className="flex items-center gap-3">
          <Link href="/quarterly-review">
            <Button variant="ghost" size="sm" className="gap-1.5" data-testid="button-back-to-quarterly-review">
              <ArrowLeft className="h-4 w-4" />
              Back to Quarterly Review
            </Button>
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Quarter</span>
          <Select value={quarter} onValueChange={handleQuarterChange}>
            <SelectTrigger className="w-44" data-testid="select-audit-quarter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {approvedQuarters.map((q) => (
                <SelectItem key={q.quarter} value={q.quarter}>
                  {q.quarterLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            onClick={() => window.print()}
            className="gap-1.5"
            data-testid="button-export-pdf"
          >
            <Printer className="h-4 w-4" />
            Export PDF
          </Button>
        </div>
      </div>

      {/* ── Document body ─────────────────────────────────────────── */}
      <article className="audit-document space-y-6 bg-card p-8 border border-border rounded-md text-foreground print:bg-white print:text-black print:border-0 print:p-0">
        {/* Decision Card — at-a-glance hero, above the document header.
            Three lines: Action / Driver / Risk. Mirrors how a Director
            would brief a VP in 10 seconds. */}
        {p.decisionCard && (
          <section
            className="border-2 border-foreground/30 rounded-md p-4 bg-muted/30 print:bg-white print:border-black"
            data-testid="card-decision-card"
          >
            <h3 className="text-[10px] font-mono uppercase tracking-[0.25em] text-muted-foreground mb-3">Decision Card</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm font-mono">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Action</div>
                <div className="font-bold text-base" data-testid="text-decision-card-action">{p.decisionCard.actionLine}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Driver</div>
                <div className="font-medium" data-testid="text-decision-card-driver">{p.decisionCard.driverLine}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Risk</div>
                <div className="font-medium" data-testid="text-decision-card-risk">{p.decisionCard.riskLine}</div>
              </div>
            </div>
          </section>
        )}

        {/* Section 1 — Document Header */}
        <SectionDivider />
        <header className="space-y-4 text-center">
          <h1 className="text-lg font-mono tracking-[0.3em] uppercase">{p.header.title}</h1>
          <h2 className="text-base font-mono tracking-[0.2em] uppercase text-muted-foreground">{p.header.subtitle}</h2>
        </header>
        <SectionDivider />

        <section className="space-y-1">
          <MetaRow label="Period" value={`${p.header.quarterLabel}  ·  ${p.header.periodRangeLabel}`} />
          <MetaRow label="Document type" value={p.header.documentType} />
          <MetaRow label="Generated" value={p.header.generatedAtLabel} />
          <MetaRow label="Generated by" value={p.header.generatedBy} />
          <MetaRow label="Document ID" value={<span data-testid="text-document-id">{p.header.documentId}</span>} />
          <MetaRow label="Classification" value={p.header.classification} />
          <MetaRow label="Prepared for" value={p.header.preparedFor} />
          <MetaRow label="Reviewing officer" value={p.header.reviewingOfficer} />
          <MetaRow
            label="Approval status"
            value={
              p.header.approvalStatus === "APPROVED" ? (
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-green-500 print:text-black" />
                  <span className="font-medium">Approved</span>
                  <span className="text-muted-foreground">·</span>
                  <span>{p.header.approvedAt ? new Date(p.header.approvedAt).toLocaleDateString() : "—"}</span>
                  <span className="text-muted-foreground">·</span>
                  <span>{p.header.reviewingOfficer}</span>
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-yellow-500 print:text-black" />
                  <span className="font-medium">{p.header.approvalStatus ?? "Pending"}</span>
                </span>
              )
            }
          />
        </section>

        {/* Section 2 — Executive Summary */}
        <SectionDivider />
        <SectionHeading num="2">Executive Summary</SectionHeading>
        <section className="space-y-2 mt-3">
          <MetaRow
            label="Net Reserve Adjustment"
            value={
              <span className="text-base font-bold" data-testid="text-net-adjustment">
                {exec.action === "INCREASE" ? "↑ INCREASE  " : exec.action === "RELEASE" ? "↓ RELEASE  " : ""}
                {fmtDollars(exec.totalAdjustmentDollars)}
              </span>
            }
          />
          <MetaRow
            label="Net Sales Impact"
            value={
              <span className={exec.netSalesImpactDollars < 0 ? "text-red-500 print:text-black" : "text-green-500 print:text-black"}>
                {fmtDollars(exec.netSalesImpactDollars, { signed: true })}
              </span>
            }
          />
          <MetaRow
            label="Materiality Assessment"
            value={
              exec.materiality.triggered ? (
                <span className="flex items-start gap-2" data-testid="text-materiality-triggered">
                  <CheckCircle2 className="h-4 w-4 text-green-500 mt-0.5 shrink-0 print:text-black" />
                  <span>
                    Triggers {exec.materiality.policyRef}.{" "}
                    {exec.materiality.triggerReasons && exec.materiality.triggerReasons.length > 0 && (
                      <span className="text-muted-foreground">
                        Threshold(s) met: {exec.materiality.triggerReasons.join("; ")}.
                      </span>
                    )}
                  </span>
                </span>
              ) : (
                <span className="flex items-start gap-2 text-muted-foreground" data-testid="text-materiality-not-triggered">
                  <span>
                    Below all {exec.materiality.policyRef} thresholds — total {fmtDollars(exec.materiality.actualDollars)} / {exec.materiality.actualPctOfReserves.toFixed(2)}% / largest single event {fmtDollars(exec.materiality.largestSingleEventDollars)}. Disclosed as supporting context.
                  </span>
                </span>
              )
            }
          />
          {exec.signalLag && (
            <MetaRow
              label="Signal Lag"
              value={
                <span className="flex items-start gap-2 text-muted-foreground" data-testid="text-signal-lag">
                  <Clock className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>{exec.signalLag.note}</span>
                </span>
              }
            />
          )}
          <MetaRow
            label="Methodology Consistency"
            value={
              exec.methodologyConsistency.consistent ? (
                <span className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-green-500 mt-0.5 shrink-0" />
                  <span>Methodology unchanged from prior 4 quarters across all categories.</span>
                </span>
              ) : (
                <span className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-yellow-500 mt-0.5 shrink-0 print:text-black" />
                  <span>
                    <span className="font-medium">Methodology change disclosed:</span>{" "}
                    {exec.methodologyConsistency.changedCategories
                      .map((c: any) => `${c.category} (${c.eventId})`)
                      .join("; ")}
                    . All other categories: methodology unchanged from prior 4 quarters.
                  </span>
                </span>
              )
            }
          />
          <MetaRow label="Decision Confidence" value={exec.decisionConfidence} />
        </section>

        {/* Scenario framing — Base / Conservative / Aggressive */}
        {exec.scenarios && exec.scenarios.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">Scenario framing</h3>
            <table className="w-full text-sm font-mono border-collapse" data-testid="table-scenarios">
              <thead>
                <tr className="border-b border-foreground/30">
                  <th className="text-left py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Scenario</th>
                  <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Adjustment</th>
                  <th className="text-left py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Risk</th>
                </tr>
              </thead>
              <tbody>
                {exec.scenarios.map((s: any) => (
                  <tr key={s.name} className="border-b border-border align-top" data-testid={`row-scenario-${s.name.toLowerCase()}`}>
                    <td className="py-2 px-2 font-bold w-32">{s.name}</td>
                    <td className="text-right py-2 px-2 w-32">{fmtDollars(s.adjustmentDollars, { signed: true })}</td>
                    <td className="py-2 px-2">
                      <div className="font-medium">{s.riskLabel}</div>
                      <div className="text-[11px] text-muted-foreground italic mt-0.5">{s.note}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-3 text-sm leading-relaxed text-muted-foreground border-l-2 border-border pl-4 italic" data-testid="text-headline-narrative">
          {exec.headlineNarrative}
        </p>

        {/* Section 3 — Portfolio Position */}
        <SectionDivider />
        <SectionHeading num="3">Portfolio Position — {p.header.quarterLabel}</SectionHeading>
        <table className="w-full text-sm font-mono mt-3 border-collapse">
          <thead>
            <tr className="border-b border-foreground/30">
              <th className="text-left py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Line</th>
              <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Forecast</th>
              <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Actual</th>
              <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Variance</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border">
              <td className="py-1.5 px-2">Gross Sales</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.grossSalesDollars)}</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.grossSalesDollars)}</td>
              <td className="text-right py-1.5 px-2 text-muted-foreground">—</td>
            </tr>
            <tr className="border-b border-border">
              <td className="py-1.5 px-2">Reserves</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.reservesForecastDollars)}</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.reservesActualDollars)}</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.reserveVarianceDollars, { signed: true })}</td>
            </tr>
            <tr className="border-b border-border">
              <td className="py-1.5 px-2">GTN Rate</td>
              <td className="text-right py-1.5 px-2">{pos.gtnPctForecast.toFixed(2)}%</td>
              <td className="text-right py-1.5 px-2">{pos.gtnPctActual.toFixed(2)}%</td>
              <td className="text-right py-1.5 px-2">{(pos.gtnPctVariance >= 0 ? "+" : "") + pos.gtnPctVariance.toFixed(2)} ppts</td>
            </tr>
            <tr className="border-b border-foreground/30 font-bold">
              <td className="py-1.5 px-2">Net Sales</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.netSalesForecastDollars)}</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.netSalesActualDollars)}</td>
              <td className="text-right py-1.5 px-2">{fmtDollars(pos.netSalesVarianceDollars, { signed: true })}</td>
            </tr>
          </tbody>
        </table>

        <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground mt-4">Reserve mix at close</h3>
        <table className="w-full text-sm font-mono mt-1 border-collapse">
          <tbody>
            {pos.categoryMix.map((c: any) => (
              <tr key={c.reserveCategory} className="border-b border-border" data-testid={`row-mix-${c.reserveCategory}`}>
                <td className="py-1 px-2 text-muted-foreground">{c.readable}</td>
                <td className="text-right py-1 px-2">{fmtDollars(c.forecastDollars)}</td>
                <td className="text-center py-1 px-2 text-muted-foreground">→</td>
                <td className="text-right py-1 px-2">{fmtDollars(c.actualDollars)}</td>
                <td className="text-right py-1 px-2 w-32">
                  <span className={cn(
                    Math.abs(c.varianceDollars) < 100_000 ? "text-muted-foreground" :
                    c.varianceDollars > 0 ? "text-red-500 print:text-black" : "text-green-500 print:text-black"
                  )}>
                    ({fmtDollars(c.varianceDollars, { signed: true })})
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Section 4 — Variance Decomposition */}
        <SectionDivider />
        <SectionHeading num="4">Variance Decomposition</SectionHeading>
        <p className="text-sm font-mono mt-3">Total quarterly variance vs forecast: <span className="font-bold">{fmtDollars(dec.totalVariance, { signed: true })}</span></p>
        <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground mt-3">By underlying mechanic</h3>
        <table className="w-full text-sm font-mono mt-1 border-collapse">
          <tbody>
            {dec.drivers.map((d: any) => (
              <tr key={d.key} className="border-b border-border" data-testid={`row-driver-${d.key}`}>
                <td className="py-1 px-2 text-muted-foreground">{d.label}</td>
                <td className="text-right py-1 px-2 w-28">{fmtDollars(d.dollars, { signed: true })}</td>
                <td className="text-right py-1 px-2 w-16 text-muted-foreground">{d.pctOfTotal.toFixed(0)}%</td>
              </tr>
            ))}
            <tr className="border-t border-foreground/30 font-bold">
              <td className="py-1 px-2"></td>
              <td className="text-right py-1 px-2">{fmtDollars(dec.totalVariance, { signed: true })}</td>
              <td className="text-right py-1 px-2">100%</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground border-l-2 border-border pl-3 italic">
          <span className="font-semibold not-italic">Methodology note:</span> {dec.methodologyNote}
        </p>

        {/* Section 5 — Material Alerts */}
        <SectionDivider />
        <SectionHeading num="5">Material Alerts — Contributing Events</SectionHeading>
        <div className="space-y-4 mt-3">
          {p.materialAlerts.length === 0 && (
            <p className="text-sm italic text-muted-foreground">No material alerts above threshold for this quarter.</p>
          )}
          {p.materialAlerts.map((a: any) => (
            <div key={a.id} className="border border-border rounded-md p-4 audit-alert print:break-inside-avoid" data-testid={`card-audit-alert-${a.id}`}>
              <div className="flex items-baseline justify-between mb-2">
                <div className="font-mono text-sm">
                  <span className="font-bold">Alert #{a.id}</span>
                  <span className="text-muted-foreground"> · {a.productCode} ({a.productName}) · {a.readableCategory}</span>
                </div>
                <span
                  className={cn(
                    "text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 border rounded",
                    a.severity === "critical" && "border-red-500 text-red-500 print:text-black print:border-black",
                    a.severity === "high" && "border-orange-500 text-orange-500 print:text-black print:border-black",
                    a.severity === "medium" && "border-yellow-500 text-yellow-500 print:text-black print:border-black",
                  )}
                >
                  {a.severity}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs font-mono">
                <div><span className="text-muted-foreground">Period:</span> {a.monthLabel}</div>
                <div>
                  <span className="text-muted-foreground">Variance:</span>{" "}
                  <span className={a.varianceDollars > 0 ? "text-red-500 print:text-black" : "text-green-500 print:text-black"}>
                    {fmtDollars(a.varianceDollars, { signed: true })} ({fmtPct(a.variancePct)})
                  </span>
                </div>
                {a.eventType && (
                  <div className="col-span-2">
                    <span className="text-muted-foreground">Driver:</span> {a.eventType}
                    {a.rateDriftType && <span className="text-muted-foreground"> ({a.rateDriftType.toLowerCase()})</span>}
                  </div>
                )}
                {a.rateChangeReason && (
                  <div className="col-span-2 text-muted-foreground italic">
                    {a.rateChangeReason}
                  </div>
                )}
                <div>
                  <span className="text-muted-foreground">Recommended:</span>{" "}
                  <span className="font-bold">
                    {a.recommendedAction === "INCREASE" ? "↑ INCREASE " : "↓ RELEASE "}
                    {fmtDollars(a.recommendedDollars)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Forward risk:</span>{" "}
                  <span
                    className={cn(
                      "inline-block text-[10px] uppercase tracking-wider font-mono px-1.5 py-0.5 border rounded ml-0.5",
                      a.forwardLookingRisk === "Structural" && "border-orange-500 text-orange-500 print:text-black print:border-black",
                      a.forwardLookingRisk === "One-time" && "border-green-500 text-green-600 print:text-black print:border-black",
                      a.forwardLookingRisk === "Volatile" && "border-yellow-500 text-yellow-600 print:text-black print:border-black",
                    )}
                    data-testid={`badge-risk-${a.id}`}
                  >
                    {a.forwardLookingRisk}
                  </span>
                </div>
                {a.signalLagMonths !== null && a.signalLagMonths !== undefined && a.linkedEventId && (
                  <div className="col-span-2 text-muted-foreground" data-testid={`text-signal-lag-${a.id}`}>
                    <Clock className="inline h-3 w-3 mr-1 -mt-0.5" />
                    Signal landed {a.signalLagMonths === 0
                      ? "in same month as event"
                      : `${a.signalLagMonths} month${a.signalLagMonths === 1 ? "" : "s"} after event`}
                    {" "}({a.linkedEventId} on {a.linkedEventDateLabel})
                  </div>
                )}
                {a.forwardLookingRationale && (
                  <div className="col-span-2 text-[11px] text-muted-foreground italic mt-1">
                    {a.forwardLookingRationale}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Section 6 — Written Rationale */}
        <SectionDivider />
        <SectionHeading num="6">Written Rationale</SectionHeading>
        <p className="text-sm font-mono mt-3">
          {p.header.quarterLabel} Adjustment Recommendation:{" "}
          <span className="font-bold">
            {exec.action === "INCREASE" ? "↑ INCREASE " : exec.action === "RELEASE" ? "↓ RELEASE " : ""}
            {fmtDollars(exec.totalAdjustmentDollars)}
          </span>
        </p>
        <div className="mt-3 text-sm leading-relaxed whitespace-pre-line" data-testid="text-polished-rationale">
          {p.rationale.polishedText}
        </div>

        <div className="mt-6 border-t border-border pt-3">
          <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">Generation metadata</h3>
          <div className="text-xs font-mono space-y-0.5">
            <MetaRow label="Generated" value={p.rationale.metadata.generatedAtLabel} />
            <MetaRow label="Method" value={p.rationale.metadata.generationMethod} />
            <MetaRow label="Engine version" value={p.rationale.metadata.engineVersion} />
            <MetaRow label="LLM model" value={p.rationale.metadata.llmModel ?? "—"} />
            <MetaRow
              label="LLM status"
              value={
                p.rationale.metadata.llmStatus === "polished"
                  ? "Polished — prose only"
                  : "Fallback — deterministic only (LLM unavailable)"
              }
            />
            {p.rationale.metadata.llmFallbackReason && (
              <MetaRow
                label="Fallback reason"
                value={
                  <span className="text-yellow-600 print:text-black" data-testid="text-llm-fallback-reason">
                    {p.rationale.metadata.llmFallbackReason}
                  </span>
                }
              />
            )}
            <MetaRow
              label="Preservation check"
              value={
                <span className="flex items-start gap-1.5">
                  {p.rationale.metadata.llmStatus === "polished" && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-green-500 mt-0.5 shrink-0 print:text-black" />
                  )}
                  <span data-testid="text-preservation-check">{p.rationale.metadata.preservationCheck}</span>
                </span>
              }
            />
            <MetaRow label="Prompt version" value={p.rationale.metadata.promptVersion} />
            <MetaRow label="Response hash" value={p.rationale.metadata.responseHash} />
            <MetaRow
              label="Grounded in"
              value={`${p.rationale.metadata.groundedIn.alerts} alerts, ${p.rationale.metadata.groundedIn.businessEvents} business events, ${p.rationale.metadata.groundedIn.decompositionValues} decomposition values, ${p.rationale.metadata.groundedIn.categoryPositions} reserve category positions`}
            />
          </div>
          <p className="text-xs text-muted-foreground italic mt-3 leading-relaxed border-l-2 border-border pl-3">
            {p.rationale.metadata.guarantee}
          </p>
        </div>

        {/* Section 7 — Underlying Business Events */}
        <SectionDivider />
        <SectionHeading num="7">Underlying Business Events</SectionHeading>
        <div className="space-y-4 mt-3">
          {p.businessEvents.length === 0 && (
            <p className="text-sm italic text-muted-foreground">No business events tagged for this quarter.</p>
          )}
          {p.businessEvents.map((e: any) => (
            <div key={e.eventId} className="border border-border rounded-md p-4 print:break-inside-avoid" data-testid={`card-event-${e.eventId}`}>
              <div className="grid grid-cols-[140px_1fr] gap-y-1 text-xs font-mono">
                <div className="text-muted-foreground">Event ID:</div>
                <div className="font-bold">{e.eventId}</div>
                <div className="text-muted-foreground">Event type:</div>
                <div>
                  {e.eventType}
                  {e.isMethodologyChange && (
                    <span className="ml-2 inline-flex items-center gap-1 text-yellow-600 print:text-black">
                      <AlertTriangle className="h-3 w-3" />
                      <span className="uppercase text-[10px] tracking-wider">methodology change</span>
                    </span>
                  )}
                </div>
                <div className="text-muted-foreground">Event date:</div>
                <div>{e.eventDateLabel}</div>
                <div className="text-muted-foreground">Affected:</div>
                <div>{e.productCode} · {e.readableCategory}</div>
                <div className="text-muted-foreground">Source:</div>
                <div>{e.source} ({e.sourceRef})</div>
                <div className="text-muted-foreground">Description:</div>
                <div className="text-foreground/90 leading-relaxed">{e.description}</div>
                <div className="text-muted-foreground">Linked alerts:</div>
                <div>{e.linkedAlertIds.length > 0 ? e.linkedAlertIds.map((id: number) => `#${id}`).join(", ") : "—"}</div>
                <div className="text-muted-foreground">Tagged by:</div>
                <div>{e.taggedBy} · {e.taggedAtLabel}</div>
                <div className="text-muted-foreground">Confidence:</div>
                <div>{e.confidence}</div>
                <div className="text-muted-foreground">Recurring:</div>
                <div>{e.recurring ? "Yes — affects future quarters" : "No — discrete event"}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Section 8 — Approval Trail */}
        <SectionDivider />
        <SectionHeading num="8">Approval Trail</SectionHeading>
        <div className="space-y-3 mt-3">
          {p.approvalTrail.reviews.length === 0 && (
            <p className="text-sm italic text-muted-foreground">No approval trail recorded for this quarter.</p>
          )}
          {p.approvalTrail.reviews.map((r: any, i: number) => (
            <div key={i} className="grid grid-cols-[180px_1fr] gap-x-4 text-xs font-mono pb-3 border-b border-border last:border-0">
              <div className="space-y-0.5">
                <div className="font-bold text-sm">{r.reviewerName}</div>
                <div className="text-muted-foreground">{r.reviewerRole}</div>
                <div className="text-muted-foreground">{new Date(r.reviewedAt).toLocaleString()}</div>
              </div>
              <div>
                <span
                  className={cn(
                    "inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 border rounded mb-1",
                    r.action === "APPROVED" && "border-green-500 text-green-600 print:text-black print:border-black",
                    r.action === "CONCURRED" && "border-blue-500 text-blue-600 print:text-black print:border-black",
                    r.action === "RECOMMENDED" && "border-foreground/30 text-foreground/80 print:border-black",
                  )}
                >
                  {r.action}
                </span>
                <p className="text-foreground/90 leading-relaxed">{r.comments}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Subsequent events */}
        <SectionDivider />
        <SectionHeading num="9">Subsequent Events Disclosure</SectionHeading>
        <div className="mt-3 text-sm font-mono">
          <MetaRow label="Pack as-of" value={p.subsequentEvents.asOfLabel} />
          <p className="mt-2 text-foreground/90 italic">{p.subsequentEvents.placeholderText}</p>
        </div>

        {/* Section 10 — Forward-Looking Projection */}
        {p.forwardProjection && (
          <>
            <SectionDivider />
            <SectionHeading num="10">Forward-Looking Projection — Q+1 Impact</SectionHeading>
            <div className="mt-3 space-y-3" data-testid="section-forward-projection">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                <div className="border border-border rounded p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Structural share</div>
                  <div className="text-base font-bold" data-testid="text-structural-share">
                    {(p.forwardProjection.structuralShare * 100).toFixed(0)}%
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-1">
                    {fmtDollars(p.forwardProjection.structuralAbsVariance)} of {fmtDollars(p.forwardProjection.totalAbsVariance)} material variance is from recurring drivers
                  </div>
                </div>
                <div className="border border-border rounded p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Projection confidence</div>
                  <div className="text-base font-bold" data-testid="text-projection-confidence">{p.forwardProjection.projectionConfidence}</div>
                  <div className="text-[11px] text-muted-foreground mt-1">
                    Rule: ≥70% structural → High; 30–70% → Medium; &lt;30% → Low
                  </div>
                </div>
                <div className="border border-border rounded p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Risk mix (alerts)</div>
                  <div className="text-sm space-y-0.5 mt-0.5">
                    <div><span className="text-orange-500 print:text-black">Structural:</span> {p.forwardProjection.riskMix.structuralCount}</div>
                    <div><span className="text-green-600 print:text-black">One-time:</span> {p.forwardProjection.riskMix.oneTimeCount}</div>
                    <div><span className="text-yellow-600 print:text-black">Volatile:</span> {p.forwardProjection.riskMix.volatileCount}</div>
                  </div>
                </div>
              </div>

              <table className="w-full text-sm font-mono mt-2 border-collapse" data-testid="table-projected-drivers">
                <thead>
                  <tr className="border-b border-foreground/30">
                    <th className="text-left py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Driver</th>
                    <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">This quarter</th>
                    <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Projected Q+1</th>
                    <th className="text-right py-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground">Confidence</th>
                  </tr>
                </thead>
                <tbody>
                  {p.forwardProjection.drivers.map((d: any) => (
                    <tr key={d.key} className="border-b border-border" data-testid={`row-projected-${d.key}`}>
                      <td className="py-1.5 px-2 text-muted-foreground">
                        <TrendingUp className="inline h-3 w-3 mr-1 -mt-0.5" />
                        {d.label}
                      </td>
                      <td className="text-right py-1.5 px-2">{fmtDollars(d.currentDollars, { signed: true })}</td>
                      <td className="text-right py-1.5 px-2 font-bold">{fmtDollars(d.projectedQ1Dollars, { signed: true })}</td>
                      <td className="text-right py-1.5 px-2 text-muted-foreground">{d.confidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="text-xs leading-relaxed text-muted-foreground border-l-2 border-border pl-3 italic">
                <span className="font-semibold not-italic">Methodology:</span> {p.forwardProjection.methodology}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground border-l-2 border-border pl-3 italic">
                <span className="font-semibold not-italic">Confidence rule:</span> {p.forwardProjection.confidenceRule}
              </p>
            </div>
          </>
        )}

        {/* Section 11 — Evidence index (last; serves as appendix) */}
        <SectionDivider />
        <SectionHeading num="11">Evidence Index</SectionHeading>
        <p className="text-xs text-muted-foreground italic mt-2">Every figure in this pack is sourced from a structured table in the underlying GTN data model. Use this index to trace any number back to its origin.</p>
        <table className="w-full text-xs font-mono mt-3 border-collapse">
          <thead>
            <tr className="border-b border-foreground/30">
              <th className="text-left py-1 px-2 uppercase tracking-wider text-[10px] text-muted-foreground w-12">Ref</th>
              <th className="text-left py-1 px-2 uppercase tracking-wider text-[10px] text-muted-foreground">Figure</th>
              <th className="text-left py-1 px-2 uppercase tracking-wider text-[10px] text-muted-foreground">Section</th>
              <th className="text-left py-1 px-2 uppercase tracking-wider text-[10px] text-muted-foreground">Source</th>
            </tr>
          </thead>
          <tbody>
            {p.evidenceIndex.map((e: any) => (
              <tr key={e.id} className="border-b border-border">
                <td className="py-1 px-2 text-muted-foreground">{e.id}</td>
                <td className="py-1 px-2">{e.figure}</td>
                <td className="py-1 px-2 text-muted-foreground">{e.section}</td>
                <td className="py-1 px-2 text-muted-foreground">{e.sourceTable}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <SectionDivider />
        <p className="text-center text-[10px] font-mono uppercase tracking-[0.3em] text-muted-foreground pt-2">
          End of audit pack · {p.header.documentId}
        </p>
      </article>
    </div>
  );
}
