"use client";

import { useState } from "react";
import { CLASS_BY, FINISH_BY, GIVEN_BY, PART_KINDS, RESIT, RESULT_CLASSES, type GivenBy, type PartKind, type Resit } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/field";
import type { ExamRules } from "@/lib/exam-cell-rules";
import type { FormState } from "@/lib/form-state";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { emptyPart, nextHeadKey, PLAN_SHAPES, rowsOf, shapeRows, type HeadRow, type PartRow, type PlanRows, type PlanShape } from "@/lib/marks-plan-form";
import { ExactCreditsField } from "./course-hours-fields";
import { schemeMarks, type PlanCourse, type PlanScheme } from "./course-marks";

const SHAPE_KEY: Record<PlanShape, TranslationKey> = { THEORY: "academics.planShapeTHEORY", PRACTICAL: "academics.planShapePRACTICAL", BOTH: "academics.planShapeBOTH", TERM_WORK: "academics.planShapeTERM_WORK", BLANK: "academics.planShapeBLANK" };
const KIND_KEY: Record<PartKind, TranslationKey> = { WRITTEN: "academics.planKindWRITTEN", PRACTICAL: "academics.planKindPRACTICAL", VIVA: "academics.planKindVIVA", TERM_WORK: "academics.planKindTERM_WORK", OTHER: "academics.planKindOTHER" };
const BY_KEY: Record<GivenBy, TranslationKey> = { COLLEGE: "academics.planByCOLLEGE", EXAMINATION: "academics.planByEXAMINATION" };
// The exam cell's own names of the classes; its CLASS_KEY stands beside server components and cannot come into the browser.
const CLASS_KEY: Record<(typeof RESULT_CLASSES)[number], TranslationKey> = { DISTINCTION: "examCell.classDISTINCTION", FIRST: "examCell.classFIRST", HIGHER_SECOND: "examCell.classHIGHER_SECOND", SECOND: "examCell.classSECOND", PASS: "examCell.classPASS" };
const RESIT_KEY: Record<Resit, TranslationKey> = { PARTS: "academics.planResitPARTS", HEADS: "academics.planResitHEADS", COURSE: "academics.planResitCOURSE" };

/**
 * MARKS FOR EACH COURSE (EXAM-01): the office picks a course and gives it a table of its own, or sends it back to its
 * scheme. The course picked stays picked once it is saved; its boxes then open again on what was stored.
 */
export function MarksPlanEditor({ courses, schemes, action }: { courses: PlanCourse[]; schemes: PlanScheme[]; action: (previous: FormState, form: FormData) => Promise<FormState> }) {
  const t = useT();
  const [picked, setPicked] = useState(courses[0]?.id ?? "");
  const course = courses.find((k) => k.id === picked) ?? courses[0];
  const scheme = schemes.find((s) => s.id === course?.schemeId);
  if (!course || !scheme) return null;
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="font-semibold text-fg">{t("academics.marksPlanTitle")}</h3>
      <p className="text-sm text-fg-muted">{t("academics.planBody")}</p>
      <SelectField className="sm:max-w-md" label={t("academics.planCourse")} value={course.id} onChange={(e) => setPicked(e.target.value)}>
        {schemes.map((s) => {
          const own = courses.filter((k) => k.schemeId === s.id);
          return own.length ? <optgroup key={s.id} label={s.name}>{own.map((k) => <option key={k.id} value={k.id}>{`${k.code} ${k.name}`}</option>)}</optgroup> : null;
        })}
      </SelectField>
      <ActionForm key={course.id} action={action} className="space-y-4">
        <PlanFields key={JSON.stringify(course.marksPlan)} course={course} scheme={scheme} siblings={courses.filter((k) => k.schemeId === scheme.id && k.id !== course.id)} />
      </ActionForm>
    </section>
  );
}

