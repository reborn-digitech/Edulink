import { Fragment } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BooksIcon, GraduationCapIcon, ListChecksIcon, TargetIcon } from "@phosphor-icons/react/ssr";
import { EXIT_AWARDS, exactCredits, exitCreditsEntered, PROGRAMME_LEVELS, COURSE_KINDS, LECTURE_KINDS, type AcademicsStructure, type AttainmentRules, type ExitPoint } from "@edulink/contracts";
import { ProgrammeRegulatorFields } from "@/components/academics/programme-regulator-fields";
import { streamsOf } from "@/lib/streams";
import { tv } from "@/lib/stream-words";
import { streamLabel } from "@/lib/institution";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { ModuleOff } from "@/components/module-off";
import { TD, TH } from "@/components/module-flash";
import { AWARD_KEY, exitsSentence, KIND_KEY, lectureKindLabel, LEVEL_KEY, OfficeTop } from "@/components/academics/parts";
import { SchemeRuleFields } from "@/components/academics/scheme-rule-fields";
import { ProgrammeReturn } from "@/components/academics/programme-return";
import { ChangeLink, EditBox, RemoveEntry } from "@/components/academics/entry-edit";
import { CourseMarks, type PlanScheme } from "@/components/academics/course-marks";
import { PrescribedHoursFields } from "@/components/academics/course-hours";
import { NeededCourseField } from "@/components/academics/needed-course";
import { ExactCreditsField } from "@/components/academics/course-hours-fields";
import { CourseCreditFields, MarksPlanEditor, SchemeMarksFields } from "@/components/academics/marks-plan-fields";
import { MARKS_PLAN_OPEN } from "@/lib/marks-plan";
import { CLASS_KEY } from "@/components/exam-cell/parts";
import { gradingTableOf, rulesOf, type ExamRules } from "@/lib/exam-cell-rules";
import { academicsStructure, courseVersion, programmeSeats, schemesWithoutRules, SUGGESTED_PASSING_RULES } from "@/lib/academics";
import { DEFAULT_ATTAINMENT, underUgcButAicte } from "@/lib/academics-rules";
import { lettersMissing, seatBodyWords, sessionWords } from "@/lib/approval-seats";
import { db } from "@/lib/db";
import { isoToDisplayDate } from "@/lib/dates";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n/dictionary";
import { academicsGate, one, type SearchParams } from "../shared";
import { closeProgrammeAction, saveAttainmentRulesAction, saveCourseAction, saveCourseMarksAction, saveMappingAction, saveOutcomesAction, saveProgrammeAction, saveProgrammeBasicsAction, saveProgrammeExitsAction, saveProgrammeIntakeAction, saveProgrammeRegulatorAction, saveProgrammeYearsAction, saveSchemeAction } from "../actions";
import { TableScroll } from "@/components/ui/table-scroll";
import { fieldClass } from "@/components/ui/field-class";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.tabProgrammes") };
}

const PAGE = "/admin/academics/programmes";
const DEFAULT_GRADES = "O 10 90\nA+ 9 80\nA 8 70\nB+ 7 60\nB 6 50\nC 5 45\nP 4 40\nF 0 0";

/** An exit's award, its credits and the extra ones, a row for each year; a figure nobody entered is left blank to type. */
function ExitFields({ t, exits = [], years = 4 }: { t: Translate; exits?: readonly ExitPoint[]; years?: number }) {
  return (
    <>
      {exits.every(exitCreditsEntered) && exits.length ? null : <p className="text-sm text-fg-muted sm:col-span-3">{t("academics.exitCreditsHint")}</p>}
      {[1, 2, 3, 4].filter((y) => y <= years).map((y) => {
        const e = exits.find((x) => x.afterYear === y);
        return (
          <Fragment key={y}>
            <SelectField label={t("academics.fieldExitAfter", { year: y })} name={`exit${y}`} defaultValue={e?.award ?? ""}>
              <option value="">{t("academics.none")}</option>
              {EXIT_AWARDS.map((a) => <option key={a} value={a}>{t(AWARD_KEY[a]!)}</option>)}
            </SelectField>
            <TextField label={t("academics.fieldExitCredits", { year: y })} name={`exitCredits${y}`} type="number" min={1} max={400} defaultValue={e && exitCreditsEntered(e) ? e.credits : undefined} />
            <TextField label={t("academics.fieldExitExtra", { year: y })} name={`exitExtra${y}`} type="number" min={0} max={100} defaultValue={e?.extraCredits} />
          </Fragment>
        );
      })}
    </>
  );
}

