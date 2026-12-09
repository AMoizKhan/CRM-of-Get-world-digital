import { cn } from "@/lib/utils";
import { ButtonHTMLAttributes } from "react";

const styles = {
  primary: "bg-primary text-white hover:bg-primary-hover",
  secondary: "bg-white text-slate-700 border border-border hover:bg-slate-50 hover:border-slate-300",
  danger: "bg-danger text-white hover:bg-rose-600 shadow-sm shadow-rose-500/20",
  ghost: "text-muted hover:bg-slate-100 hover:text-foreground",
};

export function Button({
  className,
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof styles }) {
  return (
    <button
      className={cn(
        "inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        styles[variant],
        className,
      )}
      {...props}
    />
  );
}
