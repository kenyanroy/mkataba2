"use client";

import { useState } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { Sidebar } from "./Sidebar";
import { MobileNav } from "./MobileNav";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Desktop: persistent left sidebar */}
      {isDesktop && (
        <Sidebar className="w-64 flex-shrink-0 border-r" />
      )}

      {/* Mobile: slide-over sidebar with backdrop */}
      {!isDesktop && mobileSidebarOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          <Sidebar
            className="fixed left-0 top-0 z-50 h-full w-72 shadow-2xl"
            onClose={() => setMobileSidebarOpen(false)}
          />
        </>
      )}

      {/* Content area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Mobile top bar */}
        {!isDesktop && (
          <header className="flex h-14 items-center gap-3 border-b bg-background px-4">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-md p-2 text-muted-foreground hover:bg-accent"
              aria-label="Open navigation menu"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <span className="font-semibold text-sm tracking-tight">Contracts CMS</span>
          </header>
        )}

        <main className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6 lg:px-8 lg:py-8">
          {children}
        </main>

        {/* Mobile bottom tab navigation */}
        {!isDesktop && <MobileNav />}
      </div>
    </div>
  );
}