/** Programmes with their outcomes and exits, the university's schemes with grading and passing rules, and the courses of each scheme. */
export default async function ProgrammesPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const [s, seats] = await Promise.all([academicsStructure(ctx), programmeSeats(ctx)]);
  const { region } = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { region: true } });
  // Schemes whose pass rules were never saved (the owner's choice on TA-070): said so, with the form to save them.
  const unsaved = new Set(await schemesWithoutRules(ctx));
  const R = SUGGESTED_PASSING_RULES;
  // Where a scheme's form starts: the suggestion until its rules are saved, then the figures its results are worked out by.
  const startOf = (sc: (typeof s.schemes)[number]) => (unsaved.has(sc.id) ? R : sc.passingRules);
  const part = (percent: number) => (percent > 0 ? t("academics.partFrom", { percent }) : t("academics.partNone"));
  const ownNumbers = (r: ExamRules) =>
    [t("academics.partsLine", { internal: part(r.minInternalPercent), external: part(r.minExternalPercent), course: r.graceMaxPerCourse, session: r.graceMaxPerSession }), ...classesOf(r)].join(" · ");
  const classesOf = (r: ExamRules) =>
    r.classBy === "PERCENT"
      ? [...(r.percentBands ?? []).map((b) => t("academics.classFrom", { name: t(CLASS_KEY[b.cls]!), min: `${b.minPercent}%` })), ...(r.subjectDistinctionPercent ? [t("academics.courseDistinctionFrom", { percent: r.subjectDistinctionPercent })] : [])]
      : r.classBands.map((b) => t("academics.classFrom", { name: t(CLASS_KEY[b.cls]!), min: b.minSgpa.toFixed(2) }));
  // A course's own table of marks and what goes with it. A college that uses none of it sees the page as it was, with one
  // link in the courses' card (`?marks=1`) by which the office opens these fields.
  const uses = s.courses.some((k) => k.marksPlan || k.noCredit) || s.programmes.some((p) => p.maxYears) || s.schemes.some(({ passingRules: r }) => r.classBy === "PERCENT" || r.finishBy === "COURSES" || r.percentBands || r.subjectDistinctionPercent !== undefined);
  const plans = MARKS_PLAN_OPEN && (uses || (canEdit && params.marks === "1"))
    ? { courses: s.courses.map((k) => ({ id: k.id, schemeId: k.schemeId, code: k.code, name: k.name, marksPlan: k.marksPlan ?? null })), schemes: s.schemes.map((sc): PlanScheme => ({ id: sc.id, name: sc.name, internalMax: sc.passingRules.internalMax, externalMax: sc.passingRules.externalMax, minPercent: sc.passingRules.minPercentPerCourse, saved: !unsaved.has(sc.id) })) }
    : null;
  const edited = canEdit ? s.courses.find((k) => k.id === one(params.edit)) : undefined;
  const dept = new Map(s.departments.map((d) => [d.id, d.name]));
  // The college's streams (5 Oct 2026): a new programme picks one, and its regulator defaults from it.
  const streams = await streamsOf(ctx.schoolId);
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="programmes" params={params} />
      <Card>
        <CardHeader icon={<GraduationCapIcon weight="duotone" className="size-5" />} title={t("academics.programmesTitle")} description={t("academics.programmesBody")} />
        <CardBody className="space-y-4">
          {s.programmes.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.programmesNone")} description={t("academics.programmesNoneBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {s.programmes.map((p) => {
                const pos = s.programmeOutcomes.filter((o) => o.programmeId === p.id);
                return (
                  <li key={p.id} className="space-y-2 py-3">
                    <p>
                      <span className="font-semibold text-fg">{p.code}</span> {p.name} <span className="text-fg-muted">· {t(LEVEL_KEY[p.level]!)} · {dept.get(p.departmentId)} · {(p.months && p.months % 12 ? t("academics.monthsIntake", { months: p.months, intake: p.intake }) : t("academics.yearsIntake", { years: p.durationYears, intake: p.intake }))} · {p.regulator}{p.stream ? ` · ${streamLabel(p.stream, t)}` : ""}</span>{" "}
                      <Badge tone="info">{t("academics.thresholdBadge", { threshold: p.attendanceThreshold })}</Badge>
                    </p>
                    {!canEdit && underUgcButAicte(p) ? <p className="text-fg-muted">{t("streams.managementUgcWarning")}</p> : null}
                    {p.exitPoints.length ? <p className="text-fg-muted">{exitsSentence(p.exitPoints, t)}</p> : null}
                    <ProgrammeReturn t={t} programme={p} canEdit={canEdit} open={one(params.return) === p.id} page={PAGE} />
                    <ProgrammeSeats t={t} programme={p} seats={seats} canEdit={canEdit} />
                    {plans ? <ProgrammeYears t={t} programme={p} canEdit={canEdit} /> : null}
                    {canEdit ? (
                      <ActionForm action={saveProgrammeExitsAction} className="grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="id" value={p.id} />
                        <ExitFields t={t} exits={p.exitPoints} years={p.durationYears} />
                        <div className="self-end">
                          <Button type="submit" size="sm" variant="secondary">{t("academics.saveExits")}</Button>
                        </div>
                      </ActionForm>
                    ) : null}
                    {canEdit ? (
                      // TA-538: an existing programme keeps its regulator; the office corrects it here, the threshold that follows said before saving.
                      <ActionForm action={saveProgrammeRegulatorAction} className="grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="id" value={p.id} />
                        <ProgrammeRegulatorFields stream={p.stream} initialRegulator={p.regulator} initialThreshold={p.attendanceThreshold} level={p.level} state={region} aicteCourse={underUgcButAicte({ ...p, regulator: "UGC" })} />
                        <div className="self-end">
                          <Button type="submit" size="sm" variant="secondary">{t("streams.correctRegulator")}</Button>
                        </div>
                      </ActionForm>
                    ) : null}
                    {canEdit ? (
                      <ActionForm action={saveOutcomesAction} className="space-y-2">
                        <input type="hidden" name="programmeId" value={p.id} />
                        <TextAreaField label={t("academics.fieldPos")} name="outcomes" rows={3} defaultValue={pos.map((o) => `${o.code} | ${o.text}`).join("\n")} hint={t("academics.fieldOutcomesHint")} />
                        <Button type="submit" size="sm" variant="secondary">{t("academics.saveOutcomes")}</Button>
                      </ActionForm>
                    ) : pos.length ? (
                      <ul className="list-inside list-disc text-fg-muted">{pos.map((o) => <li key={o.code}>{`${o.code} — ${o.text}`}</li>)}</ul>
                    ) : null}
                    {canEdit ? <ProgrammeChange t={t} programme={p} departments={s.departments} word={tv("department", streams, t)} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
          {s.closedProgrammes?.length ? (
            <div className="space-y-2 text-sm">
              <h3 className="font-semibold text-fg">{t("academics.closedProgrammesTitle")}</h3>
              <ul className="divide-y divide-border">
                {s.closedProgrammes.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-fg-muted">{p.code} {p.name} · {t("academics.closedOn", { date: isoToDisplayDate(p.closedOn) })}</span>
                    {canEdit ? (
                      <ActionForm action={closeProgrammeAction}>
                        <input type="hidden" name="programmeId" value={p.id} />
                        <input type="hidden" name="closed" value="0" />
                        <Button type="submit" size="sm" variant="secondary" aria-label={`${t("academics.openAgain")}: ${p.code}`}>{t("academics.openAgain")}</Button>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {canEdit && s.departments.length ? (
            <ActionForm action={saveProgrammeAction} className="grid gap-3 sm:grid-cols-3">
              <SelectField label={tv("department", streams, t)} name="departmentId" required>
                {s.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SelectField>
              <TextField label={t("academics.fieldCode")} name="code" required maxLength={20} />
              <TextField label={t("academics.fieldName")} name="name" required maxLength={160} />
              <TextField label={t("academics.fieldYears")} name="durationYears" type="number" min={1} max={6} defaultValue={3} hint={t("academics.fieldYearsHint")} />
              <TextField label={t("academics.fieldMonths")} name="months" type="number" min={1} max={72} hint={t("academics.fieldMonthsHint")} />
              <TextField label={t("academics.fieldIntake")} name="intake" type="number" min={0} max={5000} defaultValue={60} />
              {/* TA-538: the stream, the regulator (no default where the stream lists several councils) and the threshold that follows, said before saving. */}
              <ProgrammeRegulatorFields streams={streams} streamLabels={Object.fromEntries(streams.map((st) => [st, streamLabel(st, t)]))} levels={PROGRAMME_LEVELS.map((l) => ({ value: l, label: t(LEVEL_KEY[l]!) }))} state={region} />
              {plans ? <TextField label={t("academics.fieldMaxYears")} name="maxYears" type="number" min={1} max={20} hint={t("academics.fieldMaxYearsHint")} /> : null}
              <ExitFields t={t} />
              <div className="self-end">
                <Button type="submit">{t("academics.addProgramme")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<ListChecksIcon weight="duotone" className="size-5" />} title={t("academics.schemesTitle")} description={t("academics.schemesBody")} />
        <CardBody className="space-y-4">
          {s.schemes.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.schemesNone")} description={t("academics.schemesNoneBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {s.schemes.map((sc) => (
                <li key={sc.id} className="py-2">
                  <span className="font-semibold text-fg">{sc.name}</span> <span className="text-fg-muted">· {s.programmes.find((p) => p.id === sc.programmeId)?.code} · {sc.effectiveYear}</span>
                  {unsaved.has(sc.id) ? (
                    <p>
                      <Badge tone="warn">{t("academics.rulesUnsaved")}</Badge>
                    </p>
                  ) : (
                    <p className="text-fg-muted">{t(sc.passingRules.finishBy === "COURSES" ? "academics.rulesLineCourses" : "academics.rulesLine", { pass: sc.passingRules.minPercentPerCourse, atkt: sc.passingRules.atktLimit, total: sc.passingRules.totalCredits, internal: sc.passingRules.internalMax, external: sc.passingRules.externalMax, min: sc.passingRules.minTermCredits, max: sc.passingRules.maxTermCredits })}</p>
                  )}
                  {unsaved.has(sc.id) ? null : <p className="text-fg-muted">{ownNumbers(rulesOf(JSON.stringify(sc.passingRules)))}</p>}
                  <p className="text-fg-muted">{sc.gradingTable.map((g) => `${g.grade} ${g.points} (${g.minPercent}%)`).join(" · ")}</p>
                  {canEdit ? (
                    <details className="mt-1" open={unsaved.has(sc.id)}>
                      <summary className="cursor-pointer font-medium text-fg">{t("academics.changeScheme")}</summary>
                      <p className="mt-1 text-fg-muted">{t("academics.changeRulesHint")}</p>
                      <ActionForm action={saveSchemeAction} className="mt-2 grid gap-3 sm:grid-cols-4">
                        <input type="hidden" name="id" value={sc.id} />
                        <input type="hidden" name="programmeId" value={sc.programmeId} />
                        <TextField className="sm:col-span-2" label={t("academics.fieldName")} name="name" required maxLength={120} defaultValue={sc.name} />
                        <TextField className="sm:col-span-2" label={t("academics.fieldEffectiveYear")} name="effectiveYear" type="number" min={2000} max={2100} defaultValue={sc.effectiveYear} />
                        <TextField label={t("academics.fieldPassPercent")} name="minPercentPerCourse" type="number" min={0} max={100} defaultValue={startOf(sc).minPercentPerCourse} hint={t("academics.fieldPassHint")} />
                        <TextField label={t("academics.fieldAtkt")} name="atktLimit" type="number" min={0} max={20} defaultValue={startOf(sc).atktLimit} />
                        <TextField label={t("academics.fieldTotalCredits")} name="totalCredits" type="number" min={1} max={400} defaultValue={startOf(sc).totalCredits} />
                        <TextField label={t("academics.fieldInternalMax")} name="internalMax" type="number" min={1} max={200} defaultValue={startOf(sc).internalMax} hint={unsaved.has(sc.id) ? t("academics.rulesSuggestedHint") : undefined} />
                        <TextField label={t("academics.fieldExternalMax")} name="externalMax" type="number" min={0} max={200} defaultValue={startOf(sc).externalMax} />
                        <TextField label={t("academics.fieldMinTermCredits")} name="minTermCredits" type="number" min={0} max={60} defaultValue={startOf(sc).minTermCredits} />
                        <TextField label={t("academics.fieldMaxTermCredits")} name="maxTermCredits" type="number" min={1} max={60} defaultValue={startOf(sc).maxTermCredits} />
                        <SchemeRuleFields t={t} rules={rulesOf(JSON.stringify(startOf(sc)))} />
                        {plans ? <SchemeMarksFields rules={rulesOf(JSON.stringify(startOf(sc)))} /> : null}
                        <TextAreaField className="sm:col-span-2" label={t("academics.fieldGrading")} name="gradingTable" rows={8} defaultValue={sc.gradingTable.length >= 2 ? sc.gradingTable.map((g) => `${g.grade} ${g.points} ${g.minPercent}`).join("\n") : unsaved.has(sc.id) ? DEFAULT_GRADES : gradingTableOf(null).map((g) => `${g.grade} ${g.points} ${g.minPercent}`).join("\n")} hint={t("academics.fieldGradingHint")} />
                        <div className="self-end">
                          <Button type="submit" size="sm">{t("academics.saveRules")}</Button>
                        </div>
                      </ActionForm>
                      <div className="mt-3">
                        <RemoveEntry t={t} kind="SCHEME" id={sc.id} name={sc.name} back={PAGE} />
                      </div>
                    </details>
                  ) : null}
                  <p><Link href={`/admin/academics/credits?scheme=${sc.id}`} className="font-medium text-accent-strong underline underline-offset-2">{t("academics.headsLink")}</Link></p>
                  <AttainmentRulesPart t={t} schemeId={sc.id} rules={sc.passingRules.attainment ?? DEFAULT_ATTAINMENT} canEdit={canEdit} />
                </li>
              ))}
            </ul>
          )}
          {canEdit && s.programmes.length ? (
            <ActionForm action={saveSchemeAction} className="grid gap-3 sm:grid-cols-4">
              <SelectField label={t("academics.fieldProgramme")} name="programmeId" required>
                {s.programmes.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
              </SelectField>
              <TextField label={t("academics.fieldName")} name="name" required maxLength={120} />
              <TextField label={t("academics.fieldEffectiveYear")} name="effectiveYear" type="number" min={2000} max={2100} defaultValue={2024} />
              <TextField label={t("academics.fieldPassPercent")} name="minPercentPerCourse" type="number" min={0} max={100} defaultValue={R.minPercentPerCourse} hint={t("academics.fieldPassHint")} />
              <TextField label={t("academics.fieldAtkt")} name="atktLimit" type="number" min={0} max={20} defaultValue={R.atktLimit} />
              <TextField label={t("academics.fieldTotalCredits")} name="totalCredits" type="number" min={1} max={400} defaultValue={R.totalCredits} />
              <TextField label={t("academics.fieldInternalMax")} name="internalMax" type="number" min={1} max={200} defaultValue={R.internalMax} hint={t("academics.rulesSuggestedHint")} />
              <TextField label={t("academics.fieldExternalMax")} name="externalMax" type="number" min={0} max={200} defaultValue={R.externalMax} />
              <TextField label={t("academics.fieldMinTermCredits")} name="minTermCredits" type="number" min={0} max={60} defaultValue={R.minTermCredits} />
              <TextField label={t("academics.fieldMaxTermCredits")} name="maxTermCredits" type="number" min={1} max={60} defaultValue={R.maxTermCredits} />
              <SchemeRuleFields t={t} rules={rulesOf(JSON.stringify(R))} />
              {plans ? <SchemeMarksFields rules={rulesOf(JSON.stringify(R))} /> : null}
              <TextAreaField className="sm:col-span-2" label={t("academics.fieldGrading")} name="gradingTable" rows={8} defaultValue={DEFAULT_GRADES} hint={t("academics.fieldGradingHint")} />
              <div className="self-end">
                <Button type="submit">{t("academics.addScheme")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<BooksIcon weight="duotone" className="size-5" />} title={t("academics.coursesTitle")} description={t("academics.coursesBody")} />
        <CardBody className="space-y-4">
          {edited ? (
            <EditBox t={t} name={edited.code} back={PAGE}>
              <ActionForm action={saveCourseAction} className="grid gap-3 sm:grid-cols-4">
                <input type="hidden" name="id" value={edited.id} />
                <input type="hidden" name="schemeId" value={edited.schemeId} />
                <input type="hidden" name="version" value={courseVersion(edited)} />
                <TextField label={t("academics.fieldCode")} name="code" required maxLength={20} defaultValue={edited.code} />
                <TextField className="sm:col-span-2" label={t("academics.fieldName")} name="name" required maxLength={160} defaultValue={edited.name} />
                <TextField label={t("academics.fieldSemester")} name="semester" type="number" min={1} max={12} defaultValue={edited.semester} />
                <TextField label={t("academics.fieldCreditsL")} name="creditsL" type="number" min={0} max={12} defaultValue={edited.creditsL} />
                <TextField label={t("academics.fieldCreditsT")} name="creditsT" type="number" min={0} max={12} defaultValue={edited.creditsT} />
                <TextField label={t("academics.fieldCreditsP")} name="creditsP" type="number" min={0} max={12} defaultValue={edited.creditsP} />
                <ExactCreditsField t={t} tenths={edited.creditsTenths} />
                <SelectField label={t("academics.fieldKind")} name="kind" defaultValue={edited.kind}>
                  {COURSE_KINDS.map((k) => <option key={k} value={k}>{t(KIND_KEY[k]!)}</option>)}
                </SelectField>
                <PrescribedHoursFields t={t} hours={edited.hours} streams={streams} />
                <NeededCourseField t={t} courses={s.courses.filter((k) => k.schemeId === edited.schemeId && k.id !== edited.id)} chosen={s.courses.find((k) => k.id === edited.neededCourseId)} />
                <TextAreaField className="sm:col-span-3" label={t("academics.fieldCos")} name="outcomes" rows={Math.max(3, edited.outcomes.length)} defaultValue={edited.outcomes.map((o) => `${o.code} | ${o.text}`).join("\n")} hint={t("academics.fieldOutcomesHint")} />
                <div className="self-end">
                  <Button type="submit">{t("common.save")}</Button>
                </div>
              </ActionForm>
              <RemoveEntry t={t} kind="COURSE" id={edited.id} name={edited.code} back={PAGE} />
            </EditBox>
          ) : null}
          {s.courses.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.coursesNone")} description={t("academics.coursesNoneBody")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("academics.fieldCode")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldName")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldSemester")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldCredits")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldKind")}</th>
                    {plans ? <th scope="col" className={TH}>{t("academics.planColumn")}</th> : null}
                    <th scope="col" className={TH}>{t("academics.colOutcomes")}</th>
                    {canEdit ? <th scope="col" className={TH}>{t("academics.colMapping")}</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {s.courses.map((k) => (
                    <tr key={k.id}>
                      <td className={TD}>{k.code}{canEdit ? <span className="block"><ChangeLink t={t} href={`${PAGE}?edit=${k.id}`} name={k.code} /></span> : null}</td>
                      <td className={TD}>{k.name}{k.neededCourseId ? <span className="block text-fg-muted">{t("academics.neededLine", { code: s.courses.find((x) => x.id === k.neededCourseId)?.code ?? "—" })}</span> : null}</td>
                      <td className={TD}>{k.semester}</td>
                      <td className={TD}>{k.noCredit ? t("academics.noCredit") : t("academics.creditsLtp", { credits: exactCredits(k), l: k.creditsL, t: k.creditsT, p: k.creditsP })}{k.hours ? <span className="block text-fg-muted">{t("academics.hoursPrescribedLine", { hours: LECTURE_KINDS.filter((x) => k.hours?.[x]).map((x) => `${lectureKindLabel(x, t, streams)} ${k.hours![x]}`).join(" · ") })}</span> : null}</td>
                      <td className={TD}>{t(KIND_KEY[k.kind]!)}</td>
                      {plans ? <td className={TD}><CourseMarks t={t} course={{ ...k, marksPlan: k.marksPlan ?? null }} scheme={plans.schemes.find((sc) => sc.id === k.schemeId)!} /></td> : null}
                      <td className={TD}>
                        <span className="flex items-center gap-1 text-fg-muted">
                          <TargetIcon className="size-4" aria-hidden />
                          {k.outcomes.map((o) => o.code).join(", ") || "—"}
                        </span>
                      </td>
                      {canEdit ? (
                        <td className={TD}>
                          <ActionForm action={saveMappingAction} className="flex flex-wrap items-start gap-2">
                            <input type="hidden" name="courseId" value={k.id} />
                            <textarea aria-label={t("academics.colMapping")} className={fieldClass("min-w-40")} name="mapping" rows={2} defaultValue={k.mapping.map((x) => `${x.coCode} ${x.poCode} ${x.level}`).join("\n")} />
                            <Button type="submit" size="sm" variant="secondary">{t("common.save")}</Button>
                          </ActionForm>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {canEdit && MARKS_PLAN_OPEN && !plans && s.courses.length ? (
            <div className="space-y-1 text-sm">
              <Link href="/admin/academics/programmes?marks=1#marks" className="font-medium text-accent-strong underline underline-offset-2">{t("academics.ownMarksLink")}</Link>
              <p className="text-fg-muted">{t("academics.ownMarksOpens")}</p>
            </div>
          ) : null}
          {canEdit && plans && plans.courses.length ? (
            // The card is long: the link that opens these fields brings the page to them.
            <div id="marks" className="scroll-mt-24">
              <MarksPlanEditor courses={plans.courses} schemes={plans.schemes} action={saveCourseMarksAction} />
            </div>
          ) : null}
          {canEdit && s.schemes.length ? (
            <ActionForm action={saveCourseAction} className="grid gap-3 sm:grid-cols-4">
              <SelectField label={t("academics.fieldScheme")} name="schemeId" required>
                {s.schemes.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
              </SelectField>
              <TextField label={t("academics.fieldCode")} name="code" required maxLength={20} />
              <TextField label={t("academics.fieldName")} name="name" required maxLength={160} />
              <TextField label={t("academics.fieldSemester")} name="semester" type="number" min={1} max={12} defaultValue={1} />
              {plans ? (
                <CourseCreditFields />
              ) : (
                <>
                  <TextField label={t("academics.fieldCreditsL")} name="creditsL" type="number" min={0} max={12} defaultValue={3} />
                  <TextField label={t("academics.fieldCreditsT")} name="creditsT" type="number" min={0} max={12} defaultValue={0} />
                  <TextField label={t("academics.fieldCreditsP")} name="creditsP" type="number" min={0} max={12} defaultValue={1} />
                  <ExactCreditsField t={t} />
                </>
              )}
              <SelectField label={t("academics.fieldKind")} name="kind" defaultValue="CORE">
                {COURSE_KINDS.map((k) => <option key={k} value={k}>{t(KIND_KEY[k]!)}</option>)}
              </SelectField>
              <PrescribedHoursFields t={t} streams={streams} />
              <NeededCourseField t={t} courses={s.courses} schemes={s.schemes} />
              <TextAreaField className="sm:col-span-3" label={t("academics.fieldCos")} name="outcomes" rows={3} hint={t("academics.fieldOutcomesHint")} />
              <div className="self-end">
                <Button type="submit">{t("academics.addCourse")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}

/** What was typed when the programme was made, to be put right; and the way to close it or, made by mistake, to take it off. */
function ProgrammeChange({ t, programme: p, departments, word }: { t: Translate; programme: AcademicsStructure["programmes"][number]; departments: AcademicsStructure["departments"]; word: string }) {
  return (
    <details>
      <summary className="cursor-pointer font-medium text-fg">{t("academics.changeProgramme")}</summary>
      <div className="mt-2 space-y-3">
        <ActionForm action={saveProgrammeBasicsAction} className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="id" value={p.id} />
          <TextField label={t("academics.fieldCode")} name="code" required maxLength={20} defaultValue={p.code} />
          <TextField className="sm:col-span-2" label={t("academics.fieldName")} name="name" required maxLength={160} defaultValue={p.name} />
          <SelectField label={word} name="departmentId" defaultValue={p.departmentId}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </SelectField>
          <SelectField label={t("academics.fieldLevel")} name="level" defaultValue={p.level}>
            {PROGRAMME_LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_KEY[l]!)}</option>)}
          </SelectField>
          <TextField label={t("academics.fieldYears")} name="durationYears" type="number" min={1} max={6} defaultValue={p.durationYears} hint={t("academics.fieldYearsHint")} />
          <TextField label={t("academics.fieldMonths")} name="months" type="number" min={1} max={72} defaultValue={p.months ?? ""} hint={t("academics.fieldMonthsHint")} />
          <div>
            <Button type="submit" size="sm">{t("common.save")}</Button>
          </div>
        </ActionForm>
        <ActionForm action={closeProgrammeAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="programmeId" value={p.id} />
          <input type="hidden" name="closed" value="1" />
          <Button type="submit" size="sm" variant="secondary">{t("academics.closeProgramme", { name: p.code })}</Button>
          <span className="text-fg-muted">{t("academics.closeProgrammeHint")}</span>
        </ActionForm>
        <RemoveEntry t={t} kind="PROGRAMME" id={p.id} name={p.code} back={PAGE} />
      </div>
    </details>
  );
}

/** The most years a student has from admission (EXAM-11): the last day of an old paper is counted from it. */
function ProgrammeYears({ t, programme, canEdit }: { t: Translate; programme: { id: string; maxYears?: number | null }; canEdit: boolean }) {
  const most = programme.maxYears ?? null;
  if (!canEdit) return most === null ? null : <p className="text-fg-muted">{`${t("academics.fieldMaxYears")}: ${most}`}</p>;
  return (
    <ActionForm action={saveProgrammeYearsAction} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="id" value={programme.id} />
      <TextField className="sm:col-span-2" label={t("academics.fieldMaxYears")} name="maxYears" type="number" min={1} max={20} defaultValue={most ?? ""} hint={t("academics.fieldMaxYearsHint")} />
      <div className={BESIDE_BOX}>
        <Button type="submit" size="sm" variant="secondary">{t("academics.saveMaxYears")}</Button>
      </div>
    </ActionForm>
  );
}

/** The seats that hold this session and by whose letter, those of each of the last years, and the office's form, which shows what was typed and not a letter's number. */
function ProgrammeSeats({ t, programme, seats, canEdit }: { t: Translate; programme: { id: string; intake: number }; seats: Awaited<ReturnType<typeof programmeSeats>>; canEdit: boolean }) {
  const rows = seats.years.map((year) => ({ year, label: sessionWords(year), typedAs: seats.typedOf(programme, year), ...seats.of(programme, year) }));
  const now = rows.at(-1)!;
  const by = (r: (typeof rows)[number], before: string, after: string) => ({ year: r.label, seats: r.seats, body: r.body ? seatBodyWords(t, r.body) : "", number: r.letter ? `${before}${r.letter}${after}` : "" });
  const lineOf = (r: (typeof rows)[number]) => (r.from === "letter" ? t("academics.seatsOfYearBy", by(r, ", ", "")) : r.letter ? t("academics.seatsOfYearLetter", { year: r.label, seats: r.seats, letter: r.letter }) : t("academics.seatsOfYear", { year: r.label, seats: r.seats }));
  const typedYears = rows.filter((r) => r.from === "typed" && r.seats > 0).map((r) => r.label);
  return (
    <>
    {now.notBegun ? null : <p className="break-words text-fg-muted">{now.from === "letter" ? t("academics.seatsNowLetter", by(now, " (", ")")) : t(now.seats === 0 ? "academics.seatsNowNone" : "academics.seatsNowTyped", { year: now.label, seats: now.seats })}{lettersMissing(t, now.missing, now.year)}</p>}
    <details>
      <summary className="cursor-pointer font-medium text-fg">{t("academics.intakeByYearTitle")}</summary>
      <p className="mt-1 break-words text-fg-muted">{rows.map(lineOf).join(" · ")}</p>
      {typedYears.length ? <p className="mt-1 text-fg-muted">{t("academics.seatsYearsTyped", { years: typedYears.join(", ") })}</p> : null}
      {canEdit ? (
        <ActionForm action={saveProgrammeIntakeAction} className="mt-2 space-y-3">
          <input type="hidden" name="programmeId" value={programme.id} />
          <p className="text-fg-muted">{t("academics.seatsHint")}</p>
          {rows.map((r) => (
            <div key={r.year} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="year" value={r.year} />
              <TextField label={t("academics.fieldSeatsOf", { year: r.label })} name={`seats${r.year}`} type="number" min={0} max={5000} defaultValue={r.typedAs.seats} />
              <TextField label={t("academics.fieldSeatsLetter", { year: r.label })} name={`letter${r.year}`} maxLength={80} defaultValue={r.typedAs.letter ?? ""} />
              <DateField label={t("academics.fieldSeatsLetterOn", { year: r.label })} name={`letterOn${r.year}`} defaultValue={r.typedAs.letterOn ?? ""} />
            </div>
          ))}
          <Button type="submit" size="sm" variant="secondary">{t("academics.saveSeats")}</Button>
        </ActionForm>
      ) : null}
    </details>
    </>
  );
}

/** The figures a scheme's courses work out attainment by, and the office's form to set them. The final examination's share starts empty: it is the college's to choose. */
function AttainmentRulesPart({ t, schemeId, rules, canEdit }: { t: Awaited<ReturnType<typeof getT>>; schemeId: string; rules: AttainmentRules; canEdit: boolean }) {
  const final = rules.finalPercent;
  return (
    <>
      <p className="text-fg-muted">
        {t("academics.attainmentRulesLine", { target: rules.targetPercent, three: rules.level3, two: rules.level2, one: rules.level1, survey: rules.surveyPercent })} · {final === null ? t("academics.attainmentRulesNoFinal") : t("academics.attainmentRulesFinal", { final, internal: 100 - final })}
      </p>
      {canEdit ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-sm">{t("academics.attainmentRulesTitle")}</summary>
          <ActionForm action={saveAttainmentRulesAction} className="mt-2 grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="id" value={schemeId} />
            <TextField label={t("academics.fieldFinalPercent")} name="finalPercent" type="number" min={0} max={100} defaultValue={final ?? ""} hint={t("academics.fieldFinalPercentHint")} />
            <TextField label={t("academics.fieldTargetPercent")} name="targetPercent" type="number" min={1} max={100} required defaultValue={rules.targetPercent} />
            <TextField label={t("academics.fieldSurveyPercent")} name="surveyPercent" type="number" min={0} max={100} required defaultValue={rules.surveyPercent} />
            <TextField label={t("academics.fieldLevelPercent", { level: 3 })} name="level3" type="number" min={1} max={100} required defaultValue={rules.level3} />
            <TextField label={t("academics.fieldLevelPercent", { level: 2 })} name="level2" type="number" min={1} max={100} required defaultValue={rules.level2} />
            <TextField label={t("academics.fieldLevelPercent", { level: 1 })} name="level1" type="number" min={1} max={100} required defaultValue={rules.level1} />
            <div className="self-end">
              <Button type="submit" size="sm">{t("academics.saveAttainmentRules")}</Button>
            </div>
          </ActionForm>
        </details>
      ) : null}
    </>
  );
}
