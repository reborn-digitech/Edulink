import type { Metadata } from "next";
import { FACULTY_APPOINTMENTS_EXACT, FACULTY_DESIGNATIONS, FACULTY_QUALIFICATIONS } from "@edulink/contracts";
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
import { designationText } from "@/lib/said";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.facultyRecordsTitle"), robots: { index: false, follow: false } };
}

/**
 * Faculty records (module IQAC, 4 Oct 2026): what NAAC, NIRF and AICTE count
 * about each teacher, beside the school's staff record. The office writes;
 * the principal and the IQAC read. The PAN is typed once and sealed, shown by
 * its last four, and never logged.
 */
export default async function FacultyRecordsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "IQAC");
  const t = await getT();
  const tt = keyed(t);
  const locale = await getLocale();
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const APPOINTED = { REGULAR: t("staff.apptRegular"), CONTRACT: t("staff.apptContract"), PART_TIME: t("staff.apptPartTime") } as Record<string, string>;
  const { ok, error } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.facultyRecordsTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const r = await facultyRecords(ctx);
  const back = "/admin/faculty-records";
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.facultyRecordsTitle")} description={[t("iqac.facultyRecordsIntro"), " ", t("iqac.ratioLine", { students: r.ratio.students, fullTime: r.ratio.fullTime })].join("")} />
      <IqacFlash ok={ok} error={error} />
      <RecordsDiffer t={t} lines={r.recordsDiffer} />
      {r.items.length === 0 ? <EmptyState title={t("iqac.noFaculty")} /> : null}
      {r.items.map((p) => (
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
                <SelectField name="designation" required label={t("iqac.designationField")} defaultValue={p.designation ?? ""}>
                  {p.designation ? null : <option value="">{t("collegeOffice.choose")}</option>}
                  {FACULTY_DESIGNATIONS.map((k) => (
                    <option key={k} value={k}>
                      {tt("iqac.designation." + k)}
                    </option>
                  ))}
                </SelectField>
                <SelectField name="appointment" required label={t("iqac.appointmentField")} defaultValue={p.appointmentExact ?? ""}>
                  {p.appointmentExact ? null : <option value="">{t("collegeOffice.choose")}</option>}
                  {FACULTY_APPOINTMENTS_EXACT.map((k) => (
                    <option key={k} value={k}>
                      {tt("iqac.appointment." + k)}
                    </option>
                  ))}
                </SelectField>
                <SelectField name="highestQualification" required label={t("iqac.qualificationField")} defaultValue={p.highestQualification ?? ""}>
                  {p.highestQualification ? null : <option value="">{t("collegeOffice.choose")}</option>}
                  {FACULTY_QUALIFICATIONS.map((k) => (
                    <option key={k} value={k}>
                      {tt("iqac.qualification." + k)}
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
                <TextField name="experienceBeforeYears" type="number" min={0} max={60} step="any" label={t("iqac.experienceBeforeField")} defaultValue={p.experienceBeforeYears} />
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
        </Card>
      ))}
    </div>
  );
}
