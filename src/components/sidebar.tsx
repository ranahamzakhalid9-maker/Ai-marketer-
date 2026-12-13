"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { Brain, CalendarDays, ChartNoAxesCombined, Clapperboard, Cog, Database, MessagesSquare, LayoutDashboard, Workflow } from "lucide-react";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/onboarding", label: "Onboarding", icon: MessagesSquare },
  { href: "/brain", label: "AI Marketing Brain", icon: Brain },
  { href: "/studio", label: "Content Studio", icon: Clapperboard },
  { href: "/calendar", label: "Content Calendar", icon: CalendarDays },
  { href: "/analytics", label: "Analytics Center", icon: ChartNoAxesCombined },
  { href: "/knowledge", label: "Brand Knowledge", icon: Database },
  { href: "/automation", label: "Automation Center", icon: Workflow },
  { href: "/settings", label: "Settings", icon: Cog },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1 overflow-x-auto p-3 md:flex-col md:overflow-visible">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition",
              active ? "bg-white/[0.08] text-text ring-1 ring-white/10" : "text-muted hover:bg-white/[0.04] hover:text-text",
            )}
          >
            <Icon className={clsx("size-4", active && "text-accent")} aria-hidden />
            <span className="whitespace-nowrap">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
