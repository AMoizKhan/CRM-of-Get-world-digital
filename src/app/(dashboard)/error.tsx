"use client";

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-xl border border-border bg-white p-8">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted">The page could not be loaded. Please try again.</p>
      <button onClick={reset} className="mt-4 h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white">
        Try again
      </button>
    </div>
  );
}
