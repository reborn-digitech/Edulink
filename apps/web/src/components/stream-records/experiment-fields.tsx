"use client";

import { useState } from "react";
import { savedForExperiment, type PracticalSheet } from "@edulink/contracts";
import { useFormAnswer } from "@/components/ui/action-form";
import { DateField, TextField } from "@/components/ui/field";
import { fieldClass } from "@/components/ui/field-class";
import { OpenedWith } from "@/components/ui/opened-with";
import { formatDateKey } from "@/lib/dates";
import { useT } from "@/lib/i18n";

/**
 * The boxes of "Record an experiment". The number typed decides what they open
 * with: a student already recorded for it shows the saved mark and the day it
 * was recorded on, which stays theirs unless "move" is ticked; a signed one is
 * only shown; the rest start blank. What the teacher typed wins over both.
 */
export function ExperimentFields({ students, records, nextNo, today, locale }: { students: PracticalSheet["students"]; records: PracticalSheet["records"]; nextNo: number; today: string; locale: string }) {
  const t = useT();
  // A form refused before the script loaded is drawn afresh with what was typed.
  const typed = useFormAnswer()?.values;
  const [no, setNo] = useState(typed?.experimentNo ?? String(nextNo));
  const [title, setTitle] = useState<string | null>(typed?.title ?? null);
  const [marks, setMarks] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(typed ?? {}).flatMap(([k, v]) => (k.startsWith("marks:") ? [[k.slice(6), v]] : []))));
  const saved = savedForExperiment(records, Number(no));
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField name="experimentNo" label={t("streamRecords.practicals.fieldNo")} type="number" min={1} max={200} required value={no} onChange={(e) => setNo(e.target.value)} />
        <TextField name="title" label={t("streamRecords.practicals.fieldTitle")} required minLength={2} maxLength={160} value={title ?? saved.title} onChange={(e) => setTitle(e.target.value)} />
        <DateField name="performedOn" label={t("streamRecords.practicals.fieldDay")} required defaultValue={today} max={today} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-fg">{t("streamRecords.practicals.fieldStudents")}</legend>
        <ul className="grid gap-2 sm:grid-cols-2">
          {students.map((s) => {
            const row = saved.rows.get(s.studentMembershipId);
            const batch = s.batchName ? <span className="text-xs text-fg-muted">{t("streamRecords.batchN", { name: s.batchName })}</span> : null;
            if (row?.signed) {
              return (
                <li key={s.studentMembershipId} className="flex min-h-11 flex-wrap items-center gap-2 text-sm text-fg-muted">
                  {s.name}
                  {batch}
                  <span className="text-xs">{t("streamRecords.practicals.signedOn", { day: day(row.performedOn) })}</span>
                </li>
              );
            }
            return (
              <li key={s.studentMembershipId} className="flex items-center gap-2">
                <label className="flex min-h-11 flex-1 flex-wrap items-center gap-2 text-sm text-fg">
                  <input type="checkbox" name="student" value={s.studentMembershipId} defaultChecked className="size-4 accent-[var(--accent)]" />
                  {s.name}
                  {batch}
                  {row ? <span className="text-xs text-fg-muted">{t("streamRecords.practicals.savedOn", { day: day(row.performedOn) })}</span> : null}
                </label>
                {row ? <input type="hidden" name={`saved:${s.studentMembershipId}`} value={row.performedOn} /> : null}
                <OpenedWith key={no} name={`was:${s.studentMembershipId}`} value={JSON.stringify(row ? { title: row.title, performedOn: row.performedOn, marks: row.marks } : null)} boxes={[`marks:${s.studentMembershipId}`]} />
                <input
                  className={fieldClass("w-20 text-right")}
                  name={`marks:${s.studentMembershipId}`}
                  inputMode="numeric"
                  maxLength={3}
                  value={marks[s.studentMembershipId] ?? (row?.marks != null ? String(row.marks) : "")}
                  onChange={(e) => setMarks((m) => ({ ...m, [s.studentMembershipId]: e.target.value }))}
                  aria-label={t("streamRecords.practicals.marksFor", { name: s.name })}
                  placeholder={t("streamRecords.practicals.marks")}
                />
              </li>
            );
          })}
        </ul>
      </fieldset>
      {[...saved.rows.values()].some((r) => !r.signed) ? (
        <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
          <input type="checkbox" name="moveDay" className="size-4 accent-[var(--accent)]" />
          {t("streamRecords.practicals.moveDay")}
        </label>
      ) : null}
    </>
  );
}
