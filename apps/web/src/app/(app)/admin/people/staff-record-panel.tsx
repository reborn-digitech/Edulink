"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { setStaffRecordAction } from "./actions";
import { actionError } from "@/lib/action-error";
import { useT } from "@/lib/i18n";
import { STAFF_GROUPS } from "@edulink/contracts";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { formatDateKey } from "@/lib/dates";
import { clockToMinute, minuteToClock } from "@/lib/staff-attendance-labels";

export type StaffRecordInitial = {
  staffNumber: string;
  designation: string;
  /** The designation as it is stored, where `designation` is the name of a stored rank's code: kept as it is while the box is not changed, so no reader's language is written over it. */
  designationStored?: string;
  qualification: string;
  joinedOnKey: string;
  birthdateKey: string;
  serviceJoinedOnKey: string;
  leaveDaysPerYear: string;
  /** The UDISE+ teacher profile's coded answers; "" for not said. */
  gender: string;
  socialCategory: string;
  academicQualification: string;
  professionalQualification: string;
  appointmentType: string;
  appointedSubject: string;
  /** At a college alone: the person's own starting time, and what the returns read of them. */
  /** `staffGroup`: the national survey's group, for somebody who does not teach; left out for a teacher. */
  college?: { checkInMinute: number | null; staffGroup?: string | null; facultyRecord: { designation: string; joinedOn: string | null } | null };
};
type StaffRecordText = Exclude<keyof StaffRecordInitial, "college" | "designationStored">;

/**
 * The UDISE+ teacher profile's codes (DCF 2024-25 §3.2), each with the key
 * that says it in the reader's language. The lists src/lib/staff-records.ts
 * accepts are the same codes; that file is server-only, so the picker names
 * them here.
 */
const GENDERS: { code: string; key: TranslationKey }[] = [{ code: "M", key: "pupilRecord.genderM" }, { code: "F", key: "pupilRecord.genderF" }, { code: "T", key: "pupilRecord.genderT" }];
const SOCIAL_CATEGORIES: { code: string; key: TranslationKey }[] = [{ code: "GENERAL", key: "filings.catGeneral" }, { code: "SC", key: "filings.catSC" }, { code: "ST", key: "filings.catST" }, { code: "OBC", key: "filings.catOBC" }, { code: "VJ", key: "pupilRecord.catVJ" }, { code: "NT", key: "pupilRecord.catNT" }, { code: "SBC", key: "pupilRecord.catSBC" }];
const ACADEMIC: { code: string; key: TranslationKey }[] = ["1", "2", "3", "4", "5", "6", "7", "8"].map((code) => ({ code, key: `staff.aq${code}` as TranslationKey }));
const PROFESSIONAL: { code: string; key: TranslationKey }[] = ["1", "2", "3", "4", "5", "6", "7", "8", "10", "11", "12"].map((code) => ({ code, key: `staff.pq${code}` as TranslationKey }));
/** Diplomas and certificates for teaching small children: a college is not offered them, but one already recorded stays in its list. */
const EARLY_YEARS = ["1", "10", "11", "12"];
const APPOINTED_SUBJECTS: { code: string; key: TranslationKey }[] = [{ code: "MATHEMATICS", key: "staff.subjectMathematics" }, { code: "EVS", key: "staff.subjectEvs" }, { code: "MUSIC", key: "staff.subjectMusic" }, { code: "SCIENCE", key: "staff.subjectScience" }, { code: "SOCIAL_SCIENCE", key: "staff.subjectSocialScience" }, { code: "ACCOUNTANCY", key: "staff.subjectAccountancy" }, { code: "BIOLOGY", key: "staff.subjectBiology" }, { code: "BUSINESS_STUDIES", key: "staff.subjectBusinessStudies" }, { code: "CHEMISTRY", key: "staff.subjectChemistry" }, { code: "COMPUTER_SCIENCE", key: "staff.subjectComputerScience" }, { code: "ECONOMICS", key: "staff.subjectEconomics" }, { code: "GEOGRAPHY", key: "staff.subjectGeography" }, { code: "HISTORY", key: "staff.subjectHistory" }, { code: "PHYSICS", key: "staff.subjectPhysics" }, { code: "POLITICAL_SCIENCE", key: "staff.subjectPoliticalScience" }, { code: "PSYCHOLOGY", key: "staff.subjectPsychology" }, { code: "HINDI", key: "staff.subjectHindi" }, { code: "SANSKRIT", key: "staff.subjectSanskrit" }, { code: "URDU", key: "staff.subjectUrdu" }, { code: "ENGLISH", key: "staff.subjectEnglish" }, { code: "REGIONAL_LANGUAGE", key: "staff.subjectRegionalLanguage" }, { code: "SOCIOLOGY", key: "staff.subjectSociology" }, { code: "STATISTICS", key: "staff.subjectStatistics" }, { code: "ART", key: "staff.subjectArt" }, { code: "PHYSICAL_EDUCATION", key: "staff.subjectPhysicalEducation" }, { code: "WORK_EDUCATION", key: "staff.subjectWorkEducation" }];
/** What a college also appoints a teacher for (COLLEGE_APPOINTED_SUBJECTS); a school's list is the government's alone. */
const COLLEGE_SUBJECTS: { code: string; key: TranslationKey }[] = [{ code: "FOUNDATIONS_OF_EDUCATION", key: "staff.subjectFoundations" }, { code: "HEALTH_PHYSICAL_EDUCATION", key: "staff.subjectHealthPhysical" }, { code: "PERFORMING_FINE_ARTS", key: "staff.subjectPerformingFine" }];
const APPOINTMENTS: { code: string; key: TranslationKey }[] = [{ code: "REGULAR", key: "staff.apptRegular" }, { code: "CONTRACT", key: "staff.apptContract" }, { code: "PART_TIME", key: "staff.apptPartTime" }];

