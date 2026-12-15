"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, ChevronDown, Loader2, LogOut, Menu, Search, Settings, X } from "lucide-react";
import { logoutAction } from "@/actions/auth";
import { canAny } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";
import { BrandMark } from "./brand-mark";
import { NAV } from "./nav";

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "U";
}

function formatRole(role: string) {
  return role
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function searchTarget(pathname: string, user: CurrentUser): string | null {
  const routes: { prefix: string; perms: string[] }[] = [
    { prefix: "/dashboard/clients", perms: ["clients.read"] },
    { prefix: "/dashboard/projects", perms: ["projects.read", "projects.read.assigned"] },
    { prefix: "/dashboard/tasks", perms: ["tasks.read", "tasks.read.assigned"] },
    { prefix: "/dashboard/invoices", perms: ["invoices.read"] },
    { prefix: "/dashboard/payments", perms: ["payments.read"] },
    { prefix: "/dashboard/leads", perms: ["leads.read"] },
    { prefix: "/dashboard/tickets", perms: ["tickets.read", "tickets.read.assigned"] },
    { prefix: "/dashboard/expenses", perms: ["expenses.read"] },
    { prefix: "/dashboard/documents", perms: ["documents.read"] },
  ];
  for (const route of routes) {
    if (pathname.startsWith(route.prefix) && canAny(user, route.perms)) {
      return route.prefix;
    }
  }
  const firstPermitted = routes.find((route) => canAny(user, route.perms));
  return firstPermitted ? firstPermitted.prefix : null;
}

export function AppShell({
  user,
  unreadCount = 0,
  children,
}: {
  user: CurrentUser;
  unreadCount?: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, startSignOut] = useTransition();
  const [navIntent, setNavIntent] = useState<{ href: string; from: string } | null>(null);
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const navigatingTo = navIntent && navIntent.from === pathname ? navIntent.href : null;

  const handleSignOut = () => {
    setProfileMenuOpen(false);
    setOpen(false);
    startSignOut(() => {
      void logoutAction();
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  const visible = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.any || canAny(user, item.any)),
  })).filter((group) => group.items.length > 0);

  const canNotifications = canAny(user, ["notifications.read"]);
  const canSettings = canAny(user, ["settings.read", "settings.manage"]);
  const activeSearchTarget = searchTarget(pathname, user);
  const userInitials = initials(user.name);
  const userRole = formatRole(user.role);

  const sidebar = (
    <div className="sidebar-surface flex h-full flex-col text-slate-200">
      <div className="flex h-16 items-center border-b border-white/[0.08] px-4">
        <Link href="/dashboard" prefetch={false} onClick={() => setOpen(false)} className="block w-full">
          <BrandMark variant="dark" subtitle="Digital CRM" />
        </Link>
      </div>

      <nav className="sidebar-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {visible.map((group) => (
          <div key={group.section}>
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {group.section}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                const pending = navigatingTo === item.href && !active;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onClick={() => {
                      setOpen(false);
                      if (!active) setNavIntent({ href: item.href, from: pathname });
                    }}
                    className={`group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] font-medium transition-all ${
                      active
                        ? "nav-active"
                        : pending
                          ? "bg-white/[0.1] text-white"
                          : "text-slate-300/85 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    {pending ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                    ) : (
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          active ? "text-white" : "text-slate-400 group-hover:text-sky-400"
                        }`}
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                    {item.href === "/dashboard/notifications" && unreadCount > 0 ? (
                      <span
                        className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                          active ? "bg-white/20 text-white" : "bg-indigo-500/25 text-indigo-200"
                        }`}
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/[0.08] p-3">
        <div className="rounded-xl bg-white/[0.04] p-2.5 ring-1 ring-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 via-blue-500 to-emerald-400 text-xs font-bold text-white shadow-sm">
              {userInitials}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-semibold text-white">{user.name}</p>
              <p className="truncate text-[11px] text-slate-400">{userRole}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-rose-400/35 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-60"
          >
            {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
            <span>{signingOut ? "Signing out..." : "Sign out"}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 shadow-xl shadow-slate-950/15 lg:block">
        {sidebar}
      </aside>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 shadow-2xl">{sidebar}</aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border/80 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex flex-1 items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-slate-600 transition hover:bg-slate-50 lg:hidden"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            {activeSearchTarget ? (
              <form
                className="relative hidden w-full max-w-md sm:block"
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmed = query.trim();
                  router.push(trimmed ? `${activeSearchTarget}?q=${encodeURIComponent(trimmed)}` : activeSearchTarget);
                }}
              >
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search anything..."
                  className="h-10 w-full rounded-xl border border-border/90 bg-slate-50/80 pr-16 pl-10 text-sm text-foreground placeholder:text-slate-400 focus:bg-white"
                />
                <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                  Ctrl K
                </span>
              </form>
            ) : null}

            <div className="flex items-center gap-2 sm:hidden">
              <img src="/logo.png?v=3" alt="" className="h-7 w-9 object-contain" />
              <span className="text-sm font-bold text-slate-900">GetWorld CRM</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canNotifications ? (
              <Link
                href="/dashboard/notifications"
                prefetch={false}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-transparent text-slate-500 transition hover:border-border hover:bg-slate-50 hover:text-primary"
              >
                <Bell className="h-[18px] w-[18px]" />
                {unreadCount > 0 ? (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
                ) : null}
              </Link>
            ) : null}
            {canSettings ? (
              <Link
                href="/dashboard/settings"
                prefetch={false}
                aria-label="Settings"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-transparent text-slate-500 transition hover:border-border hover:bg-slate-50 hover:text-primary"
              >
                <Settings className="h-[18px] w-[18px]" />
              </Link>
            ) : null}
            <div ref={profileMenuRef} className="relative ml-1">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className={`flex items-center gap-2 rounded-full border py-1 pr-2.5 pl-1 transition ${
                  profileMenuOpen
                    ? "border-primary/40 bg-white shadow-sm ring-2 ring-primary/10"
                    : "border-border/80 bg-slate-50/70 hover:border-slate-300 hover:bg-white"
                }`}
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 via-blue-500 to-emerald-400 text-[11px] font-bold text-white">
                  {userInitials}
                </div>
                <span className="hidden text-xs font-semibold text-slate-700 md:inline">{user.name}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${
                    profileMenuOpen ? "rotate-180 text-slate-600" : ""
                  }`}
                />
              </button>

              {profileMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Account menu"
                  className="absolute right-0 z-50 mt-2 w-60 origin-top-right rounded-2xl border border-border bg-white p-1.5 shadow-xl shadow-slate-900/10"
                >
                  <div className="border-b border-slate-100 px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                    <span className="mt-1.5 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                      {userRole}
                    </span>
                  </div>

                  <div className="py-1">
                    {canSettings ? (
                      <Link
                        href="/dashboard/settings"
                        prefetch={false}
                        role="menuitem"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                      >
                        <Settings className="h-4 w-4 text-slate-400" />
                        <span>Account Settings</span>
                      </Link>
                    ) : null}

                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
                    >
                      {signingOut ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <LogOut className="h-4 w-4" />
                      )}
                      <span>{signingOut ? "Signing out..." : "Sign out"}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-7">{children}</main>
      </div>
    </div>
  );
}
