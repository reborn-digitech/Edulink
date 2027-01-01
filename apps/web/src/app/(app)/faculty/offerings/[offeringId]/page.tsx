import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlusIcon, CalendarXIcon, ClipboardTextIcon, FileTextIcon, HourglassMediumIcon, LockIcon, TargetIcon } from "@phosphor-icons/react/ssr";
import { exactKindOf, COURSE_FILE_ITEM_KINDS, EXTRA_CLASS_KINDS, INTERNAL_KINDS, SINGLE_CLASS_KINDS, type InternalSheet } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { TabBar } from "@/components/ui/tabs";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ModuleOff } from "@/components/module-off";
import { LINK, ModuleFlash, NUM, TD, TH } from "@/components/module-flash";
import { ATTAINMENT_BASIS_KEY, clock, INTERNAL_KIND_KEY, ITEM_KEY, lectureKindLabel } from "@/components/academics/parts";
import { MarksParts, PartSelect } from "@/components/academics/marks-parts";
import { CorrectionsCard } from "@/components/academics/corrections";
import { AttendanceReportTable } from "@/components/academics/report-table";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { courseFile } from "@/lib/academics-coursefile";
import { DEFAULT_ATTAINMENT } from "@/lib/academics-rules";
import { internalSheet } from "@/lib/academics-assessment";
import { attendanceReport, singleClassesOf } from "@/lib/academics-attendance";
import { courseHours } from "@/lib/academics-hours";
import { streamsOf } from "@/lib/streams";
import { CourseHoursTable } from "@/components/academics/course-hours";
import { classesOfDay } from "@/lib/lecture-changes";
import { formatInZone, isoToDisplayDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { getLocale, getT } from "@/lib/i18n/server";
import { coverageLineText } from "@/lib/count-copy";
import type { ActiveContext } from "@/lib/session";
import { addItemAction, addSingleClassAction, lockAction, moderateAction, releaseAction, removeComponentAction, removeSingleClassAction, reviewAction, saveComponentAction, saveMarksAction, savePlanAction } from "../../actions";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TableScroll } from "@/components/ui/table-scroll";
import { fieldClass } from "@/components/ui/field-class";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.offeringTitle") };
}

type Tab = "file" | "marks" | "attendance";

/**
 * One offering for its faculty member, a colleague of the department and the
 * HOD: the course file (plan by week with outcomes, coverage against the
 * term, resources and question papers, the HOD's review, CO and PO
 * attainment), the internal marks (components, entry, countersign, release,
 * lock) and the attendance by student.
 */
