import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { FACULTY_APPOINTMENTS_EXACT, FACULTY_DESIGNATIONS, FACULTY_QUALIFICATIONS, SELECTION_MODES } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { facultyRecords } from "@/lib/iqac";
import { ROLE_META, type Role } from "@/lib/constants";
import { formatDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash, keyed, masterWords } from "@/components/iqac/parts";
import { saveFacultyRecordAction } from "../../iqac/actions";
import { ResearcherIdsForm } from "@/components/iqac/researcher-ids";
import { RecordsDiffer } from "@/components/iqac/records-differ";
import { ActionForm } from "@/components/ui/action-form";
import { TeacherHistoryPanel } from "@/components/iqac/teacher-history";
import { teacherHistories, TEACHERS_PAGE, waitingEntries } from "@/lib/teacher-history";
import { pagingOf, pageWith, rowsOf } from "@/lib/list-page";
import { addressOf, ListPager } from "@/components/list-pager";
import { designationText } from "@/lib/said";
import type { Translate } from "@/lib/i18n/dictionary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.facultyRecordsTitle"), robots: { index: false, follow: false } };
}

/**
 * Faculty records (module IQAC, 4 Oct 2026): what NAAC, NIRF and AICTE count
 * about each teacher, beside the school's staff record. The office writes;
 * the principal and the IQAC read. The PAN is typed once and sealed, shown by
 * its last four, and never logged.
 * Each card carries its own forms and the teacher's whole history: twenty-five to a page, `?teacher=` the page that holds
 * the card a link names.
 */
