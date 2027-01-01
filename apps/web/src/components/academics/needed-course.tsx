import type { AcademicsStructure } from "@edulink/contracts";
import { SelectField } from "@/components/ui/field";
import type { Translate } from "@/lib/i18n/dictionary";

type Course = AcademicsStructure["courses"][number];
/** The course to be passed before a student may choose this one (ACAD-08). With `schemes`, where the course's own scheme is chosen on the same form, each course says its scheme. */
export function NeededCourseField({ t, courses, schemes, chosen }: { t: Translate; courses: readonly Course[]; schemes?: AcademicsStructure["schemes"]; chosen?: Course }) {
  const offered = chosen && !courses.some((k) => k.id === chosen.id) ? [chosen, ...courses] : courses;
  const schemeOf = (k: Course) => schemes?.find((sc) => sc.id === k.schemeId)?.name;
  return (
    <SelectField className="sm:col-span-2" label={t("academics.fieldNeeded")} name="neededCourseId" defaultValue={chosen?.id ?? ""} hint={t("academics.fieldNeededHint")}>
      <option value="">{t("academics.none")}</option>
      {offered.map((k) => <option key={k.id} value={k.id}>{[`${k.code} ${k.name}`, t("academics.semesterShort", { semester: k.semester }), schemeOf(k)].filter(Boolean).join(" · ")}</option>)}
    </SelectField>
  );
}
