export function BrandMark({
  subtitle = "Business CRM",
  variant = "light",
}: {
  subtitle?: string;
  variant?: "light" | "dark";
}) {
  const isDark = variant === "dark";
  return (
    <div className="flex items-center gap-3">
      <div
        className={`flex h-10 w-12 shrink-0 items-center justify-center rounded-xl ${
          isDark ? "bg-white/[0.06] ring-1 ring-white/10" : "bg-slate-900/[0.04] ring-1 ring-slate-200/80"
        }`}
      >
        <img
          src="/logo.png?v=3"
          alt="GetWorld Digital"
          className="h-9 w-11 object-contain drop-shadow-[0_2px_8px_rgba(37,99,235,0.35)]"
        />
      </div>
      <div className="min-w-0 leading-tight">
        <p
          className={`truncate text-[15px] font-bold tracking-tight ${
            isDark ? "text-white" : "text-slate-900"
          }`}
        >
          GetWorld{" "}
          <span className={isDark ? "text-sky-400" : "text-primary"}>CRM</span>
        </p>
        <p className={`truncate text-[11px] font-medium ${isDark ? "text-slate-400" : "text-muted"}`}>
          {subtitle}
        </p>
      </div>
    </div>
  );
}
