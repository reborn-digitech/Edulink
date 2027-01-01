import { isoToDisplayDate, safeTimeZone } from "@/lib/dates";
import type { ReactNode } from "react";
import { ExamIcon } from "@phosphor-icons/react/ssr";
import { papersToRevalue, type MyExams } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import type { Translate } from "@/lib/i18n/dictionary";
import { BACKLOG_STATUS_KEY, FORM_STATUS_KEY, Flash, HELD_REASON_KEY, Hidden, KIND_KEY, REVAL_KIND_KEY, REVAL_OUTCOME_KEY, TermResultCard, creditState, day, docKey, lastDayText, maySend, missedText, money, when } from "./parts";
import { addBacklogAction, askRevaluationAction, submitFormAction } from "@/app/(app)/exam-cell/actions";
import { AttendAgainCard } from "@/components/academics/attend-again";
import { DESK_KEY } from "@/components/college-office/parts";
import { ActionForm } from "@/components/ui/action-form";
import { FEE_DEMAND_STATUS_KEY } from "@/app/(app)/parent/fees/labels";

/** The papers of a form marked one way, by code. */
const marked = (f: MyExams["forms"][number], mark: "LEFT" | "BARRED") => (f.paperMarks ?? []).filter((p) => p.mark === mark).map((p) => p.code).join(", ");

/** What may be asked of a course: a revaluation only where a written paper was sat; a course without its own table has one figure, and both. */
const askable = (parts: MyExams["results"][number]["result"]["courses"][number]["parts"]) => (parts && papersToRevalue(parts).length === 0 ? (["PHOTOCOPY"] as const) : (["PHOTOCOPY", "REVAL"] as const));

/**
 * A student's exams on one page (module EXAMS, 4 Oct 2026) — the student's
 * own /student/exams, and the guardian's /parent/results read-only (a
 * minor's always, an adult's under the RESULTS grant): the form with its fee
 * and no-dues, the hall ticket and seats, each published result with the
 * revaluation window, the papers issued, revaluations, backlogs and credits.
 */
