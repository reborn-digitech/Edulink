import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * The instalments of a student's fees on a phone: a block each, the status and what is still owed first, then the
 * figures the table's other columns hold. From 640 px on the table is drawn in its place, inside `hidden sm:block`.
 */
export type FeeInstalment = { id: string; label: ReactNode; status?: ReactNode; owedLabel: string; owed: ReactNode; figures: { label: string; value: ReactNode }[]; overdue?: boolean };

export function FeeInstalments({ items, className }: { items: FeeInstalment[]; className?: string }) {
  return (
    <ul className="divide-y divide-border text-sm sm:hidden" data-testid="fee-instalments">
      {items.map((x) => (
        <li key={x.id} className={cn("space-y-2 py-3", x.overdue && "bg-danger-soft/40", className)}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 font-medium text-fg">{x.label}</div>
            {x.status}
          </div>
          <dl className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 font-semibold text-fg">
              <dt>{x.owedLabel}</dt>
              <dd className="text-right tabular-nums">{x.owed}</dd>
            </div>
            {x.figures.map((f) => (
              <div key={f.label} className="flex items-baseline justify-between gap-3">
                <dt className="text-fg-muted">{f.label}</dt>
                <dd className="text-right tabular-nums text-fg">{f.value}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