function PlanFields({ course, scheme, siblings }: { course: PlanCourse; scheme: PlanScheme; siblings: PlanCourse[] }) {
  const t = useT();
  const [own, setOwn] = useState(course.marksPlan !== null);
  const [shape, setShape] = useState<PlanShape | "">("");
  const [rows, setRows] = useState<PlanRows>(course.marksPlan ? rowsOf(course.marksPlan) : { parts: [], heads: [], min: "", resit: "" });
  const setPart = (at: number, change: Partial<PartRow>) => setRows((r) => ({ ...r, parts: r.parts.map((p, i) => (i === at ? { ...p, ...change } : p)) }));
  const setHead = (at: number, change: Partial<HeadRow>) => setRows((r) => ({ ...r, heads: r.heads.map((h, i) => (i === at ? { ...h, ...change } : h)) }));
  const sum = (parts: readonly PartRow[]) => parts.reduce((n, p) => n + (Number(p.max) || 0), 0);
  const total = sum(rows.parts);
  /** "40% = 10 of 25", once both are typed. */
  const inMarks = (min: string, max: number) => (min !== "" && max > 0 ? t("academics.planPercentOf", { percent: min, marks: Number(((Number(min) * max) / 100).toFixed(2)), max }) : null);
  const college = sum(rows.parts.filter((p) => p.givenBy === "COLLEGE"));
  return (
    <>
      <input type="hidden" name="courseId" value={course.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t("academics.planHow")} name="planHow" value={own ? "OWN" : "SCHEME"} onChange={(e) => setOwn(e.target.value === "OWN")}>
          <option value="SCHEME">{schemeMarks(t, scheme)}</option>
          <option value="OWN">{t("academics.planHowOwn")}</option>
        </SelectField>
        {own && !course.marksPlan ? (
          <SelectField
            label={t("academics.planShape")}
            name="planShape"
            required
            hint={t("academics.planShapeHint")}
            value={shape}
            onChange={(e) => {
              const next = e.target.value as PlanShape;
              setShape(next);
              setRows(shapeRows(next, t));
            }}
          >
            <option value="" disabled>{t("academics.planChoose")}</option>
            {PLAN_SHAPES.map((s) => <option key={s} value={s}>{t(SHAPE_KEY[s])}</option>)}
          </SelectField>
        ) : null}
      </div>
      {own && rows.parts.length ? (
        <>
          {rows.heads.map((h, i) => (
            <fieldset key={h.key} className="space-y-3 rounded-[var(--radius-md)] border border-border p-3">
              <legend className="px-1 text-sm font-medium text-fg">{t("academics.planHead", { n: i + 1 })}</legend>
              <input type="hidden" name={`head${i}key`} value={h.key} />
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField label={t("academics.planHeadName")} name={`head${i}name`} required maxLength={60} value={h.name} onChange={(e) => setHead(i, { name: e.target.value })} />
                <TextField label={t("academics.fieldPassPercent")} name={`head${i}minPercent`} type="number" min={0} max={100} value={h.min} onChange={(e) => setHead(i, { min: e.target.value })} hint={inMarks(h.min, sum(rows.parts.filter((p) => p.head === h.key))) ?? t("academics.fieldPartPassHint")} />
                <div className="self-end">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => ({ ...r, heads: r.heads.filter((x) => x.key !== h.key), parts: r.parts.map((p) => (p.head === h.key ? { ...p, head: "" } : p)) }))}>{t("academics.planRemoveHead", { n: i + 1 })}</Button>
                </div>
              </div>
            </fieldset>
          ))}
          {rows.parts.map((p, i) => (
            <fieldset key={p.key || `new${i}`} className="space-y-3 rounded-[var(--radius-md)] border border-border p-3">
              <legend className="px-1 text-sm font-medium text-fg">{t("academics.planPart", { n: i + 1 })}</legend>
              <input type="hidden" name={`part${i}key`} value={p.key} />
              <div className="grid gap-3 sm:grid-cols-4">
                <TextField label={t("academics.planPartName")} name={`part${i}name`} required maxLength={60} value={p.name} onChange={(e) => setPart(i, { name: e.target.value })} />
                <TextField label={t("academics.planPartShort")} name={`part${i}short`} required maxLength={8} value={p.short} onChange={(e) => setPart(i, { short: e.target.value })} hint={i === 0 ? t("academics.planPartShortHint") : undefined} />
                <SelectField label={t("academics.planPartKind")} name={`part${i}kind`} value={p.kind} onChange={(e) => setPart(i, { kind: e.target.value as PartKind })}>
                  {PART_KINDS.map((k) => <option key={k} value={k}>{t(KIND_KEY[k])}</option>)}
                </SelectField>
                <SelectField label={t("academics.planPartBy")} name={`part${i}givenBy`} value={p.givenBy} onChange={(e) => setPart(i, { givenBy: e.target.value as GivenBy })}>
                  {GIVEN_BY.map((b) => <option key={b} value={b}>{t(BY_KEY[b])}</option>)}
                </SelectField>
                <TextField label={t("academics.planPartMax")} name={`part${i}max`} type="number" min={1} max={500} required value={p.max} onChange={(e) => setPart(i, { max: e.target.value })} />
                <TextField label={t("academics.fieldPassPercent")} name={`part${i}minPercent`} type="number" min={0} max={100} value={p.min} onChange={(e) => setPart(i, { min: e.target.value })} hint={inMarks(p.min, Number(p.max) || 0) ?? t("academics.fieldPartPassHint")} />
                {rows.heads.length ? (
                  <SelectField label={t("academics.planPartHead")} name={`part${i}head`} value={p.head} onChange={(e) => setPart(i, { head: e.target.value })}>
                    <option value="">{t("academics.planNoHead")}</option>
                    {rows.heads.map((h, n) => <option key={h.key} value={h.key}>{h.name || t("academics.planHead", { n: n + 1 })}</option>)}
                  </SelectField>
                ) : null}
                {rows.parts.length > 1 ? (
                  <div className="self-end">
                    <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => ({ ...r, parts: r.parts.filter((_, at) => at !== i) }))}>{t("academics.planRemovePart", { n: i + 1 })}</Button>
                  </div>
                ) : null}
              </div>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            {rows.parts.length < 12 ? <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => ({ ...r, parts: [...r.parts, emptyPart()] }))}>{t("academics.planAddPart")}</Button> : null}
            {rows.heads.length < 6 ? <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => ({ ...r, heads: [...r.heads, { key: nextHeadKey(r.heads), name: "", min: "" }] }))}>{t("academics.planAddHead")}</Button> : null}
            <span className="text-xs text-fg-muted">{t("academics.planHeadsHint")}</span>
          </div>
          <p className="text-sm text-fg" aria-live="polite">{t("academics.planTotal", { total, college, examination: total - college })}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t("academics.planCoursePass")} name="planMinPercent" type="number" min={0} max={100} value={rows.min} onChange={(e) => setRows((r) => ({ ...r, min: e.target.value }))} hint={inMarks(rows.min, total) ?? (scheme.saved ? t("academics.planCoursePassHint", { percent: scheme.minPercent }) : t("academics.planCoursePassHintUnsaved"))} />
            <SelectField label={t("academics.planResit")} name="planResit" required value={rows.resit} onChange={(e) => setRows((r) => ({ ...r, resit: e.target.value as Resit }))}>
              <option value="" disabled>{t("academics.planChoose")}</option>
              {RESIT.map((x) => <option key={x} value={x}>{t(RESIT_KEY[x])}</option>)}
            </SelectField>
          </div>
          {siblings.length ? (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-fg">{t("academics.planCopy")}</legend>
              <ul className="grid max-h-60 gap-x-3 overflow-y-auto sm:grid-cols-2">
                {siblings.map((k) => (
                  <li key={k.id}>
                    <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
                      <input type="checkbox" name="copyTo" value={k.id} className="size-4 shrink-0 accent-[var(--accent)]" />
                      <span className="min-w-0 break-words">{`${k.code} ${k.name}`}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
        </>
      ) : null}
      <p className="text-sm text-fg-muted">{t("academics.planFreeze")}</p>
      <Button type="submit" size="sm">{t("academics.planSave")}</Button>
    </>
  );
}

/** What a class is worked out from, and when the programme is finished (EXAM-04). The percentages are asked only where the class goes by marks. */
export function SchemeMarksFields({ rules }: { rules: ExamRules }) {
  const t = useT();
  const [by, setBy] = useState<string>(rules.classBy ?? "AVERAGE");
  return (
    <>
      <SelectField className="sm:col-span-2" label={t("academics.fieldClassBy")} name="classBy" value={by} onChange={(e) => setBy(e.target.value)} hint={t("academics.fieldClassByHint")}>
        {CLASS_BY.map((x) => <option key={x} value={x}>{t(x === "PERCENT" ? "academics.classByPERCENT" : "academics.classByAVERAGE")}</option>)}
      </SelectField>
      <SelectField className="sm:col-span-2" label={t("academics.fieldFinishBy")} name="finishBy" defaultValue={rules.finishBy ?? "CREDITS"} hint={t("academics.fieldFinishByHint")}>
        {FINISH_BY.map((x) => <option key={x} value={x}>{t(x === "COURSES" ? "academics.finishByCOURSES" : "academics.finishByCREDITS")}</option>)}
      </SelectField>
      {by === "PERCENT" ? (
        <>
          {RESULT_CLASSES.map((cls, i) => (
            <TextField key={cls} label={t("academics.fieldPercentFrom", { name: t(CLASS_KEY[cls]) })} name={`percent${cls}`} type="number" min={0} max={100} defaultValue={rules.percentBands?.find((b) => b.cls === cls)?.minPercent ?? ""} hint={i === 0 ? t("academics.fieldPercentFromHint") : undefined} />
          ))}
          <TextField label={t("academics.fieldCourseDistinction")} name="subjectDistinctionPercent" type="number" min={1} max={100} defaultValue={rules.subjectDistinctionPercent ?? ""} hint={t("academics.fieldCourseDistinctionHint")} />
        </>
      ) : null}
    </>
  );
}

/** A new course's credits, or the tick that it carries none: the three boxes are then shut and send nothing, which is nought. */
export function CourseCreditFields() {
  const t = useT();
  const [none, setNone] = useState(false);
  return (
    <>
      <TextField label={t("academics.fieldCreditsL")} name="creditsL" type="number" min={0} max={12} defaultValue={3} disabled={none} />
      <TextField label={t("academics.fieldCreditsT")} name="creditsT" type="number" min={0} max={12} defaultValue={0} disabled={none} />
      <TextField label={t("academics.fieldCreditsP")} name="creditsP" type="number" min={0} max={12} defaultValue={1} disabled={none} />
      <ExactCreditsField t={t} disabled={none} />
      <CheckboxField className="sm:col-span-2" name="noCredit" value="1" checked={none} onChange={(e) => setNone(e.target.checked)} label={t("academics.noCredit")} description={t("academics.noCreditHint")} />
    </>
  );
}
