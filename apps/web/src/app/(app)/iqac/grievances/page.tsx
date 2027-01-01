import type { Metadata } from "next";
import { grievanceInquiryDays } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { kindOf } from "@/lib/grievance-kinds";
import { grievanceDesk } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { dateKeyInZone, formatMonthKey, todayKey } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextAreaField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { DeskNav, IqacFlash, complaintWords, day, keyed } from "@/components/iqac/parts";
import { actGrievanceAction, saveOmbudspersonAction } from "../actions";
import { ActionForm } from "@/components/ui/action-form";
import { AppealForms, AppealLine, AskForm, BenchLines, CommentsForm, GrievanceSteps, OmbudspersonForm, OmbudspersonLines, questionLine } from "@/components/voice/grievance-steps";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.grievancesTitle"), robots: { index: false, follow: false } };
}

/**
 * The grievance line (module IQAC, 4 Oct 2026): every student grievance with
 * its time limit, the month's summary for the committee, and — for
 * the office and the principal — reply, ask, resolve or send to the
 * Ombudsperson, whose hearing and order they type here. Where the grievance committee sits it decides, on its own page,
 * and the office sends it the college's comments. Ragging and harassment are counted apart and worked in their
 * cases: here everybody sees only that one exists, its days and its state.
 */
