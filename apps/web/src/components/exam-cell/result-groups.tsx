import Link from "next/link";
import type { ExamDifferences, ResultGroupRow, ResultRankList } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TableScroll } from "@/components/ui/table-scroll";
import type { Translate } from "@/lib/i18n/dictionary";
import { marks } from "./parts";

/** The analysis page's tables of students, a programme's rank list, and the results page's list of where the university's file differs. */

const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-2";

/** `whole`: the line of all of them, at the foot. A figure left out is said to be, never a nought. */
export function GroupTable({ t, title, hint, rows, whole }: { t: Translate; title: string; hint?: string; rows: readonly ResultGroupRow[]; whole?: ResultGroupRow }) {
  const all = whole && whole.appeared > 0 ? [...rows, whole] : rows;
  return (
    <Card>
      <CardHeader title={title} description={hint} />
      {rows.length === 0 ? (
        <CardBody>
          <p className="text-sm text-fg-muted">{t("examCell.noPublished")}</p>
        </CardBody>
      ) : (
        <TableScroll label={title}>
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-left text-xs text-fg-muted">
              <tr>
                <th className={TH}>{t("examCell.colGroup")}</th>
                <th className={`${TH} text-right`}>{t("examCell.colAppeared")}</th>
                <th className={`${TH} text-right`}>{t("examCell.colPassed")}</th>
                <th className={`${TH} text-right`}>{t("examCell.colPassRate")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {all.map((r) => (
                <tr key={r.key} className={r === whole ? "font-semibold" : undefined}>
                  <td className={TD}>{r.label}</td>
                  <td className={`${TD} text-right tabular-nums`}>{r.appeared}</td>
                  {r.passed === null || r.passRatePercent === null ? (
                    <td colSpan={2} className={`${TD} text-right font-normal text-fg-muted`}>
                      {t("examCell.groupHidden")}
                    </td>
                  ) : (
                    <>
                      <td className={`${TD} text-right tabular-nums`}>{r.passed}</td>
                      <td className={`${TD} text-right tabular-nums`}>{r.passRatePercent}%</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}

/** Pages of a list, as links. */
function Pages({ label, page, pages, href }: { label: string; page: number; pages: number; href: (n: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="flex flex-wrap gap-3 px-5 py-3 text-sm" aria-label={label}>
      {Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
        n === page ? (
          <span key={n} aria-current="page" className="font-semibold">
            {n}
          </span>
        ) : (
          <Link key={n} href={href(n)} className="text-accent-strong hover:underline">
            {n}
          </Link>
        ),
      )}
    </nav>
  );
}

export function RankList({ t, list, programme, href }: { t: Translate; list: ResultRankList; programme: string; href: (q: { semester: number; page?: number }) => string }) {
  const average = t(list.by === "PERCENT" ? "examCell.colPercentOfMarks" : "examCell.sgpaLabel");
  return (
    <Card id="ranks">
      <CardHeader title={t("examCell.rankTitle", { programme })} description={t("examCell.rankHint")} />
      <CardBody className="space-y-3 p-0">
        {list.semesters.length > 1 ? (
          <nav aria-label={t("examCell.rankSemesters")} className="flex flex-wrap gap-2 px-5">
            {list.semesters.map((n) => (
              <Link key={n} href={href({ semester: n })} aria-current={n === list.semester ? "true" : undefined} className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-sm ${n === list.semester ? "border-accent text-accent-strong" : "border-border"}`}>
                {t("examCell.rankSemester", { semester: n })}
              </Link>
            ))}
          </nav>
        ) : null}
        {list.semester !== null ? <p className="px-5 text-sm">{t("examCell.rankCount", { semester: list.semester, ranked: list.total, left: list.notRanked })}</p> : null}
        {list.rows.length > 0 ? (
          <TableScroll label={t("examCell.rankTitle", { programme })}>
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-left text-xs text-fg-muted">
                <tr>
                  <th className={TH}>{t("examCell.colRank")}</th>
                  <th className={TH}>{t("examCell.student")}</th>
                  <th className={`${TH} text-right`}>{average}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.rows.map((r) => (
                  <tr key={r.studentMembershipId}>
                    <td className={`${TD} tabular-nums`}>{r.rank}</td>
                    <td className={TD}>
                      {r.name} <span className="text-fg-muted">{r.code ?? ""}</span>
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{r.value.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
        <Pages label={t("examCell.rankTitle", { programme })} page={list.page} pages={Math.ceil(list.total / list.pageSize)} href={(n) => href({ semester: list.semester!, page: n })} />
      </CardBody>
    </Card>
  );
}

/** Where the total or the grade in the university's file is not this run's. Nothing is drawn where no file gave either. */
export function DifferencesCard({ t, found, href }: { t: Translate; found: ExamDifferences; href: (page: number) => string }) {
  if (found.kept === 0) return null;
  const said = (milli: number | null, grade: string | null, off: { total: boolean; grade: boolean }) => (
    <>
      <span className={off.total ? "font-semibold text-warn" : undefined}>{marks(milli)}</span> · <span className={off.grade ? "font-semibold text-warn" : undefined}>{grade ?? "—"}</span>
    </>
  );
  return (
    <Card id="differences">
      <CardHeader title={t("examCell.diffTitle")} description={t("examCell.diffHint")} />
      <CardBody className="space-y-3 p-0 pb-4 text-sm">
        <p className="px-5">{found.run ? t(found.total ? "examCell.diffCount" : "examCell.diffNone", { count: found.total, compared: found.compared, number: found.run.number }) : t("examCell.diffNoRun", { count: found.kept })}</p>
        {found.notInRun > 0 ? <p className="px-5 text-fg-muted">{t("examCell.diffNotInRun", { count: found.notInRun })}</p> : null}
        {found.rows.length > 0 ? (
          <TableScroll label={t("examCell.diffTitle")}>
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-left text-xs text-fg-muted">
                <tr>
                  <th className={TH}>{t("examCell.student")}</th>
                  <th className={TH}>{t("examCell.colCourse")}</th>
                  <th className={TH}>{t("examCell.diffTheirs")}</th>
                  <th className={TH}>{t("examCell.diffOurs")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {found.rows.map((r) => {
                  const off = { total: r.totalDiffers, grade: r.gradeDiffers };
                  return (
                    <tr key={`${r.studentMembershipId}|${r.courseId}`}>
                      <td className={TD}>
                        {r.name} <span className="text-fg-muted">{r.code ?? ""}</span>
                      </td>
                      <td className={TD}>{r.courseCode}</td>
                      <td className={`${TD} tabular-nums`}>{said(r.universityTotalMilli, r.universityGrade, off)}</td>
                      <td className={`${TD} tabular-nums`}>{said(r.totalMilli, r.grade, off)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
        <Pages label={t("examCell.diffTitle")} page={found.page} pages={Math.ceil(found.total / found.pageSize)} href={href} />
      </CardBody>
    </Card>
  );
}
