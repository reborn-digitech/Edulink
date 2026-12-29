import Link from "next/link";
import { HandHeartIcon, TentIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import { academicYearWindow, activityYearQuerySchema, type CorpsCode } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { TableScroll } from "@/components/ui/table-scroll";
import { ModuleOff } from "@/components/module-off";
import { NUM, TD, TH } from "@/components/module-flash";
import { RecordsFlash } from "@/components/stream-records/flash";
import { dutyPageContext } from "@/components/stream-records/duty-page";
import { corpsDesk } from "@/lib/corps";
import { db } from "@/lib/db";
import { formatDateKey, todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { ActivityMore, ActivityMoreFields, closedWords, daysLine } from "@/components/iqac/activity-form";
import { changeCorpsActivityAction, corpsActivityAction, enrolCorpsAction, leaveCorpsAction, removeCorpsActivityAction } from "@/app/(app)/duties/actions";

type Params = Record<string, string | string[] | undefined>;

/**
 * THE NSS OR NCC OFFICER'S DESK (5 Oct 2026), one page for both units: the
 * enrolled students with this year's hours against the NSS Manual's 120, the
 * year's activities and camps, and the officer's forms — enrol, a student
 * leaving, an activity with its hours and who took part (enrolled students
 * only), new or put right. A year that is over is chosen above the lists, with
 * the students of that year; enrolling and leaving are of today alone. The
 * office writes too; the head reads. lib/corps.ts.
 */
export async function CorpsPage({ corps, searchParams }: { corps: CorpsCode; searchParams: Promise<Params> }) {
  const { ctx, moduleOn } = await dutyPageContext(corps === "NSS" ? "NSS_OFFICER" : "NCC_OFFICER", "IQAC");
  const t = await getT();
  const locale = await getLocale();
  if (!moduleOn) return <ModuleOff page module="IQAC" t={t} college />;
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const asked = activityYearQuerySchema.safeParse({ year: one(params.year) }).data?.year;
  const [d, school] = await Promise.all([corpsDesk(ctx, corps, asked).catch((e) => (asked === undefined ? Promise.reject(e) : corpsDesk(ctx, corps))), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } })]);
  const today = todayKey(school.timezone);
  const k = corps === "NSS" ? "nss" : "ncc";
  const enrolledIds = new Set(d.enrolled.map((e) => e.studentMembershipId));
  const notEnrolled = d.students.filter((s) => !enrolledIds.has(s.membershipId));
  const left = d.left ?? [];
  // Who left this year may be named on an activity they went to before it: offered, and not ticked.
  const leftThisYear = left.filter((e) => e.leftOn >= academicYearWindow(d.year).from);
  const now = d.current !== false;
  const yearLabel = `${d.year}-${String((d.year + 1) % 100).padStart(2, "0")}`;
  const names = new Map([...d.enrolled, ...left].map((e) => [e.studentMembershipId, e.name]));
  const mine = d.canEdit ? d.activities.find((a) => a.id === one(params.activity) && a.hours > 0 && !a.closedBy) : undefined;
  // Whoever was named already is offered first and ticked, wherever they are now.
  const offered = mine ? [...new Set([...(mine.participantIds ?? []), ...d.enrolled.map((e) => e.studentMembershipId), ...leftThisYear.map((e) => e.studentMembershipId)])] : [];
  return (
    <div className="space-y-6">
      <PageHeader title={t(`duties.corps.${k}Title`)} description={t(`duties.corps.${k}Intro`, { hours: d.hoursPerYear })} />
      <RecordsFlash t={t} params={params} />
      {(d.years?.length ?? 0) > 1 ? (
        <form method="get" className="flex flex-wrap items-end gap-2">
          <SelectField name="year" label={t("duties.corps.yearField")} defaultValue={String(d.year)}>
            {d.years!.map((y) => (
              <option key={y} value={y}>
                {`${y}-${String((y + 1) % 100).padStart(2, "0")}`}
              </option>
            ))}
          </SelectField>
          <Button type="submit" variant="secondary">{t("duties.corps.showYear")}</Button>
        </form>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t(now ? "duties.corps.statEnrolled" : "duties.corps.statEnrolledPast")} value={d.enrolled.length} />
        <StatTile label={t(now ? "duties.corps.statActivities" : "duties.corps.statActivitiesPast")} value={d.summary.activities} />
        <StatTile label={t(now ? "duties.corps.statHours" : "duties.corps.statHoursPast")} value={d.summary.hours} />
        <StatTile label={t("duties.corps.statCamps")} value={d.summary.camps} />
      </div>

      <Card>
        <CardHeader icon={<UsersThreeIcon weight="duotone" className="size-5" />} title={t("duties.corps.enrolledTitle")} description={now ? t("duties.corps.enrolledBody", { hours: d.hoursPerYear }) : t("duties.corps.enrolledBodyPast", { hours: d.hoursPerYear, year: yearLabel })} />
        <CardBody className="space-y-4">
          {d.enrolled.length === 0 ? (
            <EmptyState
              className="border-0 bg-transparent py-4"
              title={t("duties.corps.noneEnrolled")}
              description={now ? t(d.canEdit ? "duties.corps.noneEnrolledBody" : "duties.corps.noneEnrolledRead") : t("duties.corps.noneEnrolledPast", { year: yearLabel })}
              action={
                now && d.canEdit && notEnrolled.length > 0 ? (
                  <Button asChild size="sm" variant="secondary">
                    <a href="#enrol-form">{t("duties.corps.enrol")}</a>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <TableScroll label={t("duties.corps.enrolledTitle")}>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={TH}>{t("streamRecords.colStudent")}</th>
                    <th className={TH}>{t("duties.corps.colUnit")}</th>
                    <th className={TH}>{t("duties.corps.colSince")}</th>
                    <th className={`${TH} text-right`}>{t("duties.corps.colHours")}</th>
                    {now && d.canEdit ? <th className={TH}><span className="sr-only">{t("duties.corps.leave")}</span></th> : null}
                  </tr>
                </thead>
                <tbody>
                  {d.enrolled.map((e) => (
                    <tr key={e.studentMembershipId}>
                      <td className={TD}>{e.name}</td>
                      <td className={TD}>{e.unit || "—"}</td>
                      <td className={TD}>{formatDateKey(e.enrolledOn, { dateStyle: "medium" }, locale)}</td>
                      <td className={NUM}>
                        {e.hours} {e.hours >= d.hoursPerYear ? <Badge tone="ok">{t("duties.corps.metHours")}</Badge> : null}
                      </td>
                      {now && d.canEdit ? (
                        <td className={TD}>
                          <form action={leaveCorpsAction}>
                            <input type="hidden" name="corps" value={corps} />
                            <input type="hidden" name="studentMembershipId" value={e.studentMembershipId} />
                            <input type="hidden" name="on" value={today} />
                            <Button type="submit" size="sm" variant="ghost">{t("duties.corps.leave")}</Button>
                          </form>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {left.length > 0 ? (
            <details>
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-accent-strong">{t("duties.corps.leftTitle", { count: left.length })}</summary>
              <ul className="divide-y divide-border text-sm">
                {left.map((e) => (
                  <li key={e.studentMembershipId} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="font-medium text-fg">{e.name}</span>
                    <span className="text-fg-muted">{[e.unit, t("duties.corps.leftOn", { day: formatDateKey(e.leftOn, { dateStyle: "medium" }, locale) })].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {now && d.canEdit && notEnrolled.length > 0 ? (
            <ActionForm id="enrol-form" action={enrolCorpsAction} className="space-y-3 border-t border-border pt-4">
              <input type="hidden" name="corps" value={corps} />
              <details>
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-accent-strong">{t("duties.corps.chooseToEnrol", { count: notEnrolled.length })}</summary>
                <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {notEnrolled.map((s) => (
                    <li key={s.membershipId}>
                      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
                        <input type="checkbox" name="student" value={s.membershipId} className="size-4 accent-[var(--accent)]" />
                        {s.name}
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
              <div className="flex flex-wrap items-end gap-3">
                <TextField name="unit" label={t("duties.corps.fieldUnit")} maxLength={80} className="w-56" />
                <DateField name="enrolledOn" label={t("duties.corps.fieldJoinedOn")} max={today} />
                <Button type="submit" variant="secondary">{t("duties.corps.enrol")}</Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<HandHeartIcon weight="duotone" className="size-5" />} title={t("duties.corps.activitiesTitle")} description={now ? t("duties.corps.activitiesBody") : t("duties.corps.activitiesBodyPast", { year: yearLabel })} />
        <CardBody className="space-y-4">
          {d.activities.length === 0 ? (
            <p className="text-sm text-fg-muted">{now ? t("duties.corps.noActivities") : t("duties.corps.noActivitiesPast", { year: yearLabel })}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.activities.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-medium text-fg">{a.title}</span>
                  <span className="text-fg-muted">{t("duties.corps.activityLine", { day: daysLine(t, a, locale), hours: a.hours, count: a.participants })}</span>
                  {a.camp ? (
                    <Badge tone="info">
                      <TentIcon className="mr-1 inline size-3.5" aria-hidden="true" />
                      {t("duties.corps.camp")}
                    </Badge>
                  ) : null}
                  {a.nationalDay ? <Badge>{t("duties.corps.nationalDay")}</Badge> : null}
                  {d.canEdit && a.closedBy ? <span className="text-fg-muted">{closedWords(t, a)}</span> : null}
                  {d.canEdit && a.hours > 0 && !a.closedBy ? (
                    <Button asChild size="sm" variant="ghost" className="ml-auto">
                      <Link href={`?${new URLSearchParams({ year: String(d.year), activity: a.id })}#activity-form`} aria-label={t("iqac.activityDetail.changeTitle", { title: a.title })}>
                        {t("iqac.activityDetail.change")}
                      </Link>
                    </Button>
                  ) : null}
                  {d.canEdit && a.hours > 0 && !a.closedBy ? (
                    <form action={removeCorpsActivityAction}>
                      <input type="hidden" name="corps" value={corps} />
                      <input type="hidden" name="year" value={d.year} />
                      <input type="hidden" name="activityId" value={a.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("duties.corps.removeActivityAsk", { title: a.title, day: formatDateKey(a.at, { dateStyle: "medium" }, locale) })}>
                        {t("iqac.removeResearch")}
                      </ConfirmSubmit>
                    </form>
                  ) : null}
                  <ActivityMore t={t} a={a} locale={locale} />
                </li>
              ))}
            </ul>
          )}
          {one(params.activity) && !mine ? <p role="status" className="text-sm text-fg">{closedWords(t, d.activities.find((a) => a.id === one(params.activity))) ?? t("iqac.activityDetail.notHere")}</p> : null}
          {d.canEdit && (mine || d.enrolled.length > 0) ? (
            <ActionForm key={mine?.version ?? "new"} id="activity-form" action={mine ? changeCorpsActivityAction : corpsActivityAction} className="scroll-mt-24 space-y-3 border-t border-border pt-4">
              <input type="hidden" name="corps" value={corps} />
              <input type="hidden" name="year" value={d.year} />
              {mine ? (
                <>
                  <h3 className="text-base font-semibold text-fg">{t("iqac.activityDetail.changeTitle", { title: mine.title })}</h3>
                  <input type="hidden" name="activityId" value={mine.id} />
                  <input type="hidden" name="version" value={mine.version} />
                </>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField name="title" label={t("duties.corps.fieldTitle")} required minLength={2} maxLength={160} defaultValue={mine?.title} />
                <DateField name="at" label={t("duties.corps.fieldDay")} required defaultValue={mine?.at ?? (now ? today : undefined)} max={today} hint={t("iqac.activityDetail.countedIn")} />
                <DateField name="endsOn" label={t("iqac.activityDetail.endsOnField")} defaultValue={mine?.endsOn ?? undefined} max={today} />
                <TextField name="hours" label={t("duties.corps.fieldHours")} required inputMode="decimal" defaultValue={mine ? String(mine.hours) : "4"} />
              </div>
              <CheckboxField name="camp" label={t("duties.corps.fieldCamp")} defaultChecked={mine?.camp} />
              <CheckboxField name="nationalDay" label={t("duties.corps.fieldNationalDay")} defaultChecked={mine?.nationalDay} />
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-fg">{t("duties.corps.fieldParticipants")}</legend>
                <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {offered.map((id) => (
                    <li key={id}>
                      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
                        <input type="checkbox" name="participant" value={id} defaultChecked={mine!.participantIds?.includes(id)} className="size-4 accent-[var(--accent)]" />
                        {names.get(id) ?? "—"}
                      </label>
                    </li>
                  ))}
                  {(mine ? [] : d.enrolled).map((e) => (
                    <li key={e.studentMembershipId}>
                      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
                        <input type="checkbox" name="participant" value={e.studentMembershipId} defaultChecked className="size-4 accent-[var(--accent)]" />
                        {e.name}
                      </label>
                    </li>
                  ))}
                  {(mine ? [] : leftThisYear).map((e) => (
                    <li key={e.studentMembershipId}>
                      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
                        <input type="checkbox" name="participant" value={e.studentMembershipId} className="size-4 accent-[var(--accent)]" />
                        {`${e.name} · ${t("duties.corps.leftOn", { day: formatDateKey(e.leftOn, { dateStyle: "medium" }, locale) })}`}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
              <ActivityMoreFields t={t} detail={mine?.detail} unit />
              <div className="flex flex-wrap gap-2">
                <Button type="submit">{t(mine ? "iqac.activityDetail.save" : "duties.corps.addActivity")}</Button>
                {mine ? (
                  <Button asChild variant="secondary">
                    <Link href={`?year=${d.year}`}>{t("iqac.activityDetail.close")}</Link>
                  </Button>
                ) : null}
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
