"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";
import type { OpenTeaching } from "@/lib/open-teaching";

const LINK = "font-medium text-accent-strong hover:underline";

/** The classes still in the name of a teacher who has left or is about to, and where another one is named for each. */
export function TeachingLine({ teaching }: { teaching: OpenTeaching }) {
  const t = useT();
  return (
    <p className="mt-1 text-xs leading-relaxed text-warn" data-testid="teaching">
      {t("people.teachingLine", { courses: teaching.courses, batches: teaching.batches, hours: teaching.hours })} {t("people.teachingNext")}
      {teaching.coursesTermId ? (
        <>
          {" "}
          <Link href={`/admin/academics/offerings?termId=${teaching.coursesTermId}`} className={LINK}>
            {t("people.teachingCourses")}
          </Link>
        </>
      ) : null}
      {teaching.hoursTermId ? (
        <>
          {" "}
          <Link href={`/admin/academics/timetable?termId=${teaching.hoursTermId}`} className={LINK}>
            {t("people.teachingHours")}
          </Link>
        </>
      ) : null}
    </p>
  );
}