/** The office's editor for a member of staff's record — the desk's five fields and the filing's five, one save. The UDISE+ profile and the DCF it speaks of are a school's, so a college reads words of its own. */
export function StaffRecordPanel({
  membershipId,
  name,
  initial,
  onClose,
}: {
  membershipId: string;
  name: string;
  initial: StaffRecordInitial;
  onClose: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState(initial);
  /** The designation as the form opened with it: its words and what is stored. */
  const [opened] = useState({ said: initial.designation, stored: initial.designationStored ?? initial.designation });
  const { college } = initial;
  const [start, setStart] = useState(college?.checkInMinute == null ? "" : minuteToClock(college.checkInMinute));
  const [group, setGroup] = useState(college?.staffGroup ?? "");
  const [refused, setRefused] = useState<{ message: string; field?: string } | null>(null);
  /** The refusal at the field it names; one that names none stands at the top of the form. */
  const at = (field: StaffRecordText) => (refused?.field === field ? refused.message : undefined);
  const set = (k: StaffRecordText) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function save() {
    setRefused(null);
    startTransition(async () => {
      const result = await setStaffRecordAction(membershipId, {
        staffNumber: form.staffNumber,
        designation: form.designation === opened.said ? opened.stored : form.designation,
        qualification: form.qualification,
        joinedOnKey: form.joinedOnKey || null,
        birthdateKey: form.birthdateKey || null,
        serviceJoinedOnKey: form.serviceJoinedOnKey || null,
        leaveDaysPerYear: form.leaveDaysPerYear.trim() === "" ? null : Number(form.leaveDaysPerYear),
        gender: form.gender || null,
        socialCategory: form.socialCategory || null,
        academicQualification: form.academicQualification || null,
        professionalQualification: form.professionalQualification || null,
        appointmentType: form.appointmentType || null,
        appointedSubject: form.appointedSubject || null,
        ...(college ? { checkInMinute: clockToMinute(start) } : {}),
        ...(college?.staffGroup === undefined ? {} : { staffGroup: group || null }),
      });
      if (!result.ok) {
        setRefused({ message: actionError(t, result, "staff.notSaved"), field: result.field });
        return;
      }
      toast({ tone: "ok", title: t("staff.saved") });
      onClose();
      router.refresh();
    });
  }

  const coded = (k: StaffRecordText, label: string, options: { code: string; key: TranslationKey }[], testId: string) => (
    <SelectField label={label} value={form[k]} onChange={set(k)} data-testid={testId}>
      <option value="">{t("pupilRecord.notSaid")}</option>
      {options.map((o) => (
        <option key={o.code} value={o.code}>
          {t(o.key)}
        </option>
      ))}
    </SelectField>
  );

  return (
    <div className="w-full rounded-[var(--radius-md)] border border-border bg-surface-muted p-3" data-testid="staff-record-panel">
      <p className="text-sm font-semibold text-fg">{t("staff.title", { name })}</p>
      <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t("staff.body", { name })}</p>
      {refused && !refused.field && <p role="alert" className="mt-2 text-sm font-medium text-danger">{refused.message}</p>}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField label={t("staff.staffNumber")} value={form.staffNumber} onChange={set("staffNumber")} data-testid="staff-number" />
        <TextField label={t("staff.designation")} value={form.designation} placeholder={t(college ? "staff.collegeDesignationPlaceholder" : "staff.designationPlaceholder")} onChange={set("designation")} data-testid="staff-designation" />
        <TextField label={t("staff.qualification")} value={form.qualification} placeholder={t(college ? "staff.collegeQualificationPlaceholder" : "staff.qualificationPlaceholder")} onChange={set("qualification")} className="sm:col-span-2" data-testid="staff-qualification" />
        <DateField label={t(college ? "staff.collegeJoinedOn" : "staff.joinedOn")} value={form.joinedOnKey} onChange={set("joinedOnKey")} error={at("joinedOnKey")} />
        <DateField label={t("staff.serviceJoinedOn")} hint={t(college ? "staff.collegeServiceJoinedOnHint" : "staff.serviceJoinedOnHint")} value={form.serviceJoinedOnKey} onChange={set("serviceJoinedOnKey")} error={at("serviceJoinedOnKey")} data-testid="staff-service-joined" />
        <DateField label={t("staff.birthdate")} value={form.birthdateKey} onChange={set("birthdateKey")} error={at("birthdateKey")} data-testid="staff-birthdate" />
        <TextField label={t("staff.leaveDays")} hint={t(college ? "staff.collegeLeaveDaysHint" : "staff.leaveDaysHint")} inputMode="numeric" value={form.leaveDaysPerYear} onChange={set("leaveDaysPerYear")} error={at("leaveDaysPerYear")} data-testid="staff-leave-days" />
        {college && <TextField label={t("staff.ownStart")} hint={t("staff.ownStartHint")} type="time" value={start} onChange={(e) => setStart(e.target.value)} data-testid="staff-own-start" />}
      </div>
      {college?.facultyRecord && (
        <p className="mt-3 text-xs leading-relaxed text-fg-muted">
          {t("staff.facultyRecordSays", { what: [t(`iqac.designation.${college.facultyRecord.designation}` as TranslationKey), college.facultyRecord.joinedOn ? t("staff.joined", { date: formatDateKey(college.facultyRecord.joinedOn, { dateStyle: "medium" }) }) : null].filter(Boolean).join(" · ") })}
        </p>
      )}
      {college?.facultyRecord?.joinedOn && initial.joinedOnKey && college.facultyRecord.joinedOn !== initial.joinedOnKey && <p className="mt-1 text-xs font-medium leading-relaxed text-warn">{t("staff.joiningDaysDiffer")}</p>}

      <p className="mt-4 text-xs leading-relaxed text-fg-muted">{t(college ? "staff.collegeFilingHint" : "staff.filingHint")}</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2" data-testid="staff-filing-fields">
        {coded("gender", t("staff.filingGender"), GENDERS, "staff-gender")}
        {coded("socialCategory", t("staff.filingSocialCategory"), SOCIAL_CATEGORIES, "staff-social-category")}
        {coded("academicQualification", t("staff.filingAcademic"), ACADEMIC, "staff-academic")}
        {coded("professionalQualification", t("staff.filingProfessional"), college ? PROFESSIONAL.filter((o) => !EARLY_YEARS.includes(o.code) || o.code === initial.professionalQualification) : PROFESSIONAL, "staff-professional")}
        {coded("appointmentType", t("staff.filingAppointment"), APPOINTMENTS, "staff-appointment")}
        {college?.staffGroup === undefined ? null : (
          <SelectField label={t("teacherList.groupField")} hint={t("teacherList.groupHint")} value={group} onChange={(e) => setGroup(e.target.value)} data-testid="staff-group">
            <option value="">{t("pupilRecord.notSaid")}</option>
            {STAFF_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(`teacherList.group.${g}`)}
              </option>
            ))}
          </SelectField>
        )}
        {coded("appointedSubject", t("staff.filingAppointedSubject"), college ? [...APPOINTED_SUBJECTS, ...COLLEGE_SUBJECTS] : APPOINTED_SUBJECTS, "staff-appointed-subject")}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={save} loading={pending}>{t("common.save")}</Button>
        <Button size="sm" variant="ghost" onClick={onClose} disabled={pending}>{t("common.cancel")}</Button>
      </div>
    </div>
  );
}
