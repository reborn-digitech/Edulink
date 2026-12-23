"use client";

import { useState } from "react";
import { TD, TH } from "@/components/module-flash";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { TableScroll } from "@/components/ui/table-scroll";
import { useT } from "@/lib/i18n";
import { saveSeatEntriesAction } from "../actions";
import { EntryFields } from "./entry-fields";

type EntryRow = { id: string; name: string; studentCode: string | null; programmeCode: string; entryYear: number; yearOfStudy: number };

/** The students whose way of entry is not said: tick those who entered in the same way, and answer once for them. */
export function EntryList({ rows, years, canEdit }: { rows: EntryRow[]; years: number; canEdit: boolean }) {
  const t = useT();
  const [chosen, setChosen] = useState<string[]>([]);
  const here = rows.map((r) => r.id);
  // Whoever has been answered, or stands on another page, is ticked no longer.
  const ticked = chosen.filter((id) => here.includes(id));
  const all = here.length > 0 && ticked.length === here.length;
  const table = (
    <TableScroll>
      <table className="w-full text-sm" data-testid="entry-list">
        <thead>
          <tr className="border-b border-border">
            {canEdit ? (
              <th scope="col" className={TH}>
                <input type="checkbox" className="size-5" aria-label={t("collegeOffice.placingTickAll")} checked={all} onChange={() => setChosen(all ? [] : here)} />
              </th>
            ) : null}
            <th scope="col" className={TH}>{t("academics.colStudent")}</th>
            <th scope="col" className={TH}>{t("academics.fieldProgramme")}</th>
            <th scope="col" className={TH}>{t("academics.fieldEntryYear")}</th>
            <th scope="col" className={TH}>{t("academics.fieldYearOfStudy")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => (
            <tr key={r.id}>
              {canEdit ? (
                <td className={TD}>
                  <input type="checkbox" className="size-5" name="studentMembershipIds" value={r.id} aria-label={t("collegeOffice.placingTick", { name: r.name })} checked={ticked.includes(r.id)} onChange={(e) => setChosen(e.target.checked ? [...ticked, r.id] : ticked.filter((id) => id !== r.id))} />
                </td>
              ) : null}
              <td className={TD}><span className="font-medium text-fg">{r.name}</span> <span className="text-fg-muted">{r.studentCode ?? ""}</span></td>
              <td className={TD}>{r.programmeCode}</td>
              <td className={TD}>{r.entryYear}</td>
              <td className={TD}>{r.yearOfStudy}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
  if (!canEdit) return table;
  return (
    <ActionForm action={saveSeatEntriesAction} className="space-y-4">
      {table}
      {ticked.length === 0 ? <p className="text-sm text-fg-muted">{t("academics.entryTickFirst")}</p> : <EntryAnswer n={ticked.length} years={years} />}
    </ActionForm>
  );
}

/** Gone with the last tick, so the next students ticked start with no answer chosen. */
function EntryAnswer({ n, years }: { n: number; years: number }) {
  const t = useT();
  const [answer, setAnswer] = useState({ kind: "", year: "" });
  return (
    <div className="space-y-3 rounded-[var(--radius-md)] border border-border p-4">
      <p className="text-sm text-fg-muted">{t("collegeOffice.placingChosen", { n })}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <EntryFields required blank={t("collegeOffice.choose")} years={years} kind={answer.kind} year={answer.year} onChange={(kind, year) => setAnswer({ kind, year })} />
      </div>
      <Button type="submit">{t("academics.entrySave")}</Button>
    </div>
  );
}
