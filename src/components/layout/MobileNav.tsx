"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const tabs = [
  { href: "/", label: "Home", icon: "📊" },
  { href: "/contracts", label: "Contracts", icon: "📄" },
  { href: "/approvals", label: "Approvals", icon: "✅" },
  { href: "/templates", label: "Templates", icon: "📋" },
];

export function MobileNav() {
  const pathname = usePathname();

  return (
    <nav className="border-t bg-background px-2 pb-safe">
      <div className="flex">
        {tabs.map((tab) => {
          const isActive =
            tab.href === "/"
              ? pathname === "/"
              : pathname.startsWith(tab.href);

          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 py-3 text-xs font-medium transition-colors",
                isActive ? "text-primary" : "text-muted-foreground"
              )}
            >
              <span className="text-xl leading-none">{tab.icon}</span>
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