export default async function GrievancesPage({ searchParams }: { searchParams: Promise<{ month?: string; ok?: string; error?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  const { month, ok, error } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.grievancesTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const [g, zone] = await Promise.all([grievanceDesk(ctx, month), schoolZone(ctx.schoolId)]);
  const back = `/iqac/grievances${month ? `?month=${month}` : ""}`;
  const s = g.summary;
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.grievancesTitle")} description={t("iqac.grievancesIntro")} />
      <DeskNav t={t} here="/iqac/grievances" />
      <IqacFlash ok={ok} error={error} />
      <Card>
        <CardHeader
          title={t("iqac.summaryTitle", { month: formatMonthKey(s.month, locale) })}
          action={
            <form method="get" className="flex items-end gap-2">
              <TextField name="month" type="month" label={t("iqac.monthField")} defaultValue={s.month} />
              <Button type="submit" size="sm" variant="secondary">
                {t("iqac.showMonth")}
              </Button>
            </form>
          }
        />
        <CardBody className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {(["filed", "resolved", "withinLimit", "overdue", "escalated", "withdrawn", "open"] as const).map((k) => (
            <StatTile key={k} label={tt("iqac.summary." + k)} value={s[k] ?? 0} tone={k === "overdue" && s[k] ? "danger" : "neutral"} />
          ))}
        </CardBody>
        {g.apart.map((a) => (
          <CardBody key={a.kind} className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-medium">{tt("iqac.grievanceKind." + a.kind)}</p>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {(["filed", "resolved", "withinLimit", "overdue", "escalated", "open"] as const).map((k) => (
                <StatTile key={k} label={k === "escalated" ? t("iqac.underAppeal") : tt("iqac.summary." + k)} value={a[k]} tone={k === "overdue" && a[k] ? "danger" : "neutral"} />
              ))}
            </div>
          </CardBody>
        ))}
        <CardBody className="border-t border-border pt-4">
          <p className="text-sm text-fg-muted">{t("iqac.countedApart")}</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("iqac.ombudspersonTitle")} description={t("iqac.ombudspersonIntro")} />
        <CardBody className="space-y-3 text-sm">
          {g.ombudsperson ? <OmbudspersonLines t={t} locale={locale} today={todayKey(zone)} who={g.ombudsperson} /> : <p className="text-warn">{t(g.canAct ? "iqac.ombudspersonMissing" : "iqac.ombudspersonMissingRead")}</p>}
          {g.canAct ? <OmbudspersonForm t={t} back={back} who={g.ombudsperson ?? null} version={g.ombudspersonVersion ?? ""} action={saveOmbudspersonAction} /> : null}
        </CardBody>
      </Card>
      {g.items.length === 0 ? (
        <EmptyState title={t("iqac.noGrievancesDesk")} />
      ) : (
        <div className="space-y-3">
          {g.items.map((x) => {
            const words = complaintWords(t, x);
            const ownLaw = grievanceInquiryDays(x.kind) !== null;
            return (
            <Card key={x.id} data-testid={`grievance-${x.id}`}>
              <CardHeader
                title={[tt("iqac.grievanceKind." + kindOf(x)), " · ", x.by].join("")}
                description={[tt("iqac.committeeKind." + x.committee), " · ", day(x.filedOn ?? dateKeyInZone(new Date(x.filedAt), zone), locale), " · ", words.due(day(x.dueOn, locale))].join("")}
                action={
                  <span className="flex flex-wrap gap-2">
                    {x.overdue ? <Badge tone="danger">{t("iqac.overdueBadge")}</Badge> : null}
                    <Badge tone={x.withdrawnOn ? "neutral" : x.status === "RESOLVED" || x.appeal?.compliedOn ? "ok" : x.status === "ESCALATED" ? "warn" : "neutral"}>{words.status}</Badge>
                  </span>
                }
              />
              <CardBody className="space-y-3 text-sm">
                <p className="whitespace-pre-line">{x.text}</p>
                {/* Of a case, only that it exists, its days and its state (cases/access.ts says who reads one). */}
                {x.caseReference ? <p className="text-fg-muted">{t("voiceCase.deskReference", { reference: x.caseReference })}</p> : null}
                {x.nextOn ? <p>{t("voiceCase.deskNext", { date: day(x.nextOn, locale) })}</p> : null}
                {ownLaw && x.status !== "ESCALATED" ? <p className="text-fg-muted">{t(x.kind === "RAGGING" ? "iqac.raggingDeskNote" : "iqac.harassmentDeskNote")}</p> : null}
                {x.fileId ? (
                  <a className="text-accent-strong underline" href={`/api/files/${x.fileId}`} target="_blank" rel="noreferrer">
                    {t("iqac.view")}
                  </a>
                ) : null}
                <GrievanceSteps t={t} locale={locale} back={back} g={x} takeBack={g.canAct ? { action: actGrievanceAction, reason: true, fields: { action: "TAKE_BACK" } } : undefined} />
                <AppealLine t={t} locale={locale} g={x} />
                {x.open && x.committeeSits ? <p>{t(g.canAct ? "iqac.committeeSitsLine" : "iqac.committeeSitsRead")}</p> : null}
                {x.open && x.aboutAsked === false && x.hasAccount ? <p className="text-fg-muted">{t(g.canAct ? "iqac.aboutNotAskedLine" : "iqac.aboutNotAskedRead")}</p> : null}
                <BenchLines t={t} locale={locale} g={x} />
                {x.question ? <p className="font-medium">{questionLine(t, locale, x)}</p> : null}
                {g.canAct && !ownLaw && x.hasAccount && x.status !== "ESCALATED" && x.status !== "RESOLVED" ? <AskForm t={t} back={back} g={x} action={actGrievanceAction} version={x.version ?? ""} /> : null}
                {g.canAct && x.open && x.committeeSits ? <CommentsForm t={t} back={back} g={x} action={actGrievanceAction} version={x.version ?? ""} /> : null}
                {g.canAct ? <AppealForms t={t} back={back} g={x} action={actGrievanceAction} version={x.version ?? ""} /> : null}
                {g.canAct && !ownLaw && x.status !== "ESCALATED" && !x.withdrawnOn ? (
                  <ActionForm action={actGrievanceAction} className="space-y-2">
                    <input type="hidden" name="back" value={back} />
                    <input type="hidden" name="grievanceId" value={x.id} />
                    <input type="hidden" name="version" value={x.version ?? ""} />
                    <TextAreaField name="note" required minLength={2} label={t(x.open && x.committeeSits ? "iqac.replyField" : "iqac.actNoteField")} />
                    <div className="flex flex-wrap gap-2">
                      {x.status !== "RESOLVED" ? (
                        <Button type="submit" name="action" value="ACKNOWLEDGE" size="sm" variant="secondary">
                          {t(x.status === "OPEN" ? "iqac.acknowledgeButton" : "iqac.replyButton")}
                        </Button>
                      ) : null}
                      {x.status !== "RESOLVED" && !x.committeeSits ? (
                        <Button type="submit" name="action" value="RESOLVE" size="sm">
                          {t("iqac.resolveButton")}
                        </Button>
                      ) : null}
                      {x.open && x.committeeSits && !x.overdue ? null : (
                        <Button type="submit" name="action" value="ESCALATE" size="sm" variant="ghost">
                          {words.appeal(t("iqac.escalateDeskButton"))}
                        </Button>
                      )}
                    </div>
                  </ActionForm>
                ) : null}
              </CardBody>
            </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
