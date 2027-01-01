import type { Metadata } from "next";
import Link from "next/link";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { sessionView } from "@/lib/exam-cell";
import { publishNeedsPrincipal, resultsView } from "@/lib/exam-cell-marks";
import { correctionsDue } from "@/lib/exam-cell-after";
import { missedView } from "@/lib/exam-missed-papers";
import { sessionResultDays } from "@/lib/exam-result-days";
import { universityDifferences } from "@/lib/exam-university-marks";
import { withheldView } from "@/lib/exam-withheld";
import { DifferencesCard } from "@/components/exam-cell/result-groups";
import { MissedPapersCard, ResultDaysCard, WithheldCard } from "@/components/exam-cell/results-desk";
import { FiguresToConfirm } from "@/components/exam-cell/course-parts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CellOff, Hidden, Labelled, RUN_STATUS_KEY, SessionFrame, TermResultCard, when } from "@/components/exam-cell/parts";
import { publishRunAction, runResultsAction } from "../../../actions";
import { CheckboxField } from "@/components/ui/field";
import { fieldClass } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.tabResults"), robots: { index: false, follow: false } };
}

/**
 * The results: compute a run under the schemes, read it, publish it (the
 * one before is superseded and kept), and cut the file for the university.
 * After publication a run needs a reason: a change is a new run.
 */
