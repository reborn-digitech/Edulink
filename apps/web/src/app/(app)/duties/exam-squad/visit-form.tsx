"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";
import { squadVisitAction } from "../actions";

type Halls = { value: string; label: string; seats: { membershipId: string; seatNo: number; name: string }[] }[];

/** A visit logged. The boxes keep their own state inside the form, which starts them afresh once a visit is in and leaves them as they are when it is refused. */
export function VisitForm({ halls }: { halls: Halls }) {
  return (
    <ActionForm action={squadVisitAction} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
      <VisitFields halls={halls} />
    </ActionForm>
  );
}

/** The hall first, then, once something was found, who of that hall's seats it was found on. */
function VisitFields({ halls }: { halls: Halls }) {
  const t = useT();
  const [hall, setHall] = useState(halls[0]!.value);
  const [found, setFound] = useState(false);
  const seats = halls.find((h) => h.value === hall)?.seats ?? [];
  return (
    <>
      <SelectField name="hall" label={t("duties.examSquad.fieldHall")} value={hall} onChange={(e) => setHall(e.target.value)} required>
        {halls.map((h) => (
          <option key={h.value} value={h.value}>
            {h.label}
          </option>
        ))}
      </SelectField>
      <TextField name="members" label={t("duties.examSquad.fieldMembers")} maxLength={300} />
      <TextAreaField name="note" label={t("duties.examSquad.fieldNote")} maxLength={1000} rows={3} className="sm:col-span-2" />
      <CheckboxField name="flagged" label={t("duties.examSquad.fieldFlagged")} checked={found} onChange={(e) => setFound(e.target.checked)} className="sm:col-span-2" />
      {found ? (
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-medium text-fg">{t("duties.examSquad.fieldFoundOn")}</legend>
          <p className="text-xs text-fg-muted">{t(seats.length ? "duties.examSquad.fieldFoundOnHint" : "duties.examSquad.noSeats")}</p>
          <div className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2">
            {seats.map((s) => (
              <label key={`${hall}-${s.membershipId}`} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-fg">
                <input type="checkbox" name="student" value={s.membershipId} className="size-5 shrink-0 accent-[var(--accent)]" />
                <span className="min-w-0 break-words">{t("duties.examSquad.seatOf", { seat: s.seatNo, name: s.name })}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit">{t("duties.examSquad.logVisit")}</Button>
      </div>
    </>
  );
}