export function MyExamsView({ data, t, locale, back, ok, error, switcher, title }: { data: MyExams; t: Translate; locale: string; back: string; ok?: string; error?: string; switcher?: ReactNode; title: string }) {
  const act = data.canAct;
  const zone = safeTimeZone(data.timeZone);
  const nothing = data.forms.length === 0 && data.results.length === 0 && !data.heldBack && data.tickets.length === 0;
  return (
    <div className="space-y-5">
      <PageHeader title={title} description={t("examCell.mineIntro", { name: data.name })} />
      {switcher}
      <Flash ok={ok} error={error} />
      {nothing ? <EmptyState icon={<ExamIcon weight="duotone" className="size-8" />} title={t("examCell.mineNothing")} description={t("examCell.mineNothingBody")} /> : null}

      {data.forms.map((f) => (
        <Card key={f.id}>
          <CardHeader title={<span className="whitespace-normal">{t("examCell.formFor", { session: f.sessionName })}</span>} description={f.windowOpen ? (f.closesAt ? t("examCell.windowOpenUntil", { date: when(f.closesAt, locale, zone) }) : t("examCell.windowOpenNow")) : t("examCell.windowShut")} action={<Badge tone={f.status === "APPROVED" ? "ok" : f.status === "REFUSED" ? "danger" : f.status === "SUBMITTED" ? "accent" : "neutral"}>{t(FORM_STATUS_KEY[f.status]!)}</Badge>} />
          <CardBody className="space-y-2 text-sm">
            <p>{f.courses.length === 0 ? t("examCell.noPaperOnForm") : f.courses.map((c) => `${c.code} ${c.name}${c.kind === "BACKLOG" ? ` (${t(KIND_KEY.BACKLOG!)})` : ""}`).join(" · ")}</p>
            {f.courses.map((c) => (c.order ? <p key={c.courseId}>{t("examCell.byOrderLine", { course: c.code, number: c.order.number, date: isoToDisplayDate(c.order.day) })}</p> : null))}
            {f.status !== "DRAFT" && !f.moneyWithheld ? <p>{t("examCell.feeLine", { fee: money(f.feePaise + f.lateFeePaise, locale) })}{f.lateFeePaise > 0 ? ` (${t("examCell.lateIncluded", { late: money(f.lateFeePaise, locale) })})` : ""}{f.demandStatus && FEE_DEMAND_STATUS_KEY[f.demandStatus] ? ` · ${t(FEE_DEMAND_STATUS_KEY[f.demandStatus]!)}` : ""}</p> : null}
            {(f.moreCharges ?? []).map((m) => (
              <p key={m.demandId}>{t("examCell.addedCharge", { fee: money(m.feePaise, locale) })}{m.demandStatus && FEE_DEMAND_STATUS_KEY[m.demandStatus] ? ` · ${t(FEE_DEMAND_STATUS_KEY[m.demandStatus]!)}` : ""}</p>
            ))}
            {marked(f, "BARRED") ? <p className="text-danger">{t("examCell.barredLine", { courses: marked(f, "BARRED") })}</p> : null}
            {marked(f, "LEFT") ? <p>{t("examCell.leftLine", { courses: marked(f, "LEFT") })}</p> : null}
            {f.eligibilityNote ? <p className="text-danger">{f.eligibilityNote}</p> : null}
            {f.noDuesLines.filter((l) => !l.cleared).length > 0 ? <p className="text-danger">{t("examCell.noDuesPending", { desks: f.noDuesLines.filter((l) => !l.cleared).map((l) => t(DESK_KEY(l.desk))).join(", ") })}</p> : null}
            {f.refusalReason ? <p className="text-danger">{t("examCell.refusedBecause", { reason: f.refusalReason })}</p> : null}
            {act && maySend(f) && f.windowOpen ? (
              <ActionForm action={submitFormAction} className="space-y-3">
                <Hidden fields={{ formId: f.id, back }} />
                <Button type="submit">{t(f.status === "REFUSED" ? "examCell.submitAgain" : "examCell.submitForm")}</Button>
              </ActionForm>
            ) : null}
            {(f.oldPapers ?? []).map((o) => {
              const code = f.courses.find((c) => c.courseId === o.courseId)?.code ?? f.backlogsToAdd.find((c) => c.courseId === o.courseId)?.code ?? "—";
              return (
                <div key={o.courseId} className="flex flex-wrap items-center gap-2">
                  <span>{t("examCell.oldPaperUntil", { course: code, date: isoToDisplayDate(o.lastDay) })}</span>
                  {act && o.onForm ? (
                    <ActionForm action={addBacklogAction} className="flex flex-wrap items-center gap-2">
                      <Hidden fields={{ sessionId: f.sessionId, courseId: o.courseId, leave: "1", back }} />
                      {o.mayLapse ? (
                        <label className="flex min-h-11 items-center gap-2">
                          <input type="checkbox" name="confirm" value="1" required /> {t("examCell.leaveConfirm", { course: code })}
                        </label>
                      ) : null}
                      <Button type="submit" size="sm" variant="ghost">
                        {t("examCell.leaveBacklog", { course: code })}
                      </Button>
                    </ActionForm>
                  ) : null}
                </div>
              );
            })}
            {act && f.backlogsToAdd.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {f.backlogsToAdd.map((b) => (
                  <ActionForm key={b.courseId} action={addBacklogAction}>
                    <Hidden fields={{ sessionId: f.sessionId, courseId: b.courseId, back }} />
                    <Button type="submit" size="sm" variant="secondary">
                      {t("examCell.addBacklog", { course: b.code })}
                    </Button>
                  </ActionForm>
                ))}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ))}

      <AttendAgainCard t={t} items={data.attendAgain} />

      {data.tickets.length > 0 || data.seating.length > 0 ? (
        <Card>
          <CardHeader title={t("examCell.ticketsAndSeats")} />
          <CardBody className="space-y-2 text-sm">
            {data.tickets.map((x) => (
              <p key={x.id}>
                <a href={`/api/v1/exam-cell/hall-tickets/${x.id}/pdf`} className="font-medium text-accent-strong hover:underline">
                  {t("examCell.hallTicketNo", { number: x.number })}
                </a>{" "}
                · {x.sessionName}
                {x.universitySeatNo ? ` · ${t("examCell.universitySeat", { number: x.universitySeatNo })}` : ""}
              </p>
            ))}
            {data.seating.map((s) => (
              <p key={`${s.courseCode}-${s.at}`}>
                {s.courseCode} {s.courseName} · {when(s.at, locale, zone)} · {s.roomName} · {t("examCell.seatNo", { seat: s.seatNo })}
              </p>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {data.results.length > 0 ? (
        <Card>
          <CardHeader title={t("examCell.standingTitle")} description={t("examCell.standingLine", { cgpa: data.cgpa?.toFixed(2) ?? "—", credits: data.creditsEarned })} />
        </Card>
      ) : null}
      {data.heldBack ? (
        <Card>
          <CardHeader title={t("examCell.mineHeldTitle")} />
          <CardBody className="space-y-1 text-sm">
            {data.heldBack.map((h) => (
              <p key={h.sessionId}>{h.released ? t("examCell.mineHeldReleased", { session: h.sessionName }) : h.reason ? t("examCell.mineHeld", { session: h.sessionName, reason: t(HELD_REASON_KEY[h.reason]) }) : t("examCell.mineHeldNoReason", { session: h.sessionName })}</p>
            ))}
          </CardBody>
        </Card>
      ) : null}
      {data.results.map((r) => (
        <TermResultCard
          key={r.sessionId}
          result={r.result}
          t={t}
          title={[r.sessionName, t("examCell.publishedOn", { date: day(r.publishedAt, locale, zone) }), r.underCorrection.length ? t("examCell.underCorrection") : null].filter(Boolean).join(" · ")}
          note={
            // A revaluation changed marks the published result does not carry yet (A3-journeys-11).
            r.underCorrection.length ? t("examCell.underCorrectionNote", { courses: r.result.courses.filter((c) => r.underCorrection.includes(c.courseId)).map((c) => c.code).join(", ") }) : undefined
          }
          actions={
            act && r.revaluationOpenUntil
              ? (courseId) => (
                  <div className="flex gap-1">
                    {askable(r.result.courses.find((c) => c.courseId === courseId)?.parts).map((kind) => (
                      <ActionForm key={kind} action={askRevaluationAction}>
                        <Hidden fields={{ sessionId: r.sessionId, courseId, kind, back }} />
                        <Button type="submit" size="sm" variant="ghost">
                          {t(REVAL_KIND_KEY[kind]!)}
                        </Button>
                      </ActionForm>
                    ))}
                  </div>
                )
              : undefined
          }
        />
      ))}

      {data.documents.length > 0 ? (
        <Card>
          <CardHeader title={t("examCell.documentsTitle")} />
          <CardBody className="space-y-1 text-sm">
            {data.documents.map((d) => (
              <p key={d.id}>
                <a href={`/api/v1/exam-cell/documents/${d.id}/pdf`} className="font-medium text-accent-strong hover:underline">
                  {t(docKey(d))}
                </a>{" "}
                · {d.serial} · {day(d.issuedAt, locale, zone)}
              </p>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {data.revaluations.length > 0 ? (
        <Card>
          <CardHeader title={t("examCell.revaluationsTitle")} />
          <CardBody className="space-y-1 text-sm">
            {data.revaluations.map((r) => (
              <p key={r.id}>
                {r.courseCode} · {t(REVAL_KIND_KEY[r.kind]!)} · {r.correction ? t("examCell.underCorrection") : r.outcome ? t(REVAL_OUTCOME_KEY[r.outcome]!) : t("examCell.waitingDecision")}
              </p>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {data.backlogs.length > 0 ? (
        <Card>
          <CardHeader title={t("examCell.backlogsTitle")} />
          <CardBody className="space-y-1 text-sm">
            {data.backlogs.map((b) => (
              <p key={b.id}>
                {b.courseCode} {b.courseName} · {[t(BACKLOG_STATUS_KEY[b.status]!), lastDayText(t, b), b.waitsForMarks ? t("examCell.waitsForMarks") : null, missedText(t, b)].filter(Boolean).join(" · ")}
              </p>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {data.credits.length > 0 ? (
        <Card>
          <CardHeader title={t("examCell.creditStatement")} />
          <CardBody className="space-y-1 text-sm">
            {data.credits.map((c) => (
              <p key={c.id}>
                {c.termName} · {t(c.credits === 1 ? "examCell.creditsNOne" : "examCell.creditsN", { count: c.credits })} · {creditState(t, c)} {c.abcRef ?? ""}
              </p>
            ))}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