export default async function ResultsPage({ params, searchParams }: { params: Promise<{ sessionId: string }>; searchParams: Promise<{ run?: string; missed?: string; differences?: string; ok?: string; error?: string }> }) {
  const ctx = await requireRole("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { sessionId } = await params;
  const { run, missed: missedPage, differences, ok, error } = await searchParams;
  const s = await sessionView(ctx, sessionId);
  // While the forms are taken nobody is entered yet, so nothing is missed.
  const [results, due, principalPublishes, held, missed, days] = await Promise.all([resultsView(ctx, s.id, s.runs.some((r) => r.id === run) ? run : undefined), correctionsDue(ctx, s.id), publishNeedsPrincipal(ctx, s.id), withheldView(ctx, s.id), s.kind === "REGULAR" && s.status !== "DRAFT" && s.status !== "FORMS" ? missedView(ctx, s.id, { page: Number(missedPage) >= 1 ? Math.floor(Number(missedPage)) : 1 }) : null, sessionResultDays(ctx, s.id)]);
  const back = `/exam-cell/sessions/${s.id}/results`;
  // Of the run being read, or how many figures of the file wait for the first run.
  const differing = await universityDifferences(ctx, s.id, { runId: results.run?.id, page: Number(differences) >= 1 ? Math.floor(Number(differences)) : 1 });
  // The draft this reader may publish.
  const draft = s.runs.find((r) => r.status === "DRAFT" && (principalPublishes ? ctx.role === "PRINCIPAL" : s.canWrite));
  // The figures the first publication fixes stand beside its button, whichever run is being read.
  const figures = draft ? (results.run?.id === draft.id ? results : await resultsView(ctx, s.id, draft.id)).toConfirm : undefined;
  return (
    <SessionFrame t={t} session={s} current="results" autonomous={s.autonomous} ok={ok} error={error}>
      <Card>
        <CardHeader title={t("examCell.runsTitle")} description={t("examCell.runsHint")} />
        <CardBody className="space-y-3">
          {due.runDue > 0 ? (
            // A revaluation changed marks and no run has carried them yet (A3-journeys-11): the form below computes it.
            <p role="status" className="rounded-[var(--radius-md)] bg-warn-soft p-3 text-sm text-warn">
              {t("examCell.correctionsRunDueNotice", { count: due.runDue })}
            </p>
          ) : null}
          {due.publishDue > 0 ? (
            <p role="status" className="rounded-[var(--radius-md)] bg-warn-soft p-3 text-sm text-warn">
              {t("examCell.correctionsPublishDueNotice", { count: due.publishDue })}
            </p>
          ) : null}
          {s.runs.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm sm:flex-nowrap">
              <Link href={`${back}?run=${r.id}`} className="shrink-0 font-medium text-accent-strong hover:underline">
                {t("examCell.runNumber", { number: r.number })}
              </Link>
              <span className="order-last w-full min-w-0 break-words text-fg-muted sm:order-none sm:w-auto sm:flex-1">
                {when(r.computedAt, locale, zone)} · {t("examCell.runSummarySat", { appeared: r.appeared ?? r.students, students: r.students, passed: r.passed, atkt: r.atkt, failed: r.failed, rate: r.passRatePercent })}
                {r.reason ? ` · ${r.reason}` : ""}
              </span>
              {/* At most half the row: a draft's sentence, or why it was not published, wraps here and leaves the run its room. */}
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:max-w-1/2 sm:shrink-0 sm:justify-end">
                <Badge tone={r.status === "PUBLISHED" ? "ok" : r.status === "DRAFT" ? "accent" : "neutral"}>{t(RUN_STATUS_KEY[r.status]!)}</Badge>
                {/* After a publication, or before the first one once a correction stands (TA-560), the principal publishes. */}
                {r.id === draft?.id ? figures ? (
                  <a href="#confirm" className="text-sm font-medium text-accent-strong hover:underline">
                    {t("examCell.publish")}
                  </a>
                ) : (
                  <ActionForm action={publishRunAction}>
                    <Hidden fields={{ sessionId: s.id, runId: r.id, back }} />
                    <Button type="submit" size="sm">
                      {t("examCell.publish")}
                    </Button>
                  </ActionForm>
                ) : r.status === "DRAFT" && principalPublishes && s.canWrite ? (
                  <span className="text-xs text-fg-muted">{t(s.published ? "examCell.republishWaitsPrincipal" : "examCell.correctedWaitsPrincipal")}</span>
                ) : null}
              </div>
            </div>
          ))}
          {s.canWrite ? (
            <ActionForm action={runResultsAction} className="flex flex-wrap items-end gap-2">
              <Hidden fields={{ sessionId: s.id, back }} />
              {s.published ? (
                <Labelled label={t("examCell.rerunReason")} className="min-w-64 flex-1">
                  <input name="reason" required maxLength={300} className={fieldClass()} />
                </Labelled>
              ) : null}
              <Button type="submit" variant="secondary">
                {t("examCell.runResults")}
              </Button>
            </ActionForm>
          ) : null}
          {results.run ? (
            <Button asChild variant="ghost">
              <Link href={`/exam-cell/sessions/${s.id}/export?kind=results&runId=${results.run.id}`}>{t("examCell.exportResults")}</Link>
            </Button>
          ) : null}
          {results.run && results.rows.some((r) => r.courses.some((c) => c.parts)) ? (
            <Button asChild variant="ghost">
              <Link href={`/exam-cell/sessions/${s.id}/export?kind=parts&runId=${results.run.id}`}>{t("examCell.exportParts")}</Link>
            </Button>
          ) : null}
        </CardBody>
      </Card>
      {draft && figures ? (
        <Card id="confirm">
          <CardHeader title={t("examCell.confirmTitle", { number: draft.number })} description={t("examCell.confirmBody")} />
          <CardBody className="space-y-4">
            <FiguresToConfirm figures={figures} t={t} />
            <ActionForm action={publishRunAction} className="space-y-3">
              <Hidden fields={{ sessionId: s.id, runId: draft.id, back }} />
              <CheckboxField name="confirmed" value="1" required label={t("examCell.confirmTick")} />
              <Button type="submit">{t("examCell.publish")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      <DifferencesCard t={t} found={differing} href={(n) => `${back}?${results.run ? `run=${results.run.id}&` : ""}differences=${n}#differences`} />
      {days ? <ResultDaysCard t={t} sessionId={s.id} days={days} canWrite={s.canWrite} back={back} /> : null}
      <WithheldCard t={t} locale={locale} zone={zone} session={s} held={held} back={back} />
      {missed ? <MissedPapersCard t={t} sessionId={s.id} missed={missed} back={back} /> : null}
      {results.run && results.heldBack ? <p className="text-sm text-fg-muted">{t("examCell.heldInRun", { number: results.run.number, names: results.heldBack.map((h) => [h.name, h.code].filter(Boolean).join(" · ")).join(", ") })}</p> : null}
      {results.rows.map((r) => (
        <TermResultCard key={r.studentMembershipId} result={r} t={t} title={[r.name, r.code].filter(Boolean).join(" · ")} />
      ))}
    </SessionFrame>
  );
}
