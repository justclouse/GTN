import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppLayout } from "@/components/layout";
import Dashboard from "@/pages/dashboard";
import Alerts from "@/pages/alerts";
import VarianceDetail from "@/pages/variance-detail";
import ScenarioPlanner from "@/pages/scenario-planner";
import QuarterlyReview from "@/pages/quarterly-review";
import AuditPack from "@/pages/audit-pack";
import About from "@/pages/about";
import DataIntake from "@/pages/data-intake";
import AgentCenter from "@/pages/agents/agent-center";
import Sentinel from "@/pages/agents/sentinel";
import Assumptions from "@/pages/agents/assumptions";
import AssumptionDetail from "@/pages/agents/assumption-detail";
import RateAdjustment from "@/pages/agents/rate-adjustment";
import RateDetail from "@/pages/agents/rate-detail";
import VarianceAttribution from "@/pages/agents/variance-attribution";
import Outcomes from "@/pages/agents/outcomes";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

function Router() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/alerts" component={Alerts} />
        <Route path="/alerts/:id" component={VarianceDetail} />
        <Route path="/scenario" component={ScenarioPlanner} />
        <Route path="/quarterly-review" component={QuarterlyReview} />
        <Route path="/audit-pack/:quarter" component={AuditPack} />
        <Route path="/agents" component={AgentCenter} />
        <Route path="/agents/sentinel" component={Sentinel} />
        <Route path="/agents/assumptions" component={Assumptions} />
        <Route
          path="/agents/assumptions/:productCode/:reserveCategory"
          component={AssumptionDetail}
        />
        <Route path="/agents/rate-adjustment" component={RateAdjustment} />
        <Route
          path="/agents/rate-adjustment/:productCode/:reserveCategory"
          component={RateDetail}
        />
        <Route path="/agents/variance-attribution" component={VarianceAttribution} />
        <Route path="/agents/outcomes" component={Outcomes} />
        <Route path="/data-intake" component={DataIntake} />
        <Route path="/about" component={About} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
