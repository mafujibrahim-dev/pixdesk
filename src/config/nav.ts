import {
  BarChart3,
  CalendarDays,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Receipt,
  Settings,
  Sun,
  Timer,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { messages } from "@/lib/i18n";

export type NavKey = keyof typeof messages.nav;

export type NavItem = { key: NavKey; href: string; icon: LucideIcon; label: string };

const nav = messages.nav;

/** Sidebar order follows the spec (Section 7). Groups are separated in the sidebar. */
export const NAV_GROUPS: NavItem[][] = [
  [
    { key: "dashboard", href: "/dashboard", icon: LayoutDashboard, label: nav.dashboard },
    { key: "myDay", href: "/my-day", icon: Sun, label: nav.myDay },
  ],
  [
    { key: "clients", href: "/clients", icon: Users, label: nav.clients },
    { key: "projects", href: "/projects", icon: FolderKanban, label: nav.projects },
    { key: "time", href: "/time", icon: Timer, label: nav.time },
    { key: "calendar", href: "/calendar", icon: CalendarDays, label: nav.calendar },
  ],
  [
    { key: "invoices", href: "/invoices", icon: FileText, label: nav.invoices },
    { key: "payments", href: "/payments", icon: Wallet, label: nav.payments },
    { key: "expenses", href: "/expenses", icon: Receipt, label: nav.expenses },
    { key: "analytics", href: "/analytics", icon: BarChart3, label: nav.analytics },
  ],
  [{ key: "settings", href: "/settings", icon: Settings, label: nav.settings }],
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flat();

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
