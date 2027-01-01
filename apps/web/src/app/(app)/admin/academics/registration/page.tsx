import type { Metadata } from "next";
import Link from "next/link";
import { ArrowCounterClockwiseIcon, ClockCounterClockwiseIcon, ListPlusIcon } from "@phosphor-icons/react/ssr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { ModuleOff } from "@/components/module-off";
import { OfficeTop } from "@/components/academics/parts";
import { filterParams, seatFilterOf, StudentFinder } from "@/components/academics/student-finder";
import { againText, AttendAgainCard } from "@/components/academics/attend-again";
import { NotRegisteredCard } from "@/components/academics/not-registered";
import { OutsideHeads } from "@/components/academics/outside-heads";
import { RegistrationForm } from "@/components/academics/registration-form";
import { academicsSettings, academicsStructure, listSeats } from "@/lib/academics";
import { outsideCourses } from "@/lib/academics-credits";
import { ATTEND_AGAIN_PAGE, attendAgainList, listLateRegistrations, notRegistered, registrationView } from "@/lib/academics-registration";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import { academicsGate, one, type SearchParams } from "../shared";
import { askLateAction, decideLateAction, registerOnBehalfAction, withdrawOnBehalfAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.tabRegistration") };
}

const STATUS_TONE = { ASKED: "warn", APPROVED: "ok", REFUSED: "danger" } as const;

const AGAIN_KEY = { NOT_TAUGHT: "academics.againListNotTaught", TAUGHT: "academics.againListTaught", REGISTERED: "academics.againListRegistered" } as const;

