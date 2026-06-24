import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import { Activity, LayoutDashboard, SlidersHorizontal, Bell, PanelLeftClose, PanelLeftOpen, HelpCircle, ClipboardCheck, Bot, Database } from "lucide-react";
import { cn } from "@/lib/utils";

const NavItem = ({
  href,
  icon: Icon,
  label,
  active,
  collapsed,
}: {
  href: string;
  icon: React.ElementType;
  label: string;
  active: boolean;
  collapsed: boolean;
}) => (
  <Link href={href}>
    <div
      title={collapsed ? label : undefined}
      className={cn(
        "flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer",
        collapsed ? "justify-center" : "",
        active
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {!collapsed && <span>{label}</span>}
    </div>
  </Link>
);

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden font-sans">
      {/* Sidebar */}
      <div
        className={cn(
          "border-r border-border bg-card flex flex-col transition-all duration-200 shrink-0",
          collapsed ? "w-14" : "w-64"
        )}
      >
        {/* Logo + toggle */}
        <div
          className={cn(
            "h-14 border-b border-border flex items-center shrink-0",
            collapsed ? "justify-center px-1" : "px-3 gap-2"
          )}
        >
          {!collapsed && (
            <>
              <div className="bg-primary/20 p-1.5 rounded-md shrink-0">
                <Activity className="h-5 w-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <h1 className="font-semibold text-sm tracking-tight text-foreground truncate">GTN Reserves</h1>
                <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">AI Co-Pilot</p>
              </div>
            </>
          )}
          <button
            onClick={() => setCollapsed((c) => !c)}
            className={cn(
              "p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0",
              !collapsed && "ml-auto"
            )}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            data-testid="button-toggle-sidebar"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-1">
          <NavItem
            href="/"
            icon={LayoutDashboard}
            label="Command Center"
            active={location === "/"}
            collapsed={collapsed}
          />
          <NavItem
            href="/quarterly-review"
            icon={ClipboardCheck}
            label="Quarterly Review"
            active={location.startsWith("/quarterly-review")}
            collapsed={collapsed}
          />
          <NavItem
            href="/agents"
            icon={Bot}
            label="Agents"
            active={location.startsWith("/agents")}
            collapsed={collapsed}
          />
          <NavItem
            href="/alerts"
            icon={Bell}
            label="Alerts Feed"
            active={location.startsWith("/alerts")}
            collapsed={collapsed}
          />
          <NavItem
            href="/data-intake"
            icon={Database}
            label="Data Intake"
            active={location.startsWith("/data-intake")}
            collapsed={collapsed}
          />
          <NavItem
            href="/scenario"
            icon={SlidersHorizontal}
            label="Scenario Planner"
            active={location === "/scenario"}
            collapsed={collapsed}
          />
          <NavItem
            href="/about"
            icon={HelpCircle}
            label="About / Help"
            active={location === "/about"}
            collapsed={collapsed}
          />
        </nav>

        <div className={cn("p-3 border-t border-border", collapsed ? "flex justify-center" : "")}>
          <div className={cn("flex items-center gap-3", collapsed ? "justify-center" : "")}>
            <div
              className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-mono border border-border shrink-0"
              title={collapsed ? "Jane Doe — VP Finance" : undefined}
            >
              JD
            </div>
            {!collapsed && (
              <div>
                <p className="text-xs font-medium">Jane Doe</p>
                <p className="text-[10px] text-muted-foreground">VP Finance</p>
              </div>
            )}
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
