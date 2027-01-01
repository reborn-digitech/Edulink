import Link from "next/link";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { listPageQuerySchema } from "@edulink/contracts";
import { listActivities, myFacultyProfile, myVoice, researchRegister, surveyResults } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash, SurveyForms, keyed, masterWords } from "./parts";
import { ActivityRegister, ResearchRegister } from "./registers";
import { ResearcherIdsForm } from "./researcher-ids";
import { researchTeachers } from "@/lib/research-items";

/**
 * A teacher's side of the IQAC module (4 Oct 2026), for /faculty/research and
 * /hod/research: their own record as the office keeps it, the research
 * register (a faculty member's own items; an HOD's whole department), the
 * department's activities for an HOD, the course feedback on the offerings
 * they teach (totals only, from five answers up), and the teachers' survey
 * when one is open.
 */
export async function TeacherResearch({ role, back, ok, error, edit, year, activity, page, list }: { role: "FACULTY" | "HOD"; back: string; ok?: string; error?: string; edit?: string; /** A head's activities: the year to show, and the one to correct. */ year?: number; activity?: string; page?: string; list?: string }) {
  const ctx = await requireRole(role);
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t(role === "HOD" ? "iqac.navDeptResearch" : "iqac.navResearch")} />
        <ModuleOff module="IQAC" t={t} college />
      </div>
    );
  }
  const pageIn = (asked?: string) => listPageQuerySchema.safeParse({ page: asked || undefined }).data?.page;
  const [profile, research, voice, activities, teachers] = await Promise.all([myFacultyProfile(ctx), researchRegister(ctx, pageIn(page), edit), myVoice(ctx), role === "HOD" ? listActivities(ctx, year, pageIn(list), activity) : Promise.resolve(null), researchTeachers(ctx.schoolId)]);
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } });
  const offerings = await db.courseOffering.findMany({ where: { schoolId: ctx.schoolId, facultyMembershipId: ctx.membershipId }, select: { id: true } });
  const feedback = offerings.length ? await db.survey.findMany({ where: { schoolId: ctx.schoolId, kind: "COURSE_FEEDBACK", offeringId: { in: offerings.map((o) => o.id) } }, orderBy: { closesOn: "desc" }, take: 10, select: { id: true } }) : [];
  const results = await Promise.all(feedback.map((f) => surveyResults(ctx, f.id)));
  const place = { page: research.paging.page, year, list: activities?.paging.page };
  return (
    <div className="space-y-5">
      <PageHeader title={t(role === "HOD" ? "iqac.navDeptResearch" : "iqac.navResearch")} description={t("iqac.researchIntro")} />
      <IqacFlash ok={ok} error={error} />
      <Card>
        <CardHeader title={t("iqac.myProfileTitle")} />
        <CardBody className="space-y-3 text-sm">
          {profile ? (
            <p>
              {profile.designation ? tt("iqac.designation." + profile.designation) : profile.role}
              {profile.highestQualification ? ` · ${tt("iqac.qualification." + profile.highestQualification)}` : ""} · {t("iqac.apiScore", { score: profile.apiScore })} · {t("iqac.countsLine", { fdps: profile.fdps, publications: profile.publications })}
              {profile.designation ? (
                <span className="mt-1 block text-fg-muted">
                  {masterWords(t, profile.masterInEngineering)} · {t("iqac.loadReliefLine", { answer: t(profile.loadRelief ? "iqac.answerYes" : "iqac.answerNo") })} · {t("teacherList.selectedLine", { mode: profile.selectionMode ? t(`teacherList.selection.${profile.selectionMode}`) : t("iqac.masterNotSaid") })}
                </span>
              ) : null}
            </p>
          ) : (
            <p className="text-fg-muted">{t("iqac.myProfileEmpty")}</p>
          )}
          {/* The numbers are kept on the office's record, so there is nowhere to write them before it is made. */}
          {profile?.designation ? <ResearcherIdsForm t={t} back={back} ids={profile.researcherIds ?? {}} /> : <p className="text-fg-muted">{t("papers.numbersNoRecord")}</p>}
          <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href="/faculty/profile#history">
            {t("teacherHistory.open")}
          </Link>
        </CardBody>
      </Card>
      <ResearchRegister t={t} back={back} place={place} register={research} edit={edit} me={ctx.membershipId ?? ""} teachers={teachers} locale={locale} today={todayKey(timezone)} />
      {activities ? <ActivityRegister t={t} back={back} items={activities.items} canEdit={activities.canEdit} staff={activities.staff ?? []} agreements={activities.agreements} coursesNotCounted={activities.coursesNotCounted} trainingsNotCounted={activities.trainingsNotCounted} years={activities.years} year={year} place={place} paging={activities.paging} editing={activity} locale={locale} /> : null}
      {results.map((r) => (
        <Card key={r.survey.id}>
          <CardHeader title={r.survey.title} description={[t("iqac.surveyKind.COURSE_FEEDBACK"), " · ", t(r.survey.responses === 1 ? "iqac.responsesLineOne" : "iqac.responsesLine", { n: r.survey.responses }), (r.overall !== null ? ` · ${t("iqac.overallLine", { mean: r.overall.toFixed(2) })}` : "")].join("")} />
          <CardBody className="text-sm">
            {r.suppressed ? (
              <p className="text-fg-muted">{t(r.survey.status === "CLOSED" ? "iqac.suppressed" : "iqac.suppressedOpen")}</p>
            ) : (
              <ul className="space-y-1">
                {r.questions.map((q) => (
                  <li key={q.code} className="flex justify-between gap-2">
                    <span>{q.label}</span>
                    <span className="font-semibold">{q.mean?.toFixed(2) ?? "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      ))}
      {/* The latest ten stand above; every term's are on a page of their own. */}
      <Button asChild variant="secondary">
        <Link href={role === "HOD" ? "/hod/feedback" : "/faculty/feedback"}>{t(role === "HOD" ? "surveyDesk.feedbackHead" : "surveyDesk.feedbackAll")}</Link>
      </Button>
      <section id="surveys" className="scroll-mt-20 space-y-3">
        <h2 className="text-lg font-semibold">{t("iqac.surveysForYou")}</h2>
        <SurveyForms t={t} surveys={voice.surveys} back={back} locale={locale} />
      </section>
    </div>
  );
}
