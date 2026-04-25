import React from "react";
import { Link, useLocation } from "wouter";
import { Activity, LayoutDashboard, LineChart, SlidersHorizontal, Bell } from "lucide-react";
import { cn } from "@/lib/utils";

const NavItem = ({
  href,
  icon: Icon,
  label,
  active,
}: {
  href: string;
  icon: React.ElementType;
  label: string;
  active: boolean;
}) => (
  <Link href={href}>
    <div
      className={cn(
        "flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer",
        active
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </div>
  </Link>
);

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden font-sans">
      {/* Sidebar */}
      <div className="w-64 border-r border-border bg-card flex flex-col">
        <div className="p-4 border-b border-border flex items-center gap-2">
          <div className="bg-primary/20 p-1.5 rounded-md">
            <Activity className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="font-semibold text-sm tracking-tight text-foreground">GTN Reserves</h1>
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">AI Co-Pilot</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          <NavItem
            href="/"
            icon={LayoutDashboard}
            label="Dashboard"
            active={location === "/"}
          />
          <NavItem
            href="/alerts"
            icon={Bell}
            label="Alerts Feed"
            active={location.startsWith("/alerts")}
          />
          <NavItem
            href="/scenario"
            icon={SlidersHorizontal}
            label="Scenario Planner"
            active={location === "/scenario"}
          />
        </nav>

        <div className="p-4 border-t border-border">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-mono border border-border">
              JD
            </div>
            <div>
              <p className="text-xs font-medium">Jane Doe</p>
              <p className="text-[10px] text-muted-foreground">VP Finance</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-background">
        {/* Header */}
        <header className="h-14 border-b border-border bg-card/50 flex items-center justify-between px-6 shrink-0 backdrop-blur-sm">
          <div className="flex items-center text-sm text-muted-foreground gap-2 font-mono">
            <span className="text-green-500">●</span> System Operational
          </div>
          <div className="flex items-center gap-4">
            <div className="text-xs font-mono text-muted-foreground px-2 py-1 bg-muted rounded">
              {new Date().toISOString().split("T")[0]}
            </div>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-auto p-6">
          <div className="max-w-7xl mx-auto space-y-6">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
