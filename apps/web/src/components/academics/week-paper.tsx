import type { StreamCode, TimetableCell } from "@edulink/contracts";
import { clock, lectureKindLabel } from "./parts";
import type { WeekBy, WeekPaper, WeekPapers } from "@/lib/academics-week";
import { weekdayName } from "@/lib/school-day";
import type { Translate } from "@/lib/i18n/dictionary";
import { TableScroll } from "@/components/ui/table-scroll";

export const paperName = (t: Translate, by: WeekBy, name: string | null): string => name ?? t(by === "teacher" ? "academics.weekNoTeacher" : by === "room" ? "academics.weekNoRoom" : "academics.sharedAcrossDivisions");

/** One division's, teacher's or room's week on paper, each on a page of its own: the hours down, the days across. `of` stands on every page, as the pages part on a wall: the college, the term and the day it was printed. Only the hours in which the paper has a class are drawn. */
export function WeekPaperTable({ t, locale, by, paper, of, weekdays, periods, streams }: { t: Translate; locale: string; by: WeekBy; paper: WeekPaper; of: readonly string[]; weekdays: WeekPapers["weekdays"]; periods: WeekPapers["periods"]; streams: readonly StreamCode[] }) {
  const lines = (c: TimetableCell) => [
    [c.kind === "LECTURE" ? null : lectureKindLabel(c.kind, t, streams), c.labBatchName ? t("streamRecords.batchN", { name: c.labBatchName }) : null].filter(Boolean).join(", "),
    [by === "division" ? null : c.divisionName, by === "teacher" ? null : c.facultyName, by === "room" ? null : c.roomName].filter(Boolean).join(" · "),
  ];
  return (
    <section className="mt-6 break-after-page last:break-after-auto">
      <h2 className="text-lg font-semibold text-fg print:text-black">{paperName(t, by, paper.name)}</h2>
      <p className="mt-0.5 text-sm text-fg-muted print:text-black/70">{of.join(" · ")}</p>
      <TableScroll>
        <table className="mt-2 w-full border-collapse text-xs print:table-fixed">
          <thead>
            <tr>
              <th scope="col" className="w-24 border border-border p-1.5 text-left font-semibold print:border-black/40">{t("academics.fieldPeriod")}</th>
              {weekdays.map((d) => <th key={d} scope="col" className="break-words border border-border p-1.5 text-left font-semibold print:border-black/40">{weekdayName(d, locale)}</th>)}
            </tr>
          </thead>
          <tbody>
            {periods.filter((p) => paper.cells.some((c) => c.periodId === p.id)).map((p) => (
              <tr key={p.id} className="break-inside-avoid">
                <th scope="row" className="border border-border p-1.5 text-left align-top font-normal print:border-black/40">
                  <span className="block break-words font-semibold">{p.name}</span>
                  <span className="whitespace-nowrap tabular-nums">{clock(p.startMinute, p.endMinute)}</span>
                </th>
                {weekdays.map((d) => (
                  <td key={d} className="break-words border border-border p-1.5 align-top text-fg print:border-black/40 print:text-black">
                    {paper.cells.filter((c) => c.weekday === d && c.periodId === p.id).map((c) => (
                      <div key={c.slotId} className="mb-1 last:mb-0">
                        <span className="block font-semibold">{c.courseCode}</span>
                        {lines(c).filter(Boolean).map((l) => <span key={l} className="block text-fg-muted print:text-black/70">{l}</span>)}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <p className="mt-2 text-xs text-fg-muted print:text-black/70">{paper.courses.map((c) => `${c.code}: ${c.name}`).join(" · ")}</p>
    </section>
  );
}
