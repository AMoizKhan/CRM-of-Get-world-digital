"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveRolePermissionsAction } from "@/actions/roles";
import { PERMISSIONS } from "@/lib/permissions/catalog";

export function RolePermissionsForm({
  roleId,
  roleName,
  initialKeys,
  readOnly,
}: {
  roleId: string;
  roleName: string;
  initialKeys: string[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const grouped = useMemo(() => {
    const map = new Map<string, { key: string; label: string }[]>();
    for (const [key, label, module] of PERMISSIONS) {
      const list = map.get(module) || [];
      list.push({ key, label });
      map.set(module, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, []);
  const [selected, setSelected] = useState<Set<string>>(new Set(initialKeys));
  const [pending, start] = useTransition();

  const toggle = (key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (readOnly) return;
        start(async () => {
          const result = await saveRolePermissionsAction(roleId, [...selected]);
          if (!result.ok) {
            toastFailure(result, "Could not save permissions.");
            return;
          }
          toast.success(result.message || "Saved");
          router.refresh();
        });
      }}
    >
      {readOnly ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          The Super Admin role permission set is fixed and cannot be changed.
        </p>
      ) : null}
      <div className="space-y-4">
        {grouped.map(([module, items]) => (
          <section key={module} className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-semibold capitalize">{module}</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {items.map((item) => (
                <li key={item.key}>
                  <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      disabled={readOnly}
                      checked={selected.has(item.key)}
                      onChange={() => toggle(item.key)}
                    />
                    <span>
                      <span className="font-medium">{item.label}</span>
                      <span className="block text-xs text-muted">{item.key}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {!readOnly ? (
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : `Save ${roleName.replaceAll("_", " ")} permissions`}
        </button>
      ) : null}
    </form>
  );
}