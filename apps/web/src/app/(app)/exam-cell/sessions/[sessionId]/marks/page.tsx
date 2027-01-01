import type { Metadata } from "next";
import Link from "next/link";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { sessionView } from "@/lib/exam-cell";
import { correctableRows, marksSheet } from "@/lib/exam-cell-marks";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HallNote } from "@/components/exam-cell/hall-sheet";
import { CellOff, EDGE_ANSWER, Hidden, Labelled, SessionFrame, day, marks } from "@/components/exam-cell/parts";
import { PartSheet } from "@/components/exam-cell/part-sheet";
import { CorrectionCard, GraceCard } from "@/components/exam-cell/corrections";
import { enterMarksAction, importMarksAction, moderationNoteAction } from "../../../actions";
import { fieldClass } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.tabMarks"), robots: { index: false, follow: false } };
}

/**
 * External marks, a course at a time: each person enters the whole sheet
 * once, and a mark stands when two people agree. Or the university's result
 * file, pasted. After publication, a correction is a new version with a
 * reason. Grace is proposed here and decided by the principal. A course with
 * its own table of marks has a column for each examination part (PartSheet).
 */
export default async function MarksPage({ params, searchParams }: { params: Promise<{ sessionId: string }>; searchParams: Promise<{ course?: string; ok?: string; error?: string }> }) {
  const ctx = await requireRole("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { sessionId } = await params;
  const { course, ok, error } = await searchParams;
  const s = await sessionView(ctx, sessionId);
  const courseId = course && s.marks.some((m) => m.courseId === course) ? course : s.marks[0]?.courseId;
  const sheet = courseId ? await marksSheet(ctx, s.id, courseId) : null;
  const back = `/exam-cell/sessions/${s.id}/marks${courseId ? `?course=${courseId}` : ""}`;
  const w = s.canWrite;
  // After a publication the boxes stand open for a student whose result was held back.
  const entry = sheet ? sheet.canEnter || sheet.rows.some((r) => r.open) : false;
  // Before publication a mark an approved grace stands over is corrected here too (TA-560): its entry is closed.
  const correctable = sheet ? correctableRows(sheet, s.status) : [];
  return (
    <SessionFrame t={t} session={s} current="marks" autonomous={s.autonomous} ok={ok} error={error}>
      <Card>
        <CardHeader title={t("examCell.marksStatus")} />
        <CardBody className="flex flex-wrap gap-2">
          {s.marks.length === 0 ? <p className="text-sm text-fg-muted">{t("examCell.noMarksYet")}</p> : null}
          {s.marks.map((m) => (
            <Link key={m.courseId} href={`/exam-cell/sessions/${s.id}/marks?course=${m.courseId}`} className={`rounded-[var(--radius-md)] border px-3 py-2 text-sm ${m.courseId === courseId ? "border-accent text-accent-strong" : "border-border text-fg"}`}>
              <span className="font-semibold">{m.code}</span> · {m.parts === 0 ? t("examCell.marksFromCollege") : m.expected === 0 ? t("examCell.noMarksYet") : t(m.parts === undefined ? "examCell.marksCounts" : "examCell.marksCountsParts", { matched: m.matched, expected: m.expected, mismatched: m.mismatched })}
            </Link>
          ))}
        </CardBody>
      </Card>

      {sheet?.parts ? <PartSheet t={t} sessionId={s.id} sheet={sheet} parts={sheet.parts} back={back} /> : null}
      {sheet && !sheet.parts ? (
        <Card>
          <CardHeader title={[sheet.code, sheet.name].join(" ")} description={t("examCell.sheetHint", { external: marks(sheet.externalMaxMilli), internal: marks(sheet.internalMaxMilli) })} />
          <CardBody className="relative overflow-x-auto p-0" tabIndex={0} role="group">
            <ActionForm action={enterMarksAction} className={EDGE_ANSWER}>
              <Hidden fields={{ sessionId: s.id, courseId: sheet.courseId, back }} />
              <table className="w-full text-sm">
                <thead className="bg-surface-muted text-left text-xs text-fg-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t("examCell.student")}</th>
                    <th className="px-3 py-2 font-medium">{t("examCell.colInternal")}</th>
                    <th className="px-3 py-2 font-medium">{t("examCell.entryOne")}</th>
                    <th className="px-3 py-2 font-medium">{t("examCell.entryTwo")}</th>
                    <th className="px-3 py-2 font-medium">{t("examCell.colExternal")}</th>
                    {entry ? <th className="px-3 py-2 font-medium">{t("examCell.yourEntry")}</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sheet.rows.map((r) => (
                    <tr key={r.studentMembershipId}>
                      <td className="px-4 py-2">
                        {r.name} <span className="text-fg-muted">{r.ticket ?? r.code ?? ""}</span>
                        <HallNote t={t} row={r} />
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {marks(r.internalMilli)}
                        {r.internalMilli !== null && !r.internalLocked ? ` (${t("examCell.imported")})` : ""}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{r.entry1 ? `${r.entry1.absent ? t("examCell.absentShort") : marks(r.entry1.milli)} · ${r.entry1.by}` : "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.entry2 ? `${r.entry2.absent ? t("examCell.absentShort") : marks(r.entry2.milli)} · ${r.entry2.by}` : "—"}</td>
                      <td className="px-3 py-2">
                        {r.matched ? (
                          <span className="tabular-nums font-semibold">
                            {r.absent ? t("examCell.absentShort") : marks(r.externalMilli)}
                            {r.graceMilli > 0 ? ` +${marks(r.graceMilli)}` : ""} <span className="font-normal text-fg-muted">v{r.version}</span>
                          </span>
                        ) : r.entry1 && r.entry2 ? (
                          <Badge tone="danger">{t("examCell.mismatch")}</Badge>
                        ) : (
                          <Badge tone="neutral">{t("examCell.waitingEntry")}</Badge>
                        )}
                      </td>
                      {entry ? (
                        <td className="px-3 py-2">
                          {sheet.canEnter || r.open ? (
                            <>
                              <input type="hidden" name="studentMembershipId" value={r.studentMembershipId} />
                              <input name={`marks_${r.studentMembershipId}`} aria-label={t("examCell.yourEntryFor", { name: r.name })} placeholder={t("examCell.entryPlaceholder")} className={fieldClass("w-32")} />
                            </>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
              {entry ? (
                <div className="p-4">
                  <Button type="submit">{t("examCell.saveEntry")}</Button>
                </div>
              ) : null}
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      {/* The university's file is an affiliated college's: importMarks refuses it at an autonomous one. */}
      {w && !s.autonomous ? (
        <Card>
          <CardHeader title={t("examCell.importTitle")} description={t("examCell.importHint")} />
          <CardBody>
            <ActionForm action={importMarksAction} className="space-y-3">
              <Hidden fields={{ sessionId: s.id, back }} />
              {s.marks.some((m) => m.parts !== undefined) ? <p className="text-sm text-fg-muted">{t("examCell.importHintParts")}</p> : null}
              <textarea name="text" required rows={6} placeholder="PRN,SEAT_NO,COURSE_CODE,INTERNAL,EXTERNAL,TOTAL,GRADE" aria-label={t("examCell.importTitle")} className={fieldClass("font-mono text-xs")} />
              <Button type="submit" variant="secondary">
                {t("examCell.import")}
              </Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      {w && sheet && correctable.length > 0 ? <CorrectionCard t={t} sessionId={s.id} sheet={sheet} rows={correctable} back={back} /> : null}

      <GraceCard t={t} locale={locale} zone={zone} sessionId={s.id} graces={s.graces} sheet={w ? sheet : null} back={back} />

      <Card>
        <CardHeader title={t("examCell.moderationTitle")} />
        <CardBody className="space-y-3">
          {s.notes.map((n) => (
            <p key={n.id} className="text-sm">
              <span className="font-medium">{n.courseCode ?? t("examCell.wholeSession")}</span> · {n.note} <span className="text-fg-muted">— {n.by}, {day(n.at, locale, zone)}</span>
            </p>
          ))}
          {w ? (
            <ActionForm action={moderationNoteAction} className="flex flex-wrap items-end gap-2">
              <Hidden fields={{ sessionId: s.id, courseId: sheet?.courseId, back }} />
              <Labelled label={t("examCell.committeeNote")} className="min-w-64 flex-1">
                <input name="note" required minLength={5} maxLength={2000} className={fieldClass()} />
              </Labelled>
              <Button type="submit" size="sm" variant="secondary">
                {t("examCell.record")}
              </Button>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </SessionFrame>
  );
}
