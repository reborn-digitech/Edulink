import { NO_CLASS_ROOM_KINDS, type AcademicsStructure, type Offering } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { saveOfferingAction } from "@/app/(app)/admin/academics/actions";
import { OfferingOpenFields } from "@/components/academics/offering-open";
import { EditBox, RemoveEntry } from "@/components/academics/entry-edit";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * An offering new, or with `offering` the one there is: the office's for any course, an HOD's for their departments' (the
 * courses passed in). A refusal keeps every box. The course and the term of one that exists are not asked again.
 */
export function OfferingForm({ t, s, termId, departmentIds, offering, today }: { t: Translate; s: AcademicsStructure; termId: string; departmentIds?: string[]; offering?: Offering; today?: string }) {
  const programmes = new Set(s.programmes.filter((p) => !departmentIds || departmentIds.includes(p.departmentId)).map((p) => p.id));
  const schemes = new Set(s.schemes.filter((sc) => programmes.has(sc.programmeId)).map((sc) => sc.id));
  const courses = s.courses.filter((k) => schemes.has(k.schemeId));
  const faculty = s.faculty.filter((f) => !departmentIds || (f.departmentId !== null && departmentIds.includes(f.departmentId)));
  // Whoever teaches it now is in the choice, though of another department or gone, so that a save of the hours leaves them.
  const teacher = offering?.facultyMembershipId && !faculty.some((f) => f.membershipId === offering.facultyMembershipId) ? { id: offering.facultyMembershipId, name: offering.facultyName ?? "" } : null;
  const programmeId = offering ? s.schemes.find((sc) => sc.id === s.courses.find((k) => k.id === offering.courseId)?.schemeId)?.programmeId : undefined;
  if (!offering && !courses.length) return null;
  return (
    <ActionForm action={saveOfferingAction} className="grid gap-3 sm:grid-cols-4">
      <input type="hidden" name="termId" value={termId} />
      {offering ? (
        <>
          <input type="hidden" name="id" value={offering.id} />
          <input type="hidden" name="courseId" value={offering.courseId} />
        </>
      ) : (
        <SelectField label={t("academics.fieldCourse")} name="courseId" required>
          {courses.map((k) => <option key={k.id} value={k.id}>{`${k.code} ${k.name} · ${t("academics.semesterShort", { semester: k.semester })}`}</option>)}
        </SelectField>
      )}
      <SelectField label={t("academics.fieldDivision")} name="divisionId" defaultValue={offering?.divisionId ?? ""}>
        <option value="">{t("academics.sharedAcrossDivisions")}</option>
        {s.divisions.filter((d) => (programmeId ? d.programmeId === programmeId : programmes.has(d.programmeId))).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </SelectField>
      <SelectField label={t("academics.fieldFaculty")} name="facultyMembershipId" defaultValue={offering?.facultyMembershipId ?? ""}>
        <option value="">{t("academics.none")}</option>
        {teacher ? <option value={teacher.id}>{teacher.name}</option> : null}
        {faculty.map((f) => <option key={f.membershipId} value={f.membershipId}>{f.name}</option>)}
      </SelectField>
      {offering ? <DateField label={t("academics.fieldTeacherFrom")} name="teacherFrom" defaultValue={today} max={today} hint={t("academics.fieldTeacherFromHint")} /> : null}
      <SelectField label={t("academics.fieldRoom")} name="roomId" defaultValue={offering?.roomId ?? ""}>
        <option value="">{t("academics.none")}</option>
        {s.rooms.filter((r) => !NO_CLASS_ROOM_KINDS.includes(r.kind) || r.id === offering?.roomId).map((r) => <option key={r.id} value={r.id}>{`${r.name} (${r.capacity})`}</option>)}
      </SelectField>
      <TextField label={t("academics.fieldLectureHours")} name="lectureHours" type="number" min={0} max={20} defaultValue={offering?.lectureHours ?? 3} />
      <TextField label={t("academics.fieldTutorialHours")} name="tutorialHours" type="number" min={0} max={20} defaultValue={offering?.tutorialHours ?? 0} />
      <TextField label={t("academics.fieldPracticalHours")} name="practicalHours" type="number" min={0} max={20} defaultValue={offering?.practicalHours ?? 2} />
      <TextField label={t("academics.fieldCapacity")} name="capacity" type="number" min={1} max={2000} defaultValue={offering?.capacity ?? undefined} hint={t("academics.fieldCapacityHint")} />
      <OfferingOpenFields t={t} s={s} offering={offering} />
      <div className="self-end">
        <Button type="submit">{offering ? t("common.save") : t("academics.addOffering")}</Button>
      </div>
    </ActionForm>
  );
}

/** The offering chosen on a list, to be changed or taken off. */
export function OfferingEdit({ back, ...props }: { t: Translate; s: AcademicsStructure; termId: string; departmentIds?: string[]; offering: Offering; today: string; back: string }) {
  const { t, offering } = props;
  const name = [offering.courseCode, offering.divisionName].filter(Boolean).join(" · ");
  return (
    <EditBox t={t} name={name} back={back}>
      <OfferingForm {...props} />
      <RemoveEntry t={t} kind="OFFERING" id={offering.id} name={name} back={back} />
    </EditBox>
  );
}
