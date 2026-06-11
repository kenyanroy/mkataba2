"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/", label: "Dashboard", icon: "📊" },
  { href: "/contracts", label: "Contracts", icon: "📄" },
  { href: "/templates", label: "Templates", icon: "📋" },
  { href: "/approvals", label: "Approvals", icon: "✅" },
  { href: "/audit", label: "Audit Log", icon: "🔍" },
];

interface SidebarProps {
  className?: string;
  onClose?: () => void;
}

export function Sidebar({ className, onClose }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside className={cn("flex flex-col bg-background h-full", className)}>
      {/* Branding */}
      <div className="flex h-16 items-center gap-2 border-b px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground text-sm font-bold">
          CM
        </div>
        <span className="font-semibold text-sm">Contracts CMS</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md p-1 hover:bg-accent"
            aria-label="Close menu"
          >
            ✕
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-4 space-y-1">
        {navItems.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              <span className="text-base">{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* User profile footer */}
      <div className="border-t p-4">
        <Link
          href="/profile"
          className="flex items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-accent"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-medium">
            U
          </div>
          <div className="flex flex-col min-w-0">
            <span className="truncate font-medium text-xs">My Profile</span>
            <span className="truncate text-xs text-muted-foreground">Settings</span>
          </div>
        </Link>
      </div>
    </aside>
  );
}