export default async function FacultyRecordsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; q?: string; show?: string; page?: string; teacher?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "IQAC");
  const t = await getT();
  const tt = keyed(t);
  const locale = await getLocale();
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const APPOINTED = { REGULAR: t("staff.apptRegular"), CONTRACT: t("staff.apptContract"), PART_TIME: t("staff.apptPartTime") } as Record<string, string>;
  const { ok, error, ...query } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.facultyRecordsTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const [r, waiting] = await Promise.all([facultyRecords(ctx), waitingEntries(ctx)]);
  const back = "/admin/faculty-records";
  const shows = { all: () => true, waiting: (p) => waiting.has(p.membershipId), incomplete: (p) => !p.complete } satisfies Record<string, (p: (typeof r.items)[number]) => boolean>;
  // A link to one teacher finds the card whatever the list is narrowed to.
  const named = typeof query.teacher === "string" && r.items.some((p) => p.membershipId === query.teacher) ? query.teacher : undefined;
  const q = named || typeof query.q !== "string" ? "" : query.q.trim().slice(0, 80);
  const show = !named && (query.show === "waiting" || query.show === "incomplete") ? query.show : "all";
  const found = r.items.filter((p) => shows[show](p) && p.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()));
  const paging = pagingOf(found.length, pageWith(found.map((p) => ({ id: p.membershipId })), named, TEACHERS_PAGE) ?? Number(query.page), TEACHERS_PAGE);
  const items = rowsOf(found, paging);
  const history = new Map((await teacherHistories(ctx, { ids: items.map((p) => p.membershipId) })).items.map((h) => [h.membershipId, h]));
  const many = { all: r.items.length, waiting: waiting.size, incomplete: r.items.filter(shows.incomplete).length };
  const offered = (["all", "waiting", "incomplete"] as const).filter((s) => s !== "waiting" || ctx.role !== "IQAC");
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.facultyRecordsTitle")} description={[t("iqac.facultyRecordsIntro"), " ", t("iqac.ratioLine", { students: r.ratio.students, fullTime: r.ratio.fullTime })].join("")} />
      <IqacFlash ok={ok} error={error} />
      {ctx.role === "IQAC" ? null : (
        <Link className="inline-flex min-h-11 items-center text-sm text-accent-strong underline" href="/admin/faculty-records/credentials">
          {t("teacherCredential.title")}
        </Link>
      )}
      <RecordsDiffer t={t} lines={r.recordsDiffer} />
      {r.items.length === 0 ? (
        <EmptyState title={t("iqac.noFaculty")} />
      ) : (
        <Form key={`${show} ${q}`} action={back} className="grid items-end gap-3 sm:grid-cols-3">
          <TextField label={t("iqac.facultyFind")} name="q" type="search" maxLength={80} defaultValue={q} />
          <SelectField label={t("iqac.facultyShow")} name="show" defaultValue={show}>
            {offered.map((s) => (
              <option key={s} value={s}>
                {t(`iqac.facultyShows.${s}`, { n: many[s] })}
              </option>
            ))}
          </SelectField>
          <div>
            <Button type="submit" variant="secondary">
              {t("academics.findButton")}
            </Button>
          </div>
        </Form>
      )}
      {r.items.length > 0 && found.length === 0 ? <EmptyState title={t("iqac.facultyNoneFound")} description={t("iqac.facultyNoneFoundBody")} /> : null}
      {items.map((p) => {
        const h = history.get(p.membershipId);
        const fixed = h?.record ?? {};
        return (
        <Card key={p.membershipId} id={`faculty-${p.membershipId}`} data-testid={`faculty-${p.membershipId}`}>
          <CardHeader
            title={p.name}
            description={[(p.designation ? tt("iqac.designation." + p.designation) : t(ROLE_META[p.role as Role].labelKey)), " · ", t("iqac.apiScore", { score: p.apiScore }), " · ", t("iqac.countsLine", { fdps: p.fdps, publications: p.publications }), (p.panLast4 ? ` · ${t("iqac.panOnFile", { last4: p.panLast4 })}` : ""), !r.canEdit && p.designation ? ` · ${masterWords(t, p.masterInEngineering)}` : "", p.loadRelief ? ` · ${t("iqac.otherDuties")}` : ""].join("")}
            action={p.complete ? undefined : <Badge tone="warn">{t("iqac.incomplete")}</Badge>}
          />
          {r.canEdit ? (
            <CardBody>
              {p.staffRecord && [p.staffRecord.designation, p.staffRecord.qualification, p.staffRecord.joinedOn, p.staffRecord.appointmentType].some(Boolean) ? (
                <p className="mb-3 text-xs leading-relaxed text-fg-muted">
                  {t("iqac.staffRecordSays", { what: [designationText(t, p.staffRecord.designation), p.staffRecord.qualification, p.staffRecord.joinedOn ? t("staff.joined", { date: day(p.staffRecord.joinedOn) }) : null, p.staffRecord.appointmentType ? APPOINTED[p.staffRecord.appointmentType] : null].filter(Boolean).join(" · ") })}
                  {p.joinedOn && p.staffRecord.joinedOn && p.joinedOn !== p.staffRecord.joinedOn ? <span className="mt-1 block font-medium text-warn">{t("staff.joiningDaysDiffer")}</span> : null}
                </p>
              ) : null}
              <ActionForm action={saveFacultyRecordAction} className="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="membershipId" value={p.membershipId} />
                {fixed.designation ? <Confirmed t={t} name="designation" label={t("iqac.designationField")} value={fixed.designation} shown={tt("iqac.designation." + fixed.designation)} /> : (
                  <SelectField name="designation" required label={t("iqac.designationField")} defaultValue={p.designation ?? ""}>
                    {p.designation ? null : <option value="">{t("collegeOffice.choose")}</option>}
                    {FACULTY_DESIGNATIONS.map((k) => (
                      <option key={k} value={k}>
                        {tt("iqac.designation." + k)}
                      </option>
                    ))}
                  </SelectField>
                )}
                <SelectField name="appointment" required label={t("iqac.appointmentField")} defaultValue={p.appointmentExact ?? ""}>
                  {p.appointmentExact ? null : <option value="">{t("collegeOffice.choose")}</option>}
                  {FACULTY_APPOINTMENTS_EXACT.map((k) => (
                    <option key={k} value={k}>
                      {tt("iqac.appointment." + k)}
                    </option>
                  ))}
                </SelectField>
                {fixed.highestQualification ? <Confirmed t={t} name="highestQualification" label={t("iqac.qualificationField")} value={fixed.highestQualification} shown={tt("iqac.qualification." + fixed.highestQualification)} /> : (
                  <SelectField name="highestQualification" required label={t("iqac.qualificationField")} defaultValue={p.highestQualification ?? ""}>
                    {p.highestQualification ? null : <option value="">{t("collegeOffice.choose")}</option>}
                    {FACULTY_QUALIFICATIONS.map((k) => (
                      <option key={k} value={k}>
                        {tt("iqac.qualification." + k)}
                      </option>
                    ))}
                  </SelectField>
                )}
                {fixed.degreeSubject ? <Confirmed t={t} name="degreeSubject" label={t("teacherList.degreeSubjectField")} value={fixed.degreeSubject} shown={fixed.degreeSubject} /> : <TextField name="degreeSubject" maxLength={120} label={t("teacherList.degreeSubjectField")} hint={t("teacherList.degreeSubjectHint")} defaultValue={p.degreeSubject ?? ""} />}
                <SelectField name="selectionMode" label={t("teacherList.selectionField")} hint={t("teacherList.selectionHint")} defaultValue={p.selectionMode ?? ""}>
                  <option value="">{t("iqac.masterNotSaid")}</option>
                  {SELECTION_MODES.map((k) => (
                    <option key={k} value={k}>
                      {t(`teacherList.selection.${k}`)}
                    </option>
                  ))}
                </SelectField>
                <SelectField name="masterInEngineering" label={t("iqac.masterField")} defaultValue={p.masterInEngineering == null ? "" : p.masterInEngineering ? "YES" : "NO"}>
                  <option value="">{t("iqac.masterNotSaid")}</option>
                  <option value="YES">{t("iqac.answerYes")}</option>
                  <option value="NO">{t("iqac.answerNo")}</option>
                </SelectField>
                <SelectField name="loadRelief" label={t("iqac.loadReliefField")} hint={t("iqac.loadReliefHint")} defaultValue={p.loadRelief ? "YES" : "NO"}>
                  <option value="NO">{t("iqac.answerNo")}</option>
                  <option value="YES">{t("iqac.answerYes")}</option>
                </SelectField>
                <CheckboxField name="netSetQualified" label={t("iqac.netSetField")} defaultChecked={p.netSetQualified} />
                {fixed.experienceBeforeYears !== undefined ? <Confirmed t={t} name="experienceBeforeYears" label={t("iqac.experienceBeforeField")} value={String(fixed.experienceBeforeYears)} shown={String(fixed.experienceBeforeYears)} /> : <TextField name="experienceBeforeYears" type="number" min={0} max={60} step="any" label={t("iqac.experienceBeforeField")} defaultValue={p.experienceBeforeYears} />}
                <DateField name="joinedOn" label={t("iqac.joinedOnField")} defaultValue={p.joinedOn ?? ""} />
                <TextField name="apaarFacultyId" maxLength={40} label={t("iqac.apaarField")} defaultValue={p.apaarFacultyId ?? ""} />
                <TextField name="pan" maxLength={10} autoComplete="off" label={t("iqac.panField")} hint={t("iqac.panHint")} />
                <TextField name="apiTeaching" type="number" min={0} max={1000} step="any" label={t("iqac.apiTeaching")} defaultValue={p.apiScoreInputs.teaching} />
                <TextField name="apiResearch" type="number" min={0} max={1000} step="any" label={t("iqac.apiResearch")} defaultValue={p.apiScoreInputs.research} />
                <TextField name="apiService" type="number" min={0} max={1000} step="any" label={t("iqac.apiService")} defaultValue={p.apiScoreInputs.service} />
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm">
                    {t("iqac.saveRecord")}
                  </Button>
                </div>
              </ActionForm>
              {p.designation ? <div className="mt-4"><ResearcherIdsForm t={t} back={back} ids={p.researcherIds} membershipId={p.membershipId} /></div> : null}
            </CardBody>
          ) : null}
          {h ? (
            <CardBody>
              <details open={h.mayWrite || h.waiting > 0}>
                <summary className="min-h-11 cursor-pointer text-sm font-semibold text-fg">{t("teacherHistory.title")}</summary>
                <TeacherHistoryPanel t={t} locale={locale} h={h} />
              </details>
            </CardBody>
          ) : null}
        </Card>
        );
      })}
      <ListPager t={t} paging={paging} href={(page) => addressOf(back, { q, show: show === "all" ? undefined : show, page })} />
    </div>
  );
}

/** A part of the record that the teacher's confirmed entries answer: shown, sent as it is, and changed by sending the entry back. */
function Confirmed({ t, name, label, value, shown }: { t: Translate; name: string; label: string; value: string; shown: string }) {
  return (
    <div className="space-y-1.5 text-sm">
      <input type="hidden" name={name} value={value} />
      <p className="font-medium text-fg">{label}</p>
      <p className="text-fg">{shown}</p>
      <p className="text-xs text-fg-muted">{t("teacherHistory.fromConfirmed")}</p>
    </div>
  );
}
