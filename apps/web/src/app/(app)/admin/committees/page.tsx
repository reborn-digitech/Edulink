import type { Metadata } from "next";
import Link from "next/link";
import { COMMITTEE_KINDS, COMMITTEE_STAFF_ROLES } from "@edulink/contracts";
import { requireRole, requireUser } from "@/lib/tenancy";
import { committeeSeatsOf } from "@/lib/committee-members";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listCommittees, memberChoices } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash, day, keyed } from "@/components/iqac/parts";
import { CommitteeMembers, isWorking } from "@/components/iqac/committee-members";
import { addMeetingAction, changeCommitteeAction, changeMeetingAction, removeCommitteeAction, removeMeetingAction, saveCommitteeAction } from "../../iqac/actions";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.committeesTitle"), robots: { index: false, follow: false } };
}

async function reader() {
  const ctx = await requireUser();
  const seated = ctx.schoolId && ctx.membershipId && (COMMITTEE_STAFF_ROLES as readonly string[]).includes(ctx.role ?? "") && (await committeeSeatsOf({ schoolId: ctx.schoolId, membershipId: ctx.membershipId })).length > 0;
  return seated ? ctx : requireRole("ADMIN", "PRINCIPAL");
}


/**
 * The committees and their minutes (module IQAC, 4 Oct 2026): the grievance
 * committee, the anti-ragging committee, the ICC, the CDC, the governing
 * body, the IQAC and the rest, with members and every meeting's minutes. The
 * office keeps them; the principal reads; the IQAC cites them. A sitting
 * member of the internal or the anti-ragging committee, of any staff role,
 * finds that committee here and writes its minutes (24 Dec 2026).
 */
