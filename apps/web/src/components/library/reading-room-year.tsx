import { CalendarIcon } from "@phosphor-icons/react/ssr";
import type { ReadingRoomYear } from "@edulink/contracts";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { YearChips } from "@/components/college-office/year-tables";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { formatMonthKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { day } from "./parts";

/** A college's year in the reading room (29 Dec 2026; CAMPUS-15): counts by month, no names. */
export function ReadingRoomYearCard({ year: y, years, t, locale }: { year: ReadingRoomYear; years: string[]; t: Translate; locale: string }) {
  const file = (format: string) => `/api/v1/library/reading-room/year/export?year=${y.academicYear}&format=${format}`;
  const number = (n: number | null) => n ?? "—";
  return (
    <Card id="year" className="scroll-mt-20">
      <CardHeader
        icon={<CalendarIcon weight="duotone" className="size-5" />}
        title={t("readingRoom.yearTitle", { year: y.academicYear })}
        description={y.recordedFrom ? t("readingRoom.yearSince", { date: day(y.recordedFrom, locale) }) : undefined}
        action={y.visits ? <span className="flex gap-3 text-sm"><a className={LINK} href={file("xlsx")}>{t("library.asSheet")}</a><a className={LINK} href={file("csv")}>{t("library.asCsv")}</a></span> : undefined}
      />
      <CardBody className="space-y-4">
        <YearChips years={years} current={y.academicYear} base="/library/reading-room" t={t} />
        {y.visits === 0 ? (
          <EmptyState className="border-0 bg-transparent py-4" title={t("readingRoom.yearNone")} description={t("readingRoom.yearNoneBody")} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label={t("readingRoom.colVisits")} value={y.visits} />
              <StatTile label={t("readingRoom.colDays")} value={y.days} />
              <StatTile label={t("readingRoom.colReadersADay")} value={number(y.readersADay)} />
              <StatTile
                label={t("readingRoom.statShare")}
                value={y.percentADay === null ? "—" : `${y.percentADay} %`}
                hint={y.percentADay === null ? t("readingRoom.shareNotKnown") : t("readingRoom.shareHint", { students: y.students ?? 0, teachers: y.teachers ?? 0 })}
              />
            </div>
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("readingRoom.colMonth")}</th>
                    {(["colVisits", "colDays", "colReadersADay", "colStudentVisits", "colStaffVisits"] as const).map((k) => <th key={k} scope="col" className={`${TH} text-right`}>{t(`readingRoom.${k}`)}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {y.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row" className={`${TD} text-left font-medium text-fg`}>{formatMonthKey(m.month, locale)}</th>
                      <td className={NUM}>{m.visits}</td>
                      <td className={NUM}>{m.days}</td>
                      <td className={NUM}>{number(m.readersADay)}</td>
                      <td className={NUM}>{m.studentVisits}</td>
                      <td className={NUM}>{m.staffVisits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </>
        )}
      </CardBody>
    </Card>
  );
}