/** Who has classes to attend again, by name, a page at a time; the office goes from a row to that student's registration above. */
function AttendAgainListCard({ t, list, canEdit }: { t: Translate; list: Awaited<ReturnType<typeof attendAgainList>>; canEdit: boolean }) {
  const from = (list.page - 1) * ATTEND_AGAIN_PAGE + 1;
  const to = from + list.items.length - 1;
  const pages = Math.ceil(list.total / ATTEND_AGAIN_PAGE);
  return (
    <Card id="again" className="scroll-mt-24">
      <CardHeader icon={<ArrowCounterClockwiseIcon weight="duotone" className="size-5" />} title={t("academics.againListTitle")} description={t("academics.againListBody")} />
      <CardBody>
        {list.items.length === 0 ? (
          <EmptyState className="border-0 bg-transparent py-4" title={t("academics.againListNone")} description={t("academics.againListNoneBody")} />
        ) : (
          <ul className="divide-y divide-border text-sm">
            {list.items.map((a) => (
              <li key={`${a.studentMembershipId}-${a.courseId}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-medium text-fg">{a.studentName}</span>
                  {a.studentCode ? <span className="text-fg-muted"> · {a.studentCode}</span> : null}
                  <span className="block text-fg-muted">{againText(t, a)}</span>
                  {a.thisTerm ? <span className="block text-fg-muted">{t(AGAIN_KEY[a.thisTerm])}</span> : null}
                </span>
                {canEdit && a.thisTerm === "TAUGHT" ? (
                  <Link href={`/admin/academics/registration?student=${a.studentMembershipId}`} className="inline-flex min-h-11 items-center text-accent-strong underline-offset-4 hover:underline">
                    {t("academics.againListRegister", { name: a.studentName })}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <Pager page={list.page} pages={pages} from={from} to={to} total={list.total} hrefFor={(page) => `/admin/academics/registration?again=${page}#again`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: list.total }), pageOf: t("people.pageOf", { page: list.page, pages }) }} className="mt-4" />
      </CardBody>
    </Card>
  );
}

/**
 * Registration on a student's behalf, who has not registered, who has classes to attend again, and late registrations: the office asks, the
 * principal decides. The exam cell reads the second alone.
 */
export default async function RegistrationAdminPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit } = await academicsGate("EXAM_CONTROLLER");
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const student = one(params.student);
  const asked = Number(one(params.again));
  const again = await attendAgainList(ctx, { page: Number.isInteger(asked) && asked > 0 ? asked : 1 });
  if (ctx.role === "EXAM_CONTROLLER") {
    return (
      <div className="space-y-6">
        <PageHeader title={t("academics.tabRegistration")} back={{ href: "/exam-cell", label: t("examCell.title") }} />
        <AttendAgainListCard t={t} list={again} canEdit={false} />
      </div>
    );
  }
  const s = await academicsStructure(ctx);
  const filter = seatFilterOf(params, s.divisions);
  const [late, seats, settings, own] = await Promise.all([listLateRegistrations(ctx), listSeats(ctx, filter), academicsSettings(ctx.schoolId), canEdit && student ? listSeats(ctx, { studentMembershipId: student }) : null]);
  // The student chosen is in the choice, also where the list found holds others.
  const offered = [...(own?.seats ?? []).filter((x) => !seats.seats.some((r) => r.studentMembershipId === x.studentMembershipId)), ...seats.seats];
  const pageAsked = Number(one(params.missing));
  const missingProgramme = s.programmes.find((p) => p.id === one(params.missingProgramme))?.id;
  const [view, outside, missing] = await Promise.all([
    canEdit && student ? registrationView(ctx, { studentMembershipId: student }) : null,
    canEdit && student ? outsideCourses(ctx, student) : null,
    notRegistered(ctx, { programmeId: missingProgramme, page: Number.isInteger(pageAsked) && pageAsked > 0 ? pageAsked : 1 }),
  ]);
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="registration" params={params} />
      {canEdit ? (
        <Card>
          <CardBody className="space-y-2 pt-5">
            <StudentFinder t={t} path="/admin/academics/registration" filter={filter} seats={seats} programmes={s.programmes} divisions={s.divisions} />
            <p className="text-sm text-fg-muted">{t("academics.findFirst")}</p>
          </CardBody>
        </Card>
      ) : null}
      {canEdit ? (
        <Card>
          <CardHeader icon={<ListPlusIcon weight="duotone" className="size-5" />} title={t("academics.onBehalfTitle")} description={t("academics.onBehalfBody")} />
          <CardBody className="space-y-4">
            <form method="get" className="flex flex-wrap items-end gap-3">
              {Object.entries({ ...filterParams(filter), page: String(filter.page) }).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
              <SelectField key={offered.map((x) => x.studentMembershipId).join()} label={t("academics.colStudent")} name="student" defaultValue={student ?? ""}>
                {offered.map((x) => <option key={x.studentMembershipId} value={x.studentMembershipId}>{`${x.name} · ${x.programmeCode}`}</option>)}
              </SelectField>
              <Button type="submit" variant="secondary">{t("academics.show")}</Button>
            </form>
            <AttendAgainCard t={t} items={view?.attendAgain} />
            {view ? <RegistrationForm t={t} view={view} action={registerOnBehalfAction} withdraw={withdrawOnBehalfAction} office hidden={{ studentMembershipId: view.studentMembershipId }} /> : null}
            <OutsideHeads t={t} courses={outside} />
          </CardBody>
        </Card>
      ) : null}
      <NotRegisteredCard t={t} list={missing} programmes={s.programmes} programmeId={missingProgramme} canEdit={canEdit} />
      {/* A college that bars the whole form has nobody here, and is told nothing of it. */}
      {settings.shortageBars === "SUBJECT" || again.total > 0 ? <AttendAgainListCard t={t} list={again} canEdit={canEdit} /> : null}
      <Card>
        <CardHeader icon={<ClockCounterClockwiseIcon weight="duotone" className="size-5" />} title={t("academics.lateTitle")} description={t("academics.lateBody")} />
        <CardBody className="space-y-4">
          {late.items.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.lateNone")} description={t("academics.lateNoneBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {late.items.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium text-fg">{l.studentName}</span> <span className="text-fg-muted">· {l.termName} · {t("academics.openUntil", { until: isoToDisplayDate(l.openUntil) })} · {l.reason}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={STATUS_TONE[l.status]}>{t(l.status === "ASKED" ? "academics.lateASKED" : l.status === "APPROVED" ? "academics.lateAPPROVED" : "academics.lateREFUSED")}</Badge>
                    {late.canDecide && l.status === "ASKED" ? (
                      <>
                        <form action={decideLateAction}>
                          <input type="hidden" name="id" value={l.id} />
                          <input type="hidden" name="approve" value="1" />
                          <Button type="submit" size="sm">{t("academics.approve")}</Button>
                        </form>
                        <form action={decideLateAction}>
                          <input type="hidden" name="id" value={l.id} />
                          <input type="hidden" name="approve" value="0" />
                          <Button type="submit" size="sm" variant="ghost">{t("academics.refuse")}</Button>
                        </form>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canEdit && s.terms.length && offered.length ? (
            <form action={askLateAction} className="grid gap-3 sm:grid-cols-4">
              <SelectField label={t("academics.colStudent")} name="studentMembershipId" required defaultValue={student}>
                {offered.map((x) => <option key={x.studentMembershipId} value={x.studentMembershipId}>{`${x.name} · ${x.programmeCode}`}</option>)}
              </SelectField>
              <SelectField label={t("academics.fieldTerm")} name="termId" required>
                {s.terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
              </SelectField>
              <DateField label={t("academics.fieldOpenUntil")} name="openUntil" required />
              <TextField label={t("academics.fieldReason")} name="reason" required minLength={4} maxLength={400} />
              <div>
                <Button type="submit">{t("academics.askLate")}</Button>
              </div>
            </form>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