export default async function CommitteesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await reader();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  const { ok, error } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.committeesTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const c = await listCommittees(ctx);
  const office = ctx.role === "ADMIN" || ctx.role === "PRINCIPAL";
  const choices = c.canEdit && c.items.some(isWorking) ? await memberChoices(ctx) : null;
  const back = "/admin/committees";
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("iqac.committeesTitle")}
        description={t("iqac.committeesIntro")}
        actions={
          office ? (
            <Button asChild variant="secondary">
              <Link href="/iqac/grievances">{t("iqac.navGrievances")}</Link>
            </Button>
          ) : undefined
        }
      />
      <IqacFlash ok={ok} error={error} />
      {c.canEdit ? (
        <Card>
          <CardHeader title={t("iqac.newCommitteeTitle")} />
          <CardBody>
            <ActionForm action={saveCommitteeAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="back" value={back} />
              <SelectField name="kind" label={t("iqac.committeeKindField")} defaultValue="GRIEVANCE">
                {COMMITTEE_KINDS.filter((k) => k !== "STUDENT_COUNCIL").map((k) => (
                  <option key={k} value={k}>
                    {tt("iqac.committeeKind." + k)}
                  </option>
                ))}
              </SelectField>
              <TextField name="name" required minLength={3} maxLength={200} label={t("iqac.committeeName")} />
              <TextAreaField name="members" label={t("iqac.membersField")} hint={t("iqac.membersOneByOne")} className="sm:col-span-2" />
              <div className="sm:col-span-2">
                <Button type="submit">{t("iqac.saveCommittee")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {c.items.length === 0 ? (
        <EmptyState title={t("iqac.noCommittees")} />
      ) : (
        c.items.map((x) => (
          <Card key={x.id}>
            <CardHeader title={x.name} description={[tt("iqac.committeeKind." + x.kind), " · ", t("iqac.membersCount", { n: x.members.length })].join("")} />
            <CardBody className="space-y-4 text-sm">
              {isWorking(x) ? (
                <CommitteeMembers c={x} role={ctx.role ?? ""} choices={choices} t={t} locale={locale} />
              ) : (
                <ul className="list-disc pl-5">
                  {x.members.map((m, i) => (
                    <li key={i}>{m.role ? `${m.name} (${m.role})` : m.name}</li>
                  ))}
                </ul>
              )}
              {/* The student council is kept on its own page (council-notices.ts), so it is not changed here. */}
              {c.canEdit && x.kind !== "STUDENT_COUNCIL" ? (
                <details>
                  <summary className="cursor-pointer text-accent-strong">{t("iqac.changeCommittee")}</summary>
                  <div className="space-y-3 pt-3">
                    <ActionForm action={changeCommitteeAction} className="space-y-3">
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="committeeId" value={x.id} />
                      <TextField name="name" required minLength={3} maxLength={200} label={t("iqac.committeeName")} defaultValue={x.name} />
                      {isWorking(x) ? null : <TextAreaField name="members" required label={t("iqac.membersField")} defaultValue={x.members.map((m) => (m.role ? `${m.name}, ${m.role}` : m.name)).join("\n")} />}
                      <Button type="submit" size="sm">
                        {t("iqac.saveChanges")}
                      </Button>
                    </ActionForm>
                    <ActionForm action={removeCommitteeAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="committeeId" value={x.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.removeCommitteeAsk", { name: x.name })}>
                        {t("iqac.removeCommittee")}
                      </ConfirmSubmit>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
              <div>
                <p className="font-medium">{t("iqac.meetingsTitle")}</p>
                {x.minutesShut ? <p className="text-fg-muted">{t("iqac.minutesShut")}</p> : null}
                {x.meetings.length === 0 ? (
                  <p className="text-fg-muted">{t("iqac.noMeetings")}</p>
                ) : (
                  <ul className="space-y-1">
                    {x.meetings.map((m) => (
                      <li key={m.id}>
                        {day(m.at, locale)}
                        {m.actionTaken ? ` · ${m.actionTaken}` : ""}
                        {m.minutesFileId ? (
                          <>
                            {" · "}
                            <a className="text-accent-strong underline" href={`/api/files/${m.minutesFileId}`} target="_blank" rel="noreferrer">
                              {t("iqac.minutesLink")}
                            </a>
                          </>
                        ) : null}
                        {x.canMinute ? (
                          <details>
                            <summary className="cursor-pointer text-accent-strong">{t("iqac.changeMeeting")}</summary>
                            <div className="space-y-3 py-3">
                              <ActionForm action={changeMeetingAction} className="grid gap-3 sm:grid-cols-3">
                                <input type="hidden" name="back" value={back} />
                                <input type="hidden" name="committeeId" value={x.id} />
                                <input type="hidden" name="meetingId" value={m.id} />
                                <DateField name="at" required label={t("iqac.dateField")} defaultValue={m.at} />
                                <TextField name="file" type="file" label={t("iqac.minutesFile")} hint={m.minutesFileId ? t(isWorking(x) ? "iqac.replaceMinutes" : "iqac.keepMinutes") : undefined} accept="application/pdf,image/*" />
                                <TextAreaField name="actionTaken" label={t("iqac.actionTakenField")} defaultValue={m.actionTaken} className="sm:col-span-3" />
                                <div className="sm:col-span-3">
                                  {/* The replaced minutes of these two are deleted for good (iqac.ts changeMeeting), so it asks as the removal does. */}
                                  {isWorking(x) && m.minutesFileId ? (
                                    <ConfirmSubmit size="sm" whenFile="file" confirm={t("iqac.replaceMinutesAsk", { date: day(m.at, locale) })}>
                                      {t("iqac.saveChanges")}
                                    </ConfirmSubmit>
                                  ) : (
                                    <Button type="submit" size="sm">
                                      {t("iqac.saveChanges")}
                                    </Button>
                                  )}
                                </div>
                              </ActionForm>
                              <ActionForm action={removeMeetingAction}>
                                <input type="hidden" name="back" value={back} />
                                <input type="hidden" name="committeeId" value={x.id} />
                                <input type="hidden" name="meetingId" value={m.id} />
                                <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.removeMeetingAsk", { date: day(m.at, locale) })}>
                                  {t("iqac.removeMeeting")}
                                </ConfirmSubmit>
                              </ActionForm>
                            </div>
                          </details>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {x.canMinute ? (
                <ActionForm action={addMeetingAction} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3">
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="committeeId" value={x.id} />
                  <DateField name="at" required label={t("iqac.dateField")} />
                  <TextField name="file" type="file" label={t("iqac.minutesFile")} accept="application/pdf,image/*" />
                  <TextAreaField name="actionTaken" label={t("iqac.actionTakenField")} className="sm:col-span-3" />
                  <div className="sm:col-span-3">
                    <Button type="submit" size="sm">
                      {t("iqac.addMeeting")}
                    </Button>
                  </div>
                </ActionForm>
              ) : null}
            </CardBody>
          </Card>
        ))
      )}
    </div>
  );
}
