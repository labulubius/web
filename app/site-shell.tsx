"use client";

import { Bot, Compass, Home, Info, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { GlobalSearch } from "./global-search/global-search";
import { AccountControl } from "./site-auth";

type ThemeMode = "light" | "dark" | "system";

const subscribeToHydration = () => () => {};
const subscribeToOnline = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};

function readSidebarCollapsed(page: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(`site-sidebar-collapsed:${page}`) === "true";
  } catch {
    return false;
  }
}

const navigation = [
  { href: "/", label: "Home", icon: Home },
  { href: "/nav", label: "Nav", icon: Compass },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/about", label: "About", icon: Info },
];

export function SiteShell({
  children,
  active,
  hasSidebar = false,
}: {
  children: ReactNode;
  active: string;
  title: string;
  hasSidebar?: boolean;
}) {
  const [mobileSidebar, setMobileSidebar] = useState({ page: active, open: false });
  const mobileSidebarOpen = mobileSidebar.page === active && mobileSidebar.open;
  const [sidebarPreference, setSidebarPreference] = useState(() => ({
    page: active,
    collapsed: readSidebarCollapsed(active),
  }));
  const sidebarCollapsed = sidebarPreference.page === active
    ? sidebarPreference.collapsed
    : readSidebarCollapsed(active);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "system";
    const storedMode = window.localStorage.getItem("site-theme-mode");
    return storedMode === "light" || storedMode === "dark" ? storedMode : "system";
  });
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const online = useSyncExternalStore(subscribeToOnline, () => navigator.onLine, () => true);
  const displayedThemeMode = hydrated ? themeMode : "system";
  const displayedSidebarCollapsed = hydrated ? sidebarCollapsed : false;

  function toggleSidebar() {
    const collapsed = !sidebarCollapsed;
    setSidebarPreference({ page: active, collapsed });
    try {
      window.localStorage.setItem(`site-sidebar-collapsed:${active}`, String(collapsed));
    } catch {
      // The button still works when browser storage is unavailable.
    }
  }

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
  }, [themeMode]);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileSidebar({ page: active, open: false });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, mobileSidebarOpen]);

  function cycleThemeMode() {
    const next: ThemeMode = themeMode === "system" ? "light" : themeMode === "light" ? "dark" : "system";
    setThemeMode(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("site-theme-mode", next);
  }

  const ThemeIcon = displayedThemeMode === "system" ? Monitor : displayedThemeMode === "light" ? Sun : Moon;
  const SidebarIcon = displayedSidebarCollapsed ? PanelLeftOpen : PanelLeftClose;
  const MobileSidebarIcon = mobileSidebarOpen ? PanelLeftClose : PanelLeftOpen;

  return (
    <div
      className="plasma-desktop"
      data-sidebar-collapsed={displayedSidebarCollapsed}
      data-mobile-sidebar-open={mobileSidebarOpen}
    >
      <main className="breeze-window">
        <div className="tool-bar">
          {hasSidebar && <button
            className="sidebar-toggle mobile-sidebar-toggle"
            type="button"
            onClick={() => {
              if (document.getElementById("page-sidebar")) {
                setMobileSidebar({ page: active, open: !mobileSidebarOpen });
              }
            }}
            aria-controls="page-sidebar"
            aria-expanded={mobileSidebarOpen}
            aria-label={mobileSidebarOpen ? "Close sidebar" : "Show sidebar"}
            title={mobileSidebarOpen ? "Close sidebar" : "Show sidebar"}
          >
            <MobileSidebarIcon size={18} />
            <span>Sidebar</span>
          </button>}
          {hasSidebar && <button
            className="sidebar-toggle"
            type="button"
            onClick={toggleSidebar}
            aria-controls="page-sidebar"
            aria-expanded={!displayedSidebarCollapsed}
            aria-label={displayedSidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
            title={displayedSidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
          >
            <SidebarIcon size={18} />
            <span>Sidebar</span>
          </button>}
          <nav aria-label="Main navigation">
            {navigation.map(({ href, label, icon: Icon }) => (
              <Link key={href} className={active === href ? "active" : ""} href={href} aria-current={active === href ? "page" : undefined} title={label}>
                <Icon size={18} /><span>{label}</span>
              </Link>
            ))}
          </nav>
          <div className="toolbar-spacer" />
          <GlobalSearch pages={navigation} />
          <div className="toolbar-account-slot"><AccountControl /></div>
          <button className="theme-control" onClick={cycleThemeMode} type="button" title={`Theme: ${displayedThemeMode}`} aria-label={`Color theme: ${displayedThemeMode}. Click to change.`}>
            <ThemeIcon size={18} /><span>{displayedThemeMode === "system" ? "System theme" : `${displayedThemeMode} theme`}</span>
          </button>
        </div>

        <div className="application-view">
          {mobileSidebarOpen && <button className="mobile-sidebar-backdrop" type="button" aria-label="Close sidebar" onClick={() => setMobileSidebar({ page: active, open: false })} />}
          {children}
        </div>
        <footer className="status-bar">
          <span><span className={online ? "status-indicator" : "status-indicator offline"} /> {online ? "Ready" : "Offline"}</span>
          <span>Labulubius Workspace</span>
        </footer>
      </main>
    </div>
  );
}
