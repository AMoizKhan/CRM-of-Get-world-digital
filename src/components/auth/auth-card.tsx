import { ReactNode } from "react";
import { BrandMark } from "@/components/layout/brand-mark";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-white text-slate-900 shadow-[0_12px_40px_-16px_rgba(15,23,42,0.16)]">
        <div className="sidebar-surface bg-[#10172b] px-8 py-6">
          <BrandMark variant="dark" subtitle="Client, Project & Finance Suite" />
        </div>
        <div className="bg-white p-8 text-slate-900">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 mb-6 text-sm text-muted">{subtitle}</p>
          {children}
        </div>
      </div>
    </main>
  );
}