export default async function OfferingPage({ params, searchParams }: { params: Promise<{ offeringId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("FACULTY", "HOD");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const { offeringId } = await params;
  const sp = await searchParams;
  const tab: Tab = sp.tab === "marks" || sp.tab === "attendance" ? sp.tab : "file";
  const file = await courseFile(ctx, offeringId);
  const base = `/faculty/offerings/${offeringId}`;
  return (
    <div className="space-y-6">
      <PageHeader title={[file.courseCode, file.courseName].join(" · ")} description={[file.divisionName, file.facultyName].filter(Boolean).join(" · ") || undefined} />
      <TabBar
        ariaLabel={t("academics.offeringTitle")}
        current={tab}
        tabs={[
          { key: "file", href: base, label: t("academics.tabCourseFile") },
          { key: "marks", href: `${base}?tab=marks`, label: t("academics.tabInternal") },
          { key: "attendance", href: `${base}?tab=attendance`, label: t("academics.tabAttendance") },
        ]}
      />
      <ModuleFlash t={t} params={sp} />
      {tab === "file" ? <FileTab t={t} file={file} /> : tab === "marks" ? <><MarksTab t={t} offeringId={offeringId} ctx={ctx} /><CorrectionsCard ctx={ctx} offeringId={offeringId} /></> : <AttendanceTab t={t} offeringId={offeringId} ctx={ctx} locale={locale} day={typeof sp.day === "string" ? sp.day : null} />}
    </div>
  );
}

type T = Awaited<ReturnType<typeof getT>>;
type Ctx = ActiveContext;

function FileTab({ t, file }: { t: T; file: Awaited<ReturnType<typeof courseFile>> }) {
  const rules = file.attainment.rules ?? DEFAULT_ATTAINMENT;
  const planText = file.plan.map((w) => `${w.week} | ${w.topic} | ${w.coCodes.join(" ")} | ${w.taughtOn ? w.taughtOn.split("-").reverse().join("/") : ""}`).join("\n");
  return (
    <>
      <Card>
        <CardHeader icon={<FileTextIcon weight="duotone" className="size-5" />} title={t("academics.planTitle")} description={coverageLineText(t, { taught: file.taught, planned: file.plan.length, expected: file.expected, elapsed: file.termElapsedPercent })} />
        <CardBody className="space-y-4">
          {file.behind ? <Badge tone="danger">{t("academics.behindBody")}</Badge> : null}
          {file.outcomes.length ? <ul className="list-inside list-disc text-sm text-fg-muted">{file.outcomes.map((o) => <li key={o.code}>{`${o.code} — ${o.text}`}</li>)}</ul> : null}
          {file.plan.length ? (
            <ol className="space-y-1 text-sm">
              {file.plan.map((w) => (
                <li key={w.week}>
                  <span className="tabular-nums text-fg-muted">{t("academics.weekN", { n: w.week })}</span> {w.topic} <span className="text-fg-muted">{w.coCodes.join(", ")}</span> {w.taughtOn ? <Badge tone="ok">{t("academics.taughtOn", { date: isoToDisplayDate(w.taughtOn) })}</Badge> : null}
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.planNone")} description={t("academics.planNoneBody")} />
          )}
          {file.canEdit ? (
            <ActionForm action={savePlanAction} className="space-y-2">
              <input type="hidden" name="offeringId" value={file.offeringId} />
              <TextAreaField label={t("academics.fieldPlan")} name="plan" rows={8} defaultValue={planText} hint={t("academics.fieldPlanHint")} />
              <Button type="submit" variant="secondary">{t("academics.savePlan")}</Button>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<ClipboardTextIcon weight="duotone" className="size-5" />} title={t("academics.itemsTitle")} description={t("academics.itemsBody")} />
        <CardBody className="space-y-4">
          {file.items.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.itemsNone")} description={t("academics.itemsNoneBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {file.items.map((i) => (
                <li key={i.id} className="py-2">
                  <Badge tone="neutral">{t(ITEM_KEY[i.kind]!)}</Badge>{" "}
                  {i.fileId ? <a className={LINK} href={`/api/files/${encodeURIComponent(i.fileId)}`} target="_blank" rel="noreferrer">{i.title}</a> : i.url ? <a className={LINK} href={i.url} target="_blank" rel="noreferrer noopener">{i.title}</a> : i.title}{" "}
                  <span className="text-fg-muted">{i.coCodes.join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
          {file.canEdit ? (
            <ActionForm action={addItemAction} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="offeringId" value={file.offeringId} />
              <SelectField label={t("academics.fieldItemKind")} name="kind" defaultValue="RESOURCE">
                {COURSE_FILE_ITEM_KINDS.map((k) => <option key={k} value={k}>{t(ITEM_KEY[k]!)}</option>)}
              </SelectField>
              <TextField label={t("academics.fieldTitle")} name="title" required maxLength={160} />
              <TextField label={t("academics.fieldCoCodes")} name="coCodes" hint={t("academics.fieldCoCodesHint")} />
              <TextField label={t("academics.fieldLink")} name="url" type="url" maxLength={500} />
              <FileField label={t("academics.fieldFile")} name="file" />
              <div className="self-end">
                <Button type="submit">{t("academics.addItem")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<TargetIcon weight="duotone" className="size-5" />} title={t("academics.attainmentTitle")} description={t("academics.attainmentBody", { target: rules.targetPercent, three: rules.level3, two: rules.level2, one: rules.level1 })} />
        <CardBody className="space-y-3">
          {file.attainment.cos.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.attainmentNone")} description={t("academics.attainmentNoneBody")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("academics.colOutcome")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colReached")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colDirect")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colFinal")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colIndirect")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colLevel")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {file.attainment.cos.map((c) => (
                    <tr key={c.code}>
                      <td className={TD}>{c.code}</td>
                      <td className={NUM}>{c.assessed ? t("academics.reachedOf", { reached: c.reached, assessed: c.assessed }) : t("academics.notAssessed")}</td>
                      <td className={NUM}>{c.direct ?? "—"}</td>
                      <td className={NUM}>{c.final === null || c.final === undefined ? "—" : `${c.final} (${t("academics.reachedOf", { reached: c.finalReached ?? 0, assessed: c.finalAssessed ?? 0 })})`}</td>
                      <td className={NUM}>{c.indirect ?? "—"}</td>
                      <td className={NUM}>{c.level ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {file.attainment.pos.length ? <p className="text-sm text-fg-muted">{file.attainment.pos.map((p) => `${p.code} ${p.attainment ?? "—"}`).join(" · ")}</p> : null}
          <p className="text-sm text-fg-muted">{t(file.attainment.noFinal ? "academics.attainmentNoFinal" : ATTAINMENT_BASIS_KEY[file.attainment.basis ?? "UNSET"], { internal: 100 - (rules.finalPercent ?? 0), final: rules.finalPercent ?? 0 })}</p>
          <p className="text-sm text-fg-muted">{t("academics.attainmentSurveyShare", { survey: rules.surveyPercent })} {t("collegeHub.indirectFromSurvey")}</p>
          <p className="text-sm text-fg-muted">{t("academics.attainmentAbsent")}</p>
          <p className="text-sm text-fg-muted">{t("academics.attainmentSelf")}</p>
        </CardBody>
      </Card>
      <Card>
        <CardBody className="space-y-2 pt-5 text-sm">
          {file.review ? <p>{t("academics.reviewedLine", { name: file.review.byName ?? "—", note: file.review.note || "—" })}</p> : <p className="text-fg-muted">{t("academics.notReviewed")}</p>}
          {file.canReview ? (
            <ActionForm action={reviewAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="offeringId" value={file.offeringId} />
              <input aria-label={t("academics.fieldNote")} className={fieldClass("max-w-md")} name="note" maxLength={400} placeholder={t("academics.fieldNote")} />
              <Button type="submit" size="sm">{t("academics.markReviewed")}</Button>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </>
  );
}

/** A test's name, kind, marks and outcomes put right; one nobody has a mark in can be taken off. */
function ComponentChange({ t, offeringId, component: k, parts }: { t: T; offeringId: string; component: InternalSheet["components"][number]; parts: InternalSheet["parts"] }) {
  return (
    <details className="w-full">
      <summary className="cursor-pointer font-medium text-fg">{t("academics.changeTest")}</summary>
      <div className="mt-2 space-y-3">
        {k.moderated ? <p className="text-fg-muted">{t("academics.changeTestHint")}</p> : null}
        <ActionForm action={saveComponentAction} className="grid gap-3 sm:grid-cols-6">
          <input type="hidden" name="offeringId" value={offeringId} />
          <input type="hidden" name="id" value={k.id} />
          <TextField className="sm:col-span-2" label={t("academics.fieldName")} name="name" required maxLength={80} defaultValue={k.name} />
          <SelectField label={t("academics.fieldKind")} name="kind" defaultValue={k.kind}>
            {INTERNAL_KINDS.map((x) => <option key={x} value={x}>{t(INTERNAL_KIND_KEY[x]!)}</option>)}
          </SelectField>
          <TextField label={t("academics.fieldMaxMarks")} name="maxMarks" type="number" min={1} max={500} defaultValue={k.maxMarks} />
          <TextField label={t("academics.fieldWeight")} name="weight" type="number" min={1} max={200} defaultValue={k.weight} />
          <TextField label={t("academics.fieldCoCodes")} name="coCodes" defaultValue={k.coCodes.join(", ")} />
          <PartSelect t={t} parts={parts} value={k.partKey ?? ""} className="sm:col-span-2" />
          <div>
            <Button type="submit" size="sm">{t("common.save")}</Button>
          </div>
        </ActionForm>
        {k.enteredCount === 0 ? (
          <ActionForm action={removeComponentAction}>
            <input type="hidden" name="offeringId" value={offeringId} />
            <input type="hidden" name="componentId" value={k.id} />
            <ConfirmSubmit size="sm" variant="secondary" confirm={t("academics.removeConfirm", { name: k.name })}>{t("academics.removeEntry", { name: k.name })}</ConfirmSubmit>
          </ActionForm>
        ) : null}
      </div>
    </details>
  );
}

async function MarksTab({ t, offeringId, ctx }: { t: T; offeringId: string; ctx: Ctx }) {
  const sheet = await internalSheet(ctx, offeringId);
  // With one part its figure is the total.
  const byPart = sheet.parts && sheet.parts.length > 1 ? sheet.parts : [];
  return (
    <Card>
      <CardHeader icon={<ClipboardTextIcon weight="duotone" className="size-5" />} title={t("academics.internalTitle", { max: sheet.internalMax })} description={sheet.parts?.length === 0 ? undefined : t("academics.internalBody", { total: sheet.weightTotal, max: sheet.internalMax })} />
      <CardBody className="space-y-5">
        {sheet.locked ? (
          <p className="flex items-center gap-2 text-sm font-medium text-ok">
            <LockIcon className="size-4" aria-hidden /> {t("academics.lockedLine", { name: sheet.locked.byName ?? "—" })}
          </p>
        ) : null}
        {sheet.components.length === 0 ? sheet.parts?.length === 0 ? null : (
          <EmptyState className="border-0 bg-transparent py-4" title={t("academics.componentsNone")} description={t("academics.componentsNoneBody")} />
        ) : (
          <ul className="divide-y divide-border text-sm">
            {sheet.components.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium text-fg">{k.name}</span> <span className="text-fg-muted">{[t(INTERNAL_KIND_KEY[k.kind]!), t("academics.maxWeight", { max: k.maxMarks, weight: k.weight }), k.coCodes.join(", "), sheet.students.length ? t("academics.enteredN", { n: k.enteredCount, of: sheet.students.length }) : null].filter(Boolean).join(" · ")}</span>{" "}
                  {k.moderated ? <Badge tone="ok">{t("academics.countersigned", { name: k.moderatedByName ?? "—" })}</Badge> : <Badge tone="warn">{t("academics.notCountersigned")}</Badge>} {k.released ? <Badge tone="info">{t("academics.releasedBadge")}</Badge> : null}
                </span>
                <span className="flex gap-2">
                  {sheet.canModerate && !k.moderated ? (
                    <form action={moderateAction}>
                      <input type="hidden" name="offeringId" value={offeringId} />
                      <input type="hidden" name="componentId" value={k.id} />
                      <Button type="submit" size="sm" variant="secondary">{t("academics.countersign")}</Button>
                    </form>
                  ) : null}
                  {sheet.canRelease && k.moderated && !k.released ? (
                    <form action={releaseAction}>
                      <input type="hidden" name="offeringId" value={offeringId} />
                      <input type="hidden" name="componentId" value={k.id} />
                      <Button type="submit" size="sm">{t("academics.release")}</Button>
                    </form>
                  ) : null}
                </span>
                {sheet.canEnter && !k.released ? <ComponentChange t={t} offeringId={offeringId} component={k} parts={sheet.parts} /> : null}
              </li>
            ))}
          </ul>
        )}
        {sheet.components.length && sheet.students.length ? <p className="text-sm"><Link className={LINK} href={`/faculty/offerings/${offeringId}/print?sheet=marks`}>{t("academics.printMarks")}</Link></p> : null}
        <MarksParts t={t} sheet={sheet} save={saveComponentAction} />
        {sheet.canEnter ? (
          <ActionForm action={saveComponentAction} className="grid gap-3 sm:grid-cols-6">
            <input type="hidden" name="offeringId" value={offeringId} />
            <TextField className="sm:col-span-2" label={t("academics.fieldName")} name="name" required maxLength={80} />
            <SelectField label={t("academics.fieldKind")} name="kind" defaultValue="UNIT_TEST">
              {INTERNAL_KINDS.map((k) => <option key={k} value={k}>{t(INTERNAL_KIND_KEY[k]!)}</option>)}
            </SelectField>
            <TextField label={t("academics.fieldMaxMarks")} name="maxMarks" type="number" min={1} max={500} defaultValue={20} />
            <TextField label={t("academics.fieldWeight")} name="weight" type="number" min={1} max={200} defaultValue={10} />
            <TextField label={t("academics.fieldCoCodes")} name="coCodes" />
            <PartSelect t={t} parts={sheet.parts} className="sm:col-span-2" />
            <div>
              <Button type="submit" variant="secondary">{t("academics.addComponent")}</Button>
            </div>
          </ActionForm>
        ) : null}
        {sheet.students.length && sheet.components.length ? (
          <TableScroll>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={TH}>{t("academics.colStudent")}</th>
                  {sheet.components.map((k) => <th key={k.id} scope="col" className={`${TH} text-right`}>{`${k.name} (${k.maxMarks})`}</th>)}
                  {byPart.map((p) => <th key={p.key} scope="col" className={`${TH} text-right`}>{`${p.name} (${p.max})`}</th>)}
                  <th scope="col" className={`${TH} text-right`}>{t("academics.colTotal", { max: sheet.internalMax })}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sheet.students.map((s) => (
                  <tr key={s.studentMembershipId}>
                    <td className={TD}>
                      <span className="tabular-nums text-fg-muted">{s.rollNumber ?? ""}</span> {s.name}
                    </td>
                    {sheet.components.map((k) => {
                      const m = s.marks[k.id];
                      return <td key={k.id} className={NUM}>{m === undefined ? "—" : m === null ? t("academics.absentShort") : m}</td>;
                    })}
                    {byPart.map((p) => <td key={p.key} className={NUM}>{s.parts?.[p.key] ?? "—"}</td>)}
                    <td className={NUM}>{s.total ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
        {sheet.canEnter && sheet.components.some((k) => !k.released) && sheet.students.length ? (
          <ActionForm action={saveMarksAction} className="space-y-3">
            <input type="hidden" name="offeringId" value={offeringId} />
            <SelectField label={t("academics.fieldComponent")} name="componentId" required>
              {sheet.components.filter((k) => !k.released).map((k) => <option key={k.id} value={k.id}>{`${k.name} (${k.maxMarks})`}</option>)}
            </SelectField>
            <div className="grid gap-2 sm:grid-cols-3">
              {sheet.students.map((s) => (
                <label key={s.studentMembershipId} className="flex items-center justify-between gap-2 text-sm">
                  <span>{`${s.rollNumber ?? ""} ${s.name}`}</span>
                  <input className={fieldClass("w-20 text-right")} name={`mark:${s.studentMembershipId}`} inputMode="decimal" aria-label={s.name} />
                </label>
              ))}
            </div>
            <TextAreaField label={t("academics.fieldSheet")} name="sheet" rows={3} hint={t("academics.fieldSheetHint")} />
            <Button type="submit">{t("academics.saveMarks")}</Button>
          </ActionForm>
        ) : null}
        {sheet.canLock ? (
          <form action={lockAction}>
            <input type="hidden" name="offeringId" value={offeringId} />
            <Button type="submit" variant="secondary">
              <LockIcon className="size-4" aria-hidden />
              {t("academics.lockMarks")}
            </Button>
          </form>
        ) : null}
      </CardBody>
    </Card>
  );
}

async function AttendanceTab({ t, offeringId, ctx, locale, day }: { t: T; offeringId: string; ctx: Ctx; locale: string; day: string | null }) {
  const [report, single, hours, dayClasses, streams, school] = await Promise.all([attendanceReport(ctx, { offeringId }), singleClassesOf(ctx, offeringId), courseHours(ctx, { offeringId }), day ? classesOfDay(ctx, offeringId, day) : null, streamsOf(ctx.schoolId ?? ""), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId ?? "" }, select: { timezone: true } })]);
  const offThatDay = single.notHeld.filter((l) => l.dateKey === day).length;
  return (
    <>
    {hours.rows.length ? (
      <Card>
        <CardHeader icon={<HourglassMediumIcon weight="duotone" className="size-5" />} title={t("academics.hoursTitle")} description={t("academics.hoursBody")} />
        <CardBody>
          <CourseHoursTable t={t} rows={hours.rows} streams={streams} course={false} />
        </CardBody>
      </Card>
    ) : null}
      <Card>
        <CardHeader icon={<CalendarPlusIcon weight="duotone" className="size-5" />} title={t("academics.extraTitle")} description={single.law ? `${t("academics.extraBody")} ${t("academics.singleBody")}` : t("academics.extraBody")} />
        <CardBody className="space-y-4">
          {single.items.length === 0 ? <p className="text-sm text-fg-muted">{t("academics.singleNone")}</p> : null}
          <ul className="divide-y divide-border text-sm">
            {single.items.map((l) => (
              <li key={l.lectureId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium text-fg">{lectureKindLabel(exactKindOf(l), t, streams)}</span>{" "}
                  <span className="tabular-nums text-fg-muted">{[isoToDisplayDate(l.dateKey), clock(l.startMinute, l.endMinute), l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.roomName, l.marked ? t("academics.markedOf", { marked: l.marked, registered: l.registered }) : null].filter(Boolean).join(" · ")}</span>
                </span>
                {single.canAdd ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm" variant={l.marked ? "secondary" : "primary"}>
                      <Link href={`/faculty/lectures/${l.lectureId}`}>{t(l.marked ? "academics.reviewMarks" : "academics.openClass")}</Link>
                    </Button>
                    <form action={removeSingleClassAction}>
                      <input type="hidden" name="offeringId" value={offeringId} />
                      <input type="hidden" name="lectureId" value={l.lectureId} />
                      <Button type="submit" size="sm" variant="ghost">{t("academics.removeSingle")}</Button>
                    </form>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          {single.canAdd ? (
            <ActionForm action={addSingleClassAction} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="offeringId" value={offeringId} />
              <SelectField label={t("academics.singleKind")} name="classKind" defaultValue={single.law ? "MOOT_COURT" : "LECTURE"}>
                {[...(single.law ? SINGLE_CLASS_KINDS : []), ...EXTRA_CLASS_KINDS].map((k) => <option key={k} value={k}>{lectureKindLabel(k, t, streams)}</option>)}
              </SelectField>
              <DateField label={t("academics.fieldDate")} name="dateKey" required min={single.term.startsOn} max={single.term.endsOn} />
              <TextField label={t("academics.singleFrom")} name="from" type="time" required />
              <TextField label={t("academics.singleTo")} name="to" type="time" required />
              <SelectField label={t("academics.fieldRoom")} name="roomId" hint={t("academics.extraRoomHint")}>
                <option value="">{t("academics.offeringRoom")}</option>
                {single.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </SelectField>
              {single.batches.length ? (
                <SelectField label={t("streamRecords.fieldLabBatch")} name="labBatchId" hint={t("streamRecords.fieldLabBatchHint")}>
                  <option value="">{t("streamRecords.wholeDivision")}</option>
                  {single.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </SelectField>
              ) : null}
              <div className="self-end">
                <Button type="submit">{t("academics.addSingle")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<CalendarXIcon weight="duotone" className="size-5" />} title={t("academics.notHeldTitle")} description={t("academics.notHeldBody")} />
        <CardBody className="space-y-4">
          {single.notHeld.length === 0 ? <p className="text-sm text-fg-muted">{t("academics.notHeldNone")}</p> : null}
          <ul className="divide-y divide-border text-sm">
            {single.notHeld.map((l) => (
              <li key={l.lectureId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-fg-muted">{[isoToDisplayDate(l.dateKey), clock(l.startMinute, l.endMinute), lectureKindLabel(exactKindOf(l), t, streams), l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.cancelReason].filter(Boolean).join(" · ")}</span>
                {single.canAdd ? <Button asChild size="sm" variant="secondary"><Link href={`/faculty/lectures/${l.lectureId}`}>{t("academics.openClass")}</Link></Button> : null}
              </li>
            ))}
          </ul>
          {single.canAdd ? (
            <form action={`/faculty/offerings/${offeringId}`} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="attendance" />
              <DateField label={t("academics.dayOfClass")} name="day" required defaultValue={day ?? undefined} min={single.term.startsOn} max={single.term.endsOn} />
              <Button type="submit" variant="secondary">{t("academics.showDay")}</Button>
            </form>
          ) : null}
          {dayClasses ? (
            dayClasses.length === 0 ? <p className="text-sm text-fg-muted">{t(offThatDay === 0 ? "academics.noClassOnDay" : offThatDay === 1 ? "academics.dayNotHeldOne" : "academics.dayNotHeld")}</p> : (
              <ul className="divide-y divide-border text-sm">
                {dayClasses.map((l) => (
                  <li key={l.lectureId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-fg">{[isoToDisplayDate(l.dateKey), clock(l.startMinute, l.endMinute), lectureKindLabel(exactKindOf(l), t, streams), l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.roomName].filter(Boolean).join(" · ")}</span>
                    <Button asChild size="sm" variant="secondary"><Link href={`/faculty/lectures/${l.lectureId}`}>{t("academics.openClass")}</Link></Button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </CardBody>
      </Card>
    <Card>
      <CardBody className="space-y-3 pt-5">
        {single.canAdd ? <p className="flex flex-wrap gap-x-4 text-sm">
          <Link className={LINK} href={`/faculty/offerings/${offeringId}/print`}>{t("academics.printRegister")}</Link>
          <Link className={LINK} href={`/faculty/offerings/${offeringId}/print?sheet=shortage`}>{t("academics.printShortage")}</Link>
        </p> : null}
        <AttendanceReportTable t={t} rows={report.rows.filter((r) => r.offeringId === offeringId)} formatAt={(iso) => formatInZone(new Date(iso), school.timezone, { day: "numeric", month: "short" }, locale)} />
      </CardBody>
    </Card>
    </>
  );
}
