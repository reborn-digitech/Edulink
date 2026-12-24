"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";

type Student = { id: string; label: string };

/** The students of a new group, ticked from the page of the list that is shown. Whoever is ticked stays in the group while the next ones are looked up. */
export function MenteePicker({ rows, max }: { rows: Student[]; max: number }) {
  const t = useT();
  const [chosen, setChosen] = useState<Student[]>([]);
  const others = rows.filter((r) => !chosen.some((c) => c.id === r.id));
  return (
    <fieldset className="grid gap-1 sm:grid-cols-3">
      <legend className="mb-1 text-sm font-medium text-fg">{t("academics.fieldMenteeList")}</legend>
      <p className="text-sm text-fg-muted sm:col-span-full" role="status">{t("academics.menteesChosen", { n: chosen.length, max })}</p>
      {[...chosen, ...others].map((x) => {
        const on = chosen.some((c) => c.id === x.id);
        return (
          <label key={x.id} className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="studentMembershipId" value={x.id} checked={on} onChange={() => setChosen((was) => (on ? was.filter((c) => c.id !== x.id) : [...was, x]))} className="size-5 shrink-0 accent-[var(--accent)]" />
            {x.label}
          </label>
        );
      })}
    </fieldset>
  );
}
