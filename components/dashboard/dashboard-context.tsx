"use client";

import * as React from "react";
import type { DashboardViewer, WidgetInstance, WidgetSettings } from "@/lib/dashboard/types";

export type DashboardActions = {
  viewer: DashboardViewer;
  customizing: boolean;
  openWizard: () => void;
  openAddCard: (rowId?: string) => void;
  openPostUpdate: () => void;
  openSearch: () => void;
  openFeatures: () => void;
  updateWidget: (id: string, patch: Partial<Pick<WidgetInstance, "size">>) => void;
  updateSettings: (id: string, patch: WidgetSettings) => void;
  removeWidget: (id: string) => void;
  dismissGetStarted: () => void;
  /** Client portal: hide one card. It can be shown again from the bottom of the page. */
  hideWidget: (id: string) => void;
  /** Bumped after a post / dismissal so dependent cards refetch. */
  whatsNewVersion: number;
  bumpWhatsNew: () => void;
  /** Card kinds a client may not hide or remove. */
  locked: string[];
  /** Only while staff edit a client layout. */
  toggleLock?: (kind: string) => void;
  readOnly?: boolean;
};

/** How the canvas behaves outside the team dashboard. Leave out for the normal team dashboard. */
export type ClientCanvas = {
  /** "client" = their own page; "edit" = staff designing a layout; "preview" = read-only;
   *  "try" = every control works, but nothing is saved. */
  mode: "client" | "edit" | "preview" | "try";
  /** Where the All features links go, and which pages are off. */
  base?: string;
  pagesOff?: string[];
  layoutUrl: string;
  dataUrl: string | null;
  version: number;
  locked: string[];
  heading?: string;
  resetLabel: string;
  resetText: string;
};

const Ctx = React.createContext<DashboardActions | null>(null);

export function DashboardActionsProvider({ value, children }: { value: DashboardActions; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDashboard(): DashboardActions {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useDashboard needs <DashboardActionsProvider>");
  return v;
}

/** Like useDashboard, but returns null outside a dashboard (e.g. Add Card previews). */
export function useOptionalDashboard(): DashboardActions | null {
  return React.useContext(Ctx);
}

export function useMediaQuery(query: string, initial = false): boolean {
  const [matches, setMatches] = React.useState(initial);
  React.useEffect(() => {
    const mql = window.matchMedia(query);
    const on = () => setMatches(mql.matches);
    on();
    mql.addEventListener("change", on);
    return () => mql.removeEventListener("change", on);
  }, [query]);
  return matches;
}

export function useIsDesktop() {
  return useMediaQuery("(min-width: 768px)", true);
}
