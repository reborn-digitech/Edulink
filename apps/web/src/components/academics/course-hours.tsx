import Link from "next/link";
import { HourglassMediumIcon } from "@phosphor-icons/react/ssr";
import type { CourseHours, CourseHoursRow, PrescribedHours, StreamCode } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { shortCourses } from "@/lib/academics-hours";
import type { Translate } from "@/lib/i18n/dictionary";
import { lectureKindLabel } from "./parts";

/** Hours held against hours prescribed, a line for each kind of class. */
export function CourseHoursTable({ t, rows, streams, course = true }: { t: Translate; rows: CourseHoursRow[]; streams: readonly StreamCode[]; course?: boolean }) {
  return (
    <TableScroll>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            {course ? <th scope="col" className={TH}>{t("academics.colCourse")}</th> : null}
            <th scope="col" className={TH}>{t("academics.colHoursKind")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("academics.colHoursPrescribed")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("academics.colHoursHeld")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("academics.colHoursToCome")}</th>
            <th scope="col" className={TH}>{t("academics.colHoursShort")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.flatMap((r) =>
            r.parts.map((p) => (
              <tr key={`${r.offeringId}|${p.kind}`}>
                {course ? (
                  <td className={TD}>
                    <span className="font-medium text-fg">{r.courseCode}</span> <span className="text-fg-muted">{[r.courseName, r.divisionName, r.facultyName].filter(Boolean).join(" · ")}</span>
                  </td>
                ) : null}
                <td className={TD}>
                  {lectureKindLabel(p.kind, t, streams)}
                  {p.batchName ? <span className="block text-fg-muted">{t("streamRecords.batchN", { name: p.batchName })}</span> : null}
                </td>
                <td className={NUM}>{p.prescribed}</td>
                <td className={NUM}>{p.held}</td>
                <td className={NUM}>{p.toCome}</td>
                <td className={TD}>{p.short > 0 ? <Badge tone="danger">{hoursText(t, p.short)}</Badge> : <Badge tone="ok">{t("academics.hoursEnough")}</Badge>}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </TableScroll>
  );
}

const hoursText = (t: Translate, n: number) => t(n === 1 ? "academics.hoursNOne" : "academics.hoursN", { n });

/** The hours prescribed for the whole course, by kind of class; a box left empty prescribes none. */
export function PrescribedHoursFields({ t, hours, streams }: { t: Translate; hours?: PrescribedHours | null; streams: readonly StreamCode[] }) {
  return (
    <>
      {(["LECTURE", "TUTORIAL", "LAB"] as const).map((kind) => (
        <TextField key={kind} label={t("academics.fieldHoursOf", { kind: lectureKindLabel(kind, t, streams) })} name={`hours${kind}`} type="number" min={1} max={3000} defaultValue={hours?.[kind] ?? ""} />
      ))}
      <p className="text-sm text-fg-muted sm:col-span-full">{t("academics.fieldHoursHint")}</p>
    </>
  );
}

/** The term's courses that will fall short of their prescribed hours, or all that have any; `other` is the page showing the other of the two. */
export function CourseHoursCard({ t, hours, streams, all, other, office }: { t: Translate; hours: CourseHours; streams: readonly StreamCode[]; all: boolean; other: string; office?: "write" | "read" }) {
  const rows = all ? hours.rows : shortCourses(hours.rows);
  return (
    <Card id="hours" className="scroll-mt-24">
      <CardHeader icon={<HourglassMediumIcon weight="duotone" className="size-5" />} title={t(all ? "academics.hoursTitle" : "academics.hoursShortTitle")} description={t("academics.hoursBody")} />
      <CardBody className="space-y-3">
        {hours.rows.length ? (
          <p className="text-sm">
            <Link className={LINK} href={other}>{t(all ? "academics.hoursShowShort" : "academics.hoursShowAll")}</Link>
          </p>
        ) : null}
        {!hours.rows.length ? (
          <EmptyState
            className="border-0 bg-transparent py-4"
            title={t("academics.hoursNone")}
            description={t("academics.hoursNoneBody")}
            action={office === "write" ? <Link className={LINK} href="/admin/academics/programmes">{t("academics.tabProgrammes")}</Link> : undefined}
          />
        ) : rows.length ? (
          <CourseHoursTable t={t} rows={rows} streams={streams} />
        ) : (
          <p className="text-sm text-fg-muted">{t("academics.hoursNoneShort")}</p>
        )}
        {hours.rows.length && hours.notPrescribed ? <p className="text-sm text-fg-muted">{t(hours.notPrescribed === 1 ? "academics.hoursNotPrescribedOne" : "academics.hoursNotPrescribed", { n: hours.notPrescribed })}</p> : null}
      </CardBody>
    </Card>
  );
}
