"use client";

import { useState } from "react";
import Link from "next/link";
import { UNIVERSITY_RESULTS, UNIVERSITY_STEPS, type StudentLinesResult, type UniversityList } from "@edulink/contracts";
import { TD, TH } from "@/components/module-flash";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatDateKey } from "@/lib/dates";
import { useLocale, useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { universitySheetAction, universityStepAction } from "../college-actions";
import { StudentLines, StudentSheet, useStudentLines } from "../student-lines";

type Step = (typeof UNIVERSITY_STEPS)[number];

/** The list with a tick beside each student, one step for those ticked, and the numbers of a class pasted. */
export function UniversityDesk({ desk, division }: { desk: UniversityList; division: { id: string; name: string } | null }) {
  const t = useT();
  const locale = useLocale();
  const [chosen, setChosen] = useState<string[]>([]);
  const here = desk.rows.map((r) => r.studentMembershipId);
  // A list filtered again leaves nobody ticked who is no longer seen.
  const ticked = chosen.filter((id) => here.includes(id));
  const all = here.length > 0 && ticked.length === here.length;
  const day = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale);
  return (
    <div className="space-y-6">
      {desk.rows.length === 0 ? (
        <EmptyState className="border-0 bg-transparent py-4" title={t("collegeOffice.placingNone")} description={t("collegeOffice.numbersNobodyHere")} />
      ) : (
        <TableScroll>
          <table className="w-full text-sm" data-testid="university-list">
            <thead>
              <tr className="border-b border-border">
                {desk.canEdit ? (
                  <th scope="col" className={TH}>
                    <input type="checkbox" className="size-5" aria-label={t("collegeOffice.placingTickAll")} checked={all} onChange={() => setChosen(all ? [] : here)} />
                  </th>
                ) : null}
                {(["placingName", "numbersDivision", "uniStanding", "prn"] as const).map((k) => <th key={k} scope="col" className={TH}>{t(`collegeOffice.${k}` as TranslationKey)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {desk.rows.map((r) => (
                <tr key={r.studentMembershipId}>
                  {desk.canEdit ? (
                    <td className={TD}>
                      <input type="checkbox" className="size-5" aria-label={t("collegeOffice.placingTick", { name: r.name })} checked={ticked.includes(r.studentMembershipId)} onChange={(e) => setChosen(e.target.checked ? [...ticked, r.studentMembershipId] : ticked.filter((id) => id !== r.studentMembershipId))} />
                    </td>
                  ) : null}
                  <td className={TD}>
                    <Link className="font-medium text-accent-strong hover:underline" href={`/admin/records/${r.studentMembershipId}#numbers`}>{r.name}</Link> <span className="text-fg-muted">{r.studentCode ?? ""}</span>
                  </td>
                  <td className={TD}>{r.divisionName ? [r.divisionName, r.rollNumber].filter((x) => x !== null).join(", ") : (r.programmeCode ?? "—")}</td>
                  <td className={TD}>
                    {t(`collegeOffice.uniState${r.state}` as TranslationKey)}
                    {r.sentOn ? <Note>{`${t("collegeOffice.uniSentOn")}: ${day(r.sentOn)}${r.reference ? `, ${r.reference}` : ""}`}</Note> : null}
                    {/* A decision that an objection came after is named with its day: "Answered on" alone reads as the answer to the objection. */}
                    {r.result && r.resultOn ? <Note>{r.result === r.state ? `${t("collegeOffice.uniResultOn")}: ${day(r.resultOn)}` : `${t("collegeOffice.uniResult")}: ${t(`collegeOffice.uniState${r.result}` as TranslationKey)}, ${day(r.resultOn)}`}</Note> : null}
                    {r.state === "OBJECTION" && r.objection ? <Note>{`${day(r.objection.on)}: ${r.objection.text}`}</Note> : null}
                  </td>
                  <td className={TD}>{r.prn ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {desk.canEdit ? (
        <>
          {/* What was refused stays in sight after the step, and those refused stay ticked: the day or the words can be put right. */}
          <StepForm chosen={ticked} done={(written) => setChosen(written.refused.flatMap((r) => r.studentMembershipId ?? []))} />
          <NumbersPasted division={division} />
        </>
      ) : (
        <p className="text-sm text-fg-muted">{t("collegeOffice.placingReadOnly")}</p>
      )}
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <span className="block text-xs text-fg-muted">{children}</span>;

function StepForm({ chosen, done }: { chosen: string[]; done: (written: StudentLinesResult) => void }) {
  const t = useT();
  const [step, setStep] = useState<Step>("SENT");
  const [on, setOn] = useState("");
  const [reference, setReference] = useState("");
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const lines = useStudentLines(done);
  const words = step === "OBJECTION" || step === "REPLY";
  const ready = chosen.length > 0 && on !== "" && (!words || text.trim().length >= 3) && (step !== "RESULT" || result !== "");
  const send = () => lines.run(() => universityStepAction({ step, on, studentMembershipIds: chosen, ...(step === "SENT" && reference.trim() ? { reference } : {}), ...(words ? { text } : {}), ...(step === "RESULT" ? { result } : {}) }));
  return (
    <section className="space-y-4 rounded-[var(--radius-md)] border border-border p-4" data-testid="university-step">
      <div>
        <h2 className="font-semibold text-fg">{t("collegeOffice.uniStepTitle")}</h2>
        <p className="text-sm text-fg-muted">{chosen.length ? t("collegeOffice.placingChosen", { n: chosen.length }) : t("collegeOffice.uniStepBody")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t("collegeOffice.uniStep")} value={step} onChange={(e) => setStep(e.target.value as Step)}>
          {UNIVERSITY_STEPS.map((s) => <option key={s} value={s}>{t(`collegeOffice.uniStep${s}` as TranslationKey)}</option>)}
        </SelectField>
        <DateField label={t("collegeOffice.uniDay")} value={on} onChange={(e) => setOn(e.target.value)} required />
        {step === "SENT" ? <TextField label={t("collegeOffice.uniReference")} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} /> : null}
        {step === "RESULT" ? (
          <SelectField label={t("collegeOffice.uniResult")} value={result} required onChange={(e) => setResult(e.target.value)}>
            <option value="">{t("collegeOffice.choose")}</option>
            {UNIVERSITY_RESULTS.map((r) => <option key={r} value={r}>{t(`collegeOffice.uniState${r}` as TranslationKey)}</option>)}
          </SelectField>
        ) : null}
      </div>
      {words ? <TextAreaField label={t(step === "REPLY" ? "collegeOffice.uniReply" : "collegeOffice.uniObjection")} hint={t("collegeOffice.uniTextHint")} rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} /> : null}
      <div className="space-y-3" aria-live="polite">
        {lines.error ? <p role="alert" className="text-sm font-medium text-danger">{lines.error}</p> : null}
        {lines.shown ? <StudentLines shown={lines.shown} what="university" /> : null}
        <Button type="button" disabled={!ready} loading={lines.pending} onClick={send}>{t("collegeOffice.uniStepSave")}</Button>
      </div>
    </section>
  );
}

function NumbersPasted({ division }: { division: { id: string; name: string } | null }) {
  const t = useT();
  const [on, setOn] = useState("");
  return (
    <StudentSheet
      key={division?.id ?? "all"}
      what="university"
      title={t("collegeOffice.uniSheetTitle")}
      body={t("collegeOffice.uniSheetBody")}
      call={(text, preview) => universitySheetAction({ text, preview, ...(on ? { on } : {}), ...(division ? { divisionId: division.id } : {}) })}
    >
      <p className="text-sm font-medium text-fg">{division ? t("collegeOffice.numbersRollsOf", { name: division.name }) : t("collegeOffice.numbersNoRolls")}</p>
      <DateField label={t("collegeOffice.uniSheetOn")} hint={t("collegeOffice.uniSheetOnHint")} value={on} onChange={(e) => setOn(e.target.value)} />
    </StudentSheet>
  );
}
