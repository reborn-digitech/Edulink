import type { Metadata } from "next";
import Link from "next/link";
import { ChalkboardTeacherIcon, EyeIcon, BuildingsIcon } from "@phosphor-icons/react/ssr";
import { LESSON_GRADES } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { dutyPageContext } from "@/components/stream-records/duty-page";
import { teachingPracticeDesk } from "@/lib/teaching-practice";
import { db } from "@/lib/db";
import { formatDateKey, todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { cancelPracticePostingAction, lessonObservationAction, practicePostingAction, practiceSchoolAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("duties.teachingPractice.title") };
}

/**
 * TEACHING PRACTICE (an education college's, 5 Oct 2026): the practice
 * schools, each student teacher's postings with the lessons planned and
 * watched, and how many final-year student teachers have served their weeks
 * (TA-379, TA-475). The coordinator (the duty) and the
 * office keep schools and postings; the coordinator records what they watch;
 * the head reads. lib/teaching-practice.ts.
 */
export default async function TeachingPracticePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, moduleOn } = await dutyPageContext("PRACTICE_TEACHING_COORDINATOR", "ACADEMICS");
  const t = await getT();
  const locale = await getLocale();
  if (!moduleOn) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const [d, school] = await Promise.all([teachingPracticeDesk(ctx), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } })]);
  const today = todayKey(school.timezone);
  const day = (k: string) => formatDateKey(k, { dateStyle: "medium" }, locale);
  const judged = d.summary.studentsJudged ?? d.summary.students;
  const courses = d.summary.courses ?? [];
  // The postings a lesson can be set under: begun, and not cancelled.
  const begun = d.postings.filter((p) => !p.cancelled && p.from <= today);
  // One lesson's correction is open at a time (?lesson=…): its list names every posting, and that list under every lesson would make a page of tens of megabytes.
  const { lesson } = await searchParams;
  return (
    <div className="space-y-6">
      <PageHeader title={t("duties.teachingPractice.title")} description={t("duties.teachingPractice.introServed")} />
      {!d.offered ? <p className="rounded-[var(--radius-md)] border border-border bg-surface-muted px-3 py-2 text-sm text-fg-muted">{t("duties.teachingPractice.notOffered")}</p> : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t("streamRecords.statPracticeSchools")} value={d.summary.practiceSchools} />
        <StatTile label={t("streamRecords.statPostings")} value={d.summary.postings} />
        <StatTile label={t("streamRecords.statObserved")} value={`${d.summary.lessonsObserved} / ${d.summary.lessonsPlanned}`} />
        <StatTile label={t("streamRecords.statServedFinalYear")} value={`${d.summary.meetingMinimum} / ${judged}`} tone={d.summary.meetingMinimum < judged ? "warn" : "ok"} />
      </div>

      {courses.length > 0 ? (
        <Card>
          <CardHeader title={t("duties.teachingPractice.coursesTitle")} description={t("duties.teachingPractice.coursesBody")} />
          <CardBody>
            <ul className="divide-y divide-border text-sm">
              {courses.map((x) => (
                <li key={x.programmeId} className="space-y-1 py-2" data-course={x.programmeCode}>
                  <p className="font-medium text-fg">{`${x.programmeName} (${x.programmeCode})`}</p>
                  {x.minimumWeeks !== null ? (
                    <p className="text-fg-muted">
                      {t("duties.teachingPractice.courseWeeks", { meeting: x.meeting ?? 0, students: x.students, weeks: x.minimumWeeks })}
                      {x.fieldWorkWeeks ? ` ${t("duties.teachingPractice.courseFieldWork", { weeks: x.fieldWorkWeeks })}` : null}
                    </p>
                  ) : x.lessonsInSchools !== null && x.lessonsInCoaching !== null ? (
                    <>
                      <p className="text-fg-muted">{t("duties.teachingPractice.courseLessons", { total: x.lessonsInSchools + x.lessonsInCoaching, schools: x.lessonsInSchools, coaching: x.lessonsInCoaching })}</p>
                      <p className="text-fg-muted">{t("duties.teachingPractice.courseLessonsRecorded", { list: d.summary.perStudent.filter((s) => s.programmeId === x.programmeId).map((s) => `${s.name} ${s.lessonsOnRecord ?? 0}`).join(", ") })}</p>
                    </>
                  ) : (
                    <p className="text-fg-muted">{t("duties.teachingPractice.courseNotKnown", { students: x.students })}</p>
                  )}
                  {x.source ? <p className="text-xs text-fg-muted">{t("duties.teachingPractice.courseSource", { source: x.source })}</p> : null}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader icon={<BuildingsIcon weight="duotone" className="size-5" />} title={t("duties.teachingPractice.schoolsTitle")} description={t("duties.teachingPractice.schoolsBody")} />
        <CardBody className="space-y-4">
          {d.schools.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("duties.teachingPractice.noSchools")}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.schools.map((s) => (
                <li key={s.id} className="py-2">
                  <span className="font-medium text-fg">{s.name}</span>
                  <span className="text-fg-muted"> · {[s.udise ? t("duties.teachingPractice.udiseLine", { udise: s.udise }) : null, s.contact || null, t("duties.teachingPractice.postingsN", { count: s.postings })].filter(Boolean).join(" · ")}</span>
                  {d.canManage ? (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2 text-accent-strong" aria-label={[t("duties.teachingPractice.correct"), s.name].join(": ")}>{t("duties.teachingPractice.correct")}</summary>
                      <ActionForm action={practiceSchoolAction} className="grid gap-3 pb-2 sm:grid-cols-3">
                        <input type="hidden" name="id" value={s.id} />
                        <TextField name="name" label={t("duties.teachingPractice.fieldSchool")} required minLength={2} maxLength={160} defaultValue={s.name} />
                        <TextField name="udise" label={t("duties.teachingPractice.fieldUdise")} inputMode="numeric" pattern="\d{11}" maxLength={11} hint={t("duties.teachingPractice.udiseHint")} defaultValue={s.udise ?? ""} />
                        <TextField name="contact" label={t("duties.teachingPractice.fieldContact")} maxLength={200} defaultValue={s.contact} />
                        <div className="sm:col-span-3">
                          <Button type="submit" size="sm" variant="secondary">{t("duties.teachingPractice.saveCorrection")}</Button>
                        </div>
                      </ActionForm>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {d.canManage ? (
            <ActionForm id="practice-school-form" action={practiceSchoolAction} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
              <TextField name="name" label={t("duties.teachingPractice.fieldSchool")} required minLength={2} maxLength={160} />
              <TextField name="udise" label={t("duties.teachingPractice.fieldUdise")} inputMode="numeric" pattern="\d{11}" maxLength={11} hint={t("duties.teachingPractice.udiseHint")} />
              <TextField name="contact" label={t("duties.teachingPractice.fieldContact")} maxLength={200} />
              <div className="sm:col-span-3">
                <Button type="submit" variant="secondary">{t("duties.teachingPractice.addSchool")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<ChalkboardTeacherIcon weight="duotone" className="size-5" />} title={t("duties.teachingPractice.postingsTitle")} description={t("duties.teachingPractice.postingsBody")} />
        <CardBody className="space-y-4">
          {d.postings.length === 0 ? (
            <EmptyState
              className="border-0 bg-transparent py-4"
              title={t("duties.teachingPractice.noPostings")}
              description={t(d.canManage ? "duties.teachingPractice.noPostingsBody" : "duties.teachingPractice.noPostingsRead")}
              action={
                // The way on (5 Oct 2026, the UX pass): to the posting form, or first to a practice school.
                d.canManage ? (
                  <Button asChild size="sm" variant="secondary">
                    <a href={d.schools.length > 0 && d.students.length > 0 ? "#posting-form" : "#practice-school-form"}>{t(d.schools.length > 0 && d.students.length > 0 ? "duties.teachingPractice.addPosting" : "duties.teachingPractice.addSchool")}</a>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {d.postings.map((p) => (
                <li key={p.id} className="space-y-2 py-3" data-posting={p.id}>
                  <p className="text-sm text-fg">
                    <span className="font-semibold">{p.studentName}</span> · {p.practiceSchoolName} · {p.cancelled ? t("duties.teachingPractice.cancelledSpan", { from: day(p.from), to: day(p.to) }) : t("duties.teachingPractice.spanLine", { from: day(p.from), to: day(p.to), weeks: p.weeks, planned: p.lessonsPlanned, observed: p.observations.length })}
                  </p>
                  {p.cancelled ? (
                    <p className="flex flex-wrap items-center gap-1.5 text-sm text-fg-muted">
                      <Badge tone="warn">{t("duties.teachingPractice.cancelled")}</Badge>
                      {t("duties.teachingPractice.cancelledLine", { day: day(p.cancelled.on), name: p.cancelled.byName, reason: p.cancelled.reason })}
                    </p>
                  ) : null}
                  {p.observations.length > 0 ? (
                    <ul className="text-sm text-fg-muted">
                      {p.observations.map((o) => (
                        <li key={o.id} id={`lesson-${o.id}`} className="flex flex-wrap items-center gap-1.5">
                          <EyeIcon className="size-4" aria-hidden="true" />
                          {t("duties.teachingPractice.observationLine", { day: day(o.at), observer: o.observerName })}
                          <Badge tone="info">{t("duties.teachingPractice.gradeN", { grade: o.grade })}</Badge>
                          {o.note ? <span>— {o.note}</span> : null}
                          {d.canObserve && begun.length > 0 ? (
                            lesson === o.id ? (
                              <ActionForm action={lessonObservationAction} className="flex basis-full flex-wrap items-end gap-2 pb-2">
                                <input type="hidden" name="id" value={o.id} />
                                <SelectField name="postingId" label={t("duties.teachingPractice.fieldPosting")} required defaultValue={p.cancelled ? "" : p.id} className="max-w-sm">
                                  {/* A cancelled posting is not in the list: nobody is picked, or the lesson would go to the first student by itself. */}
                                  {p.cancelled ? <option value="">{t("quizJobs.choose")}</option> : null}
                                  {begun.map((x) => (
                                    <option key={x.id} value={x.id}>{`${x.studentName} · ${x.practiceSchoolName} · ${day(x.from)} – ${day(x.to)}`}</option>
                                  ))}
                                </SelectField>
                                <DateField name="at" label={t("duties.teachingPractice.fieldLessonDay")} required defaultValue={o.at} max={today} className="w-44" />
                                <SelectField name="grade" label={t("duties.teachingPractice.fieldGrade")} required defaultValue={o.grade} className="w-28">
                                  {LESSON_GRADES.map((g) => (
                                    <option key={g} value={g}>{g}</option>
                                  ))}
                                </SelectField>
                                <TextField name="note" label={t("duties.teachingPractice.fieldNote")} maxLength={1000} defaultValue={o.note} className="basis-full" />
                                <Button type="submit" size="sm" variant="secondary">{t("duties.teachingPractice.saveCorrection")}</Button>
                                <Button asChild size="sm" variant="ghost">
                                  <Link href={`/duties/teaching-practice#lesson-${o.id}`}>{t("common.cancel")}</Link>
                                </Button>
                              </ActionForm>
                            ) : (
                              <Link href={`/duties/teaching-practice?lesson=${o.id}#lesson-${o.id}`} className="inline-flex min-h-11 items-center text-accent-strong" aria-label={[t("duties.teachingPractice.correct"), `${p.studentName}, ${day(o.at)}`].join(": ")}>{t("duties.teachingPractice.correct")}</Link>
                            )
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {d.canObserve && !p.cancelled && p.from <= today ? (
                    <ActionForm action={lessonObservationAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="postingId" value={p.id} />
                      <DateField name="at" label={t("duties.teachingPractice.fieldLessonDay")} required defaultValue={today < p.to ? today : p.to} min={p.from} max={today < p.to ? today : p.to} className="w-44" />
                      <SelectField name="grade" label={t("duties.teachingPractice.fieldGrade")} required defaultValue="B" className="w-28">
                        {LESSON_GRADES.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </SelectField>
                      <TextField name="note" label={t("duties.teachingPractice.fieldNote")} maxLength={1000} className="min-w-0 max-w-sm flex-1 basis-56" />
                      <Button type="submit" size="sm" variant="secondary">{t("duties.teachingPractice.observe")}</Button>
                    </ActionForm>
                  ) : null}
                  {d.canManage && !p.cancelled ? (
                    <details className="text-sm" data-correct-posting={p.id}>
                      <summary className="min-h-11 cursor-pointer py-2 text-accent-strong" aria-label={[t("duties.teachingPractice.correctOrCancel"), p.studentName].join(": ")}>{t("duties.teachingPractice.correctOrCancel")}</summary>
                      <ActionForm action={practicePostingAction} className="grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="studentMembershipId" value={p.studentMembershipId} />
                        <SelectField name="practiceSchoolId" label={t("duties.teachingPractice.fieldSchool")} required defaultValue={p.practiceSchoolId} className="sm:col-span-3">
                          {d.schools.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </SelectField>
                        <DateField name="from" label={t("duties.teachingPractice.fieldFrom")} required defaultValue={p.from} />
                        <DateField name="to" label={t("duties.teachingPractice.fieldTo")} required defaultValue={p.to} />
                        <TextField name="lessonsPlanned" type="number" min={0} max={400} label={t("duties.teachingPractice.fieldPlanned")} defaultValue={String(p.lessonsPlanned)} />
                        <div className="sm:col-span-3">
                          <Button type="submit" size="sm" variant="secondary">{t("duties.teachingPractice.saveCorrection")}</Button>
                        </div>
                      </ActionForm>
                      <ActionForm action={cancelPracticePostingAction} className="mt-4 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="postingId" value={p.id} />
                        <p className="basis-full text-fg-muted">{t("duties.teachingPractice.cancelBody")}</p>
                        <TextField name="reason" label={t("duties.teachingPractice.fieldReason")} required minLength={3} maxLength={400} className="min-w-0 max-w-sm flex-1 basis-56" />
                        <Button type="submit" size="sm" variant="secondary">{t("duties.teachingPractice.cancelPosting")}</Button>
                      </ActionForm>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {d.canManage && d.schools.length > 0 && d.students.length > 0 ? (
            <ActionForm id="posting-form" action={practicePostingAction} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-6">
              <SelectField name="studentMembershipId" label={t("duties.teachingPractice.fieldStudent")} required className="lg:col-span-3">
                {d.students.map((s) => (
                  <option key={s.membershipId} value={s.membershipId}>{`${s.name} (${s.programmeCode})`}</option>
                ))}
              </SelectField>
              <SelectField name="practiceSchoolId" label={t("duties.teachingPractice.fieldSchool")} required className="lg:col-span-3">
                {d.schools.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </SelectField>
              <DateField name="from" label={t("duties.teachingPractice.fieldFrom")} required defaultValue={today} className="lg:col-span-2" />
              <DateField name="to" label={t("duties.teachingPractice.fieldTo")} required defaultValue={today} className="lg:col-span-2" />
              <TextField name="lessonsPlanned" type="number" min={0} max={400} label={t("duties.teachingPractice.fieldPlanned")} defaultValue="20" className="lg:col-span-2" />
              <div className="sm:col-span-2 lg:col-span-6">
                <Button type="submit">{t("duties.teachingPractice.addPosting")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
