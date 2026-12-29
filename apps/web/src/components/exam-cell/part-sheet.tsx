import type { ExamMarksSheet } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { fieldClass } from "@/components/ui/field-class";
import { enterMarksAction } from "@/app/(app)/exam-cell/actions";
import type { Translate } from "@/lib/i18n/dictionary";
import { HallNote } from "./hall-sheet";
import { Hidden, marks } from "./parts";

/**
 * The mark sheet of a course with its own table: a column for each examination part, holding both entries, the mark
 * that stands and the reader's own box. A mark carried from an earlier session is shown with that session and has no box.
 */
export function PartSheet({ t, sessionId, sheet, parts, back }: { t: Translate; sessionId: string; sheet: ExamMarksSheet; parts: NonNullable<ExamMarksSheet["parts"]>; back: string }) {
  const title = [sheet.code, sheet.name].join(" ");
  if (parts.length === 0)
    return (
      <Card>
        <CardHeader title={title} description={t("examCell.marksFromCollege")} />
      </Card>
    );
  const mark = (m: { milli: number | null; absent: boolean }) => (m.absent ? t("examCell.absentShort") : marks(m.milli));
  return (
    <Card>
      <CardHeader title={title} description={t("examCell.sheetHintParts", { internal: marks(sheet.internalMaxMilli) })} />
      <CardBody className="relative overflow-x-auto p-0" tabIndex={0} role="group">
        <ActionForm action={enterMarksAction}>
          <Hidden fields={{ sessionId, courseId: sheet.courseId, back }} />
          {parts.map((p) => (
            <input key={p.key} type="hidden" name="partKey" value={p.key} />
          ))}
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-left text-xs text-fg-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{t("examCell.student")}</th>
                <th className="px-3 py-2 font-medium">{t("examCell.colInternal")}</th>
                {parts.map((p) => (
                  <th key={p.key} className="px-3 py-2 font-medium">
                    {t("examCell.partOutOf", { part: p.name, max: marks(p.maxMilli) })}
                  </th>
                ))}
                <th className="px-3 py-2 font-medium">{t("examCell.colExternal")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sheet.rows.map((r) => (
                <tr key={r.studentMembershipId} className="align-top">
                  <td className="px-4 py-2">
                    <input type="hidden" name="studentMembershipId" value={r.studentMembershipId} />
                    {r.name} <span className="text-fg-muted">{r.ticket ?? r.code ?? ""}</span>
                    <HallNote t={t} row={r} />
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {marks(r.internalMilli)}
                    {r.internalMilli !== null && !r.internalLocked ? ` (${t("examCell.imported")})` : ""}
                  </td>
                  {parts.map((p) => {
                    const m = r.parts?.find((x) => x.key === p.key);
                    if (!m) return <td key={p.key} className="px-3 py-2">—</td>;
                    if (m.carried)
                      return (
                        <td key={p.key} className="px-3 py-2 tabular-nums text-fg-muted">
                          {t("examCell.partCarried", { marks: marks(m.carried.milli), session: m.carried.sessionName })}
                          {m.graceMilli > 0 ? ` +${marks(m.graceMilli)}` : ""}
                        </td>
                      );
                    return (
                      <td key={p.key} className="space-y-1 px-3 py-2">
                        {[m.entry1, m.entry2].map((e, i) =>
                          e ? (
                            <p key={i} className="whitespace-nowrap text-xs tabular-nums text-fg-muted">
                              {t(i === 0 ? "examCell.entryOne" : "examCell.entryTwo")}: {mark(e)} · {e.by}
                            </p>
                          ) : null,
                        )}
                        {m.matched ? (
                          <p className="font-semibold tabular-nums">
                            {mark(m)}
                            {m.graceMilli > 0 ? ` +${marks(m.graceMilli)}` : ""}
                          </p>
                        ) : (
                          <Badge tone={m.entry1 && m.entry2 ? "danger" : "neutral"}>{t(m.entry1 && m.entry2 ? "examCell.mismatch" : "examCell.waitingEntry")}</Badge>
                        )}
                        {sheet.canEnter || r.open ? <input name={`marks_${r.studentMembershipId}_${p.key}`} aria-label={t("examCell.yourEntryForPart", { name: r.name, part: p.name })} placeholder={t("examCell.entryPlaceholder")} className={fieldClass("block w-32")} /> : null}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 tabular-nums">
                    {r.matched ? (
                      <span className="font-semibold">
                        {mark({ milli: r.externalMilli, absent: r.absent })}
                        {r.graceMilli > 0 ? ` +${marks(r.graceMilli)}` : ""} {r.version > 0 ? <span className="font-normal text-fg-muted">v{r.version}</span> : null}
                      </span>
                    ) : (
                      <Badge tone="neutral">{t("examCell.waitingEntry")}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {sheet.canEnter || sheet.rows.some((r) => r.open) ? (
            <div className="p-4">
              <Button type="submit">{t("examCell.saveEntry")}</Button>
            </div>
          ) : null}
        </ActionForm>
      </CardBody>
    </Card>
  );
}
