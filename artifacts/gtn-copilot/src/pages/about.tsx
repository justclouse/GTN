import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Activity,
  AlertTriangle,
  Bell,
  Calculator,
  ClipboardList,
  LayoutDashboard,
  Sparkles,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import { Link } from "wouter";

function CategoryRow({ name, desc }: { name: string; desc: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-border/50 last:border-0 py-2">
      <span className="font-medium text-sm">{name}</span>
      <span className="text-xs text-muted-foreground text-right max-w-md">{desc}</span>
    </div>
  );
}

function ProductCard({ code, name, comp, indication, scale }: { code: string; name: string; comp: string; indication: string; scale: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between mb-2">
        <div>
          <div className="font-semibold text-sm">{code} — {name}</div>
          <div className="text-xs text-muted-foreground mt-0.5">{indication}</div>
        </div>
        <Badge variant="outline" className="text-[10px]">~{scale}</Badge>
      </div>
      <div className="text-xs text-muted-foreground border-t border-border/50 pt-2 mt-2">
        Modeled on <span className="font-medium text-foreground">{comp}</span>
      </div>
    </div>
  );
}

export default function About() {
  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <div className="flex items-center gap-3 mb-2">
          <div className="bg-primary/20 p-2 rounded-md">
            <Activity className="h-6 w-6 text-primary" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">About GTN Reserves Co-Pilot</h2>
        </div>
        <p className="text-muted-foreground">
          A finance-focused monitoring tool for tracking gross-to-net (GTN) reserves across a biotech
          product portfolio. Built to surface material variances early, explain what's driving them,
          and produce an audit-ready recommendation.
        </p>
      </div>

      {/* What it does */}
      <Card>
        <CardHeader>
          <CardTitle>What this tool does</CardTitle>
          <CardDescription>The four screens, end-to-end</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-4">
            <div className="bg-muted rounded-md p-2 shrink-0">
              <LayoutDashboard className="h-4 w-4 text-foreground" />
            </div>
            <div className="flex-1">
              <div className="font-medium text-sm flex items-center gap-2">
                Dashboard
                <Link href="/" className="text-xs text-primary hover:underline inline-flex items-center gap-0.5">
                  Open <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Portfolio KPIs (gross sales, total reserves, GTN%, net sales) with MoM and YoY deltas.
                A 24-month stacked trend of reserve composition. A heatmap showing variance by product
                and reserve category — <span className="font-medium text-foreground">click any cell</span> to
                drill into that combination. A live feed of the top alerts on the right.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <div className="bg-muted rounded-md p-2 shrink-0">
              <Bell className="h-4 w-4 text-foreground" />
            </div>
            <div className="flex-1">
              <div className="font-medium text-sm flex items-center gap-2">
                Alerts Feed
                <Link href="/alerts" className="text-xs text-primary hover:underline inline-flex items-center gap-0.5">
                  Open <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Filterable list of every material variance the engine has flagged. The threshold is
                a $1M+ absolute swing AND a 5%+ deviation from forecast. Click any row to open the
                full Variance Detail with a recommended adjustment.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <div className="bg-muted rounded-md p-2 shrink-0">
              <AlertTriangle className="h-4 w-4 text-foreground" />
            </div>
            <div className="flex-1">
              <div className="font-medium text-sm">Variance Detail</div>
              <p className="text-sm text-muted-foreground mt-1">
                The decision-grade view. Shows a side-by-side <span className="font-medium text-foreground">Estimate vs Actual</span>{" "}
                comparison of the affected reserve, what the resulting Net Sales is under each scenario,
                a waterfall attribution to the underlying drivers (volume, price, channel mix, rate, timing),
                and a clear recommendation: <span className="font-medium text-foreground">increase</span> or{" "}
                <span className="font-medium text-foreground">release</span> reserves with the dollar
                impact on net sales. AI narrative is opt-in via a button.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <div className="bg-muted rounded-md p-2 shrink-0">
              <Calculator className="h-4 w-4 text-foreground" />
            </div>
            <div className="flex-1">
              <div className="font-medium text-sm flex items-center gap-2">
                Scenario Planner
                <Link href="/scenario" className="text-xs text-primary hover:underline inline-flex items-center gap-0.5">
                  Open <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Forward-looking what-if model. Adjust contract & market levers (340B growth, Medicaid
                utilization, WAC change, commercial rebate rates, copay redemption). Hit{" "}
                <span className="font-medium text-foreground">Run Simulation</span> to see how each
                reserve category and net sales would move. AI commentary is opt-in.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <div className="bg-muted rounded-md p-2 shrink-0">
              <ClipboardList className="h-4 w-4 text-foreground" />
            </div>
            <div className="flex-1">
              <div className="font-medium text-sm flex items-center gap-2">
                Quarterly Review
                <Link href="/quarterly-review" className="text-xs text-primary hover:underline inline-flex items-center gap-0.5">
                  Open <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                The holistic, portfolio-level reserve adjustment view for a full quarter.
                One <span className="font-medium text-foreground">net action</span> (increase or release reserves
                by $X), the top portfolio drivers behind it, breakdowns by product and reserve
                category, and the underlying alerts that rolled up. Use the quarter selector to
                review prior-quarter decisions and the rationale that was logged at quarter close.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* How reserves work */}
      <Card>
        <CardHeader>
          <CardTitle>How reserves work in this tool</CardTitle>
          <CardDescription>Reserve mechanics & adjustment logic</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm leading-relaxed">
          <p>
            Each month, finance accrues reserves against gross sales — these are the deductions
            (Medicaid rebates, 340B chargebacks, commercial rebates, etc.) that bring you to{" "}
            <span className="font-medium">net sales</span>. The accrual is based on a forecasted
            rate. When actual utilization arrives, you compare:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-success/40 bg-success/5 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-success">
                ↓ RELEASE reserves
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Actual reserves come in <span className="font-medium text-foreground">below</span> forecast
                → over-accrued → release the excess. <span className="font-medium text-success">Net Sales goes UP</span>.
              </p>
              <p className="text-xs text-muted-foreground mt-2 italic">
                Example: lower-than-expected Medicare Part D utilization → release $6M.
              </p>
            </div>
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
                ↑ INCREASE reserves
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Actual reserves come in <span className="font-medium text-foreground">above</span> forecast
                → under-accrued → book a true-up. <span className="font-medium text-destructive">Net Sales goes DOWN</span>.
              </p>
              <p className="text-xs text-muted-foreground mt-2 italic">
                Example: higher 340B chargebacks from CE expansion → increase $13M.
              </p>
            </div>
          </div>
          <p>
            The <span className="font-medium">Recommendation</span> module on each Variance Detail
            page tells you which side you're on, the dollar adjustment to book, and the resulting
            net sales impact — with the top 1-3 drivers explaining why.
          </p>
        </CardContent>
      </Card>

      {/* Products */}
      <Card>
        <CardHeader>
          <CardTitle>Portfolio: 4 products, calibrated to real biotech comps</CardTitle>
          <CardDescription>~$10B TTM gross sales across the portfolio</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ProductCard
              code="ONCS"
              name="Oncosure"
              comp="Keytruda (pembrolizumab)"
              indication="Specialty oncology • $150K/yr"
              scale="$2.4B/yr gross"
            />
            <ProductCard
              code="CARD"
              name="Cardiolex"
              comp="Eliquis (apixaban)"
              indication="Broad cardiology • $5K/yr"
              scale="$4.5B/yr gross"
            />
            <ProductCard
              code="NEUR"
              name="Neurovance"
              comp="Ocrevus (ocrelizumab)"
              indication="Neurology specialty • $80K/yr"
              scale="$960M/yr gross"
            />
            <ProductCard
              code="IMMU"
              name="Immunoboost"
              comp="Dupixent (dupilumab)"
              indication="Immunology biologic • $60K/yr"
              scale="$1.1B/yr gross"
            />
          </div>
        </CardContent>
      </Card>

      {/* Reserve categories */}
      <Card>
        <CardHeader>
          <CardTitle>The 8 reserve categories</CardTitle>
          <CardDescription>What gets accrued each month</CardDescription>
        </CardHeader>
        <CardContent>
          <CategoryRow name="Medicaid Rebates" desc="Statutory rebates owed to state Medicaid programs (URA + supplemental)" />
          <CategoryRow name="340B Chargebacks" desc="Discounts owed back to wholesalers for sales to 340B covered entities" />
          <CategoryRow name="Commercial Rebates" desc="Negotiated PBM and payer rebates for formulary access" />
          <CategoryRow name="Medicare Part D" desc="Coverage gap discount + manufacturer discount program obligations" />
          <CategoryRow name="Copay Cards" desc="Patient-facing copay assistance program redemptions" />
          <CategoryRow name="Returns" desc="Reserve for product returns from wholesalers and pharmacies" />
          <CategoryRow name="Wholesaler Fees" desc="Distribution service fees, prompt-pay-only fees to the channel" />
          <CategoryRow name="Prompt Pay" desc="Cash discounts for early payment by wholesalers" />
        </CardContent>
      </Card>

      {/* AI usage */}
      <Card className="border-primary/20 bg-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-primary">
            <Sparkles className="h-4 w-4" />
            How AI is used
          </CardTitle>
          <CardDescription>Grounded, on-demand, and never replacing the numbers</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-primary mt-0.5 shrink-0" />
            <p>
              <span className="font-medium">Click-to-generate.</span> AI never runs automatically. You
              press a button on the Variance Detail or Scenario Planner page to spend the API call.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-primary mt-0.5 shrink-0" />
            <p>
              <span className="font-medium">Grounded in deterministic numbers.</span> The math
              (variance, decomposition, net sales impact, recommendation action) is computed by
              the backend. The model only writes the prose around those pre-computed figures.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-primary mt-0.5 shrink-0" />
            <p>
              <span className="font-medium">Anthropic Claude</span> via the Replit AI integration —
              no key management on your end.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Data note */}
      <Card>
        <CardHeader>
          <CardTitle>Data</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-2">
          <p>
            All data is <span className="font-medium text-foreground">synthetic</span>: 24 months of
            history seeded into PostgreSQL on first boot. Product names, WAC prices, and unit
            volumes are calibrated to match real top-10 biotech comps but no proprietary data is
            used. Five pre-baked variance events are embedded in the data set so the alert engine
            and AI narrative have meaningful material to surface.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
