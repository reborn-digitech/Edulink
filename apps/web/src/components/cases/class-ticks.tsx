"use client";

import { useState } from "react";
import { CheckboxField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";

/** A class to tick, one by one or everybody at once; nobody is ticked for the office beforehand. */
export function ClassTicks({ name, students }: { name: string; students: { id: string; name: string; code: string | null }[] }) {
  const t = useT();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const tick = (id: string, on: boolean) =>
    setTicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div className="space-y-2">
      <CheckboxField label={t("conduct.everybody")} checked={ticked.size === students.length} onChange={(e) => setTicked(new Set(e.target.checked ? students.map((s) => s.id) : []))} />
      <ul className="grid gap-2 sm:grid-cols-2">
        {students.map((s) => (
          <li key={s.id}>
            <CheckboxField name={name} value={s.id} label={s.name} description={s.code ?? undefined} checked={ticked.has(s.id)} onChange={(e) => tick(s.id, e.target.checked)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
