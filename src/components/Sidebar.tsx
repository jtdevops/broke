"use client";

import { PanelLeftClose, PanelLeftOpen, Settings } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Nav, ThemeToggle } from "@/components/Nav";
import { Logo } from "@/components/Logo";

// The left rail. On desktop it can collapse to an icon rail (remembered on this device);
// on a phone it stays the top header and the phone bar keeps the links.
export function AppSidebar({ update }: { update: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem("broke:sidebar") === "collapsed") setCollapsed(true); } catch {}
  }, []);
  const toggle = () => setCollapsed((c) => {
    const next = !c;
    try { localStorage.setItem("broke:sidebar", next ? "collapsed" : "open"); } catch {}
    return next;
  });

  return (
    <aside className={`${collapsed ? "md:w-16" : "md:w-60"} md:h-screen md:sticky md:top-0 px-3 pt-4 md:pb-4 flex md:flex-col gap-4 md:gap-6 transition-[width] duration-200`}>
      <div className={`flex-1 md:flex-none flex items-center ${collapsed ? "md:flex-col md:gap-2" : "justify-between"} px-2 gap-4`}>
        <Logo compact={collapsed} />
        {!collapsed && (
          <Link href="/settings" prefetch aria-label="Settings" className="text-muted hover:text-ink"><Settings size={18} strokeWidth={1.6} /></Link>
        )}
      </div>
      <Nav collapsed={collapsed} />
      <div className={`hidden md:flex flex-col mt-auto gap-3 ${collapsed ? "items-center" : "px-3"}`}>
        {!collapsed && update && <Link href="/settings#improve" className="block text-sm underline underline-offset-4">A new version of broke is ready</Link>}
        {!collapsed && <ThemeToggle />}
        {!collapsed && <p className="text-[11px] text-muted leading-relaxed">broke is a personal project. Bank data comes from Plaid.</p>}
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`p-1.5 rounded-lg text-muted hover:text-ink hover:bg-canvas ${collapsed ? "self-center" : "self-start"}`}
        >
          {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.6} /> : <PanelLeftClose size={16} strokeWidth={1.6} />}
        </button>
      </div>
    </aside>
  );
}
