import type { Metadata } from "next";
import Link from "next/link";
import { GraduationCapIcon, ListPlusIcon, MedalIcon } from "@phosphor-icons/react/ssr";
import { besideDegree, RESEARCH_YEAR, trackExtraCredits, TRACK_KINDS, TRACK_STATES, type TrackRow } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { EmptyState } from "@/components/ui/states";
import { SelectField, TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { ModuleOff } from "@/components/module-off";
import { LINK } from "@/components/module-flash";
import { OfficeTop } from "@/components/academics/parts";
import { filterParams, seatFilterOf, StudentFinder } from "@/components/academics/student-finder";
import { TrackBadge, trackLine, trackTitle, TRACK_KIND_KEY } from "@/components/academics/tracks";
import { academicsStructure, listSeats } from "@/lib/academics";
import { listTracks, trackDesk, type TrackDesk } from "@/lib/academics-tracks";
import type { Translate } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import { academicsGate, one, type SearchParams } from "../shared";
import { saveTrackAction, trackCourseAction, trackStateAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.tracksTitle") };
}

const PAGE = "/admin/academics/tracks";

/** The minors, honours and research years of the college's students (ACAD-07): the office writes; the principal, a head for their departments, and the exam cell read. */
export default async function TracksPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit } = await academicsGate("HOD", "EXAM_CONTROLLER");
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const asked = Number(one(params.list));
  const status = TRACK_STATES.find((x) => x === one(params.status));
  const list = await listTracks(ctx, { status, page: Number.isInteger(asked) && asked > 0 ? asked : 1 });
  const from = (list.page - 1) * list.pageSize + 1;
  const to = from + list.items.length - 1;
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  return (
    <div className="space-y-6">
      {ctx.role === "ADMIN" || ctx.role === "PRINCIPAL" ? <OfficeTop t={t} current="students" params={params} /> : <PageHeader title={t("academics.tracksTitle")} back={ctx.role === "HOD" ? { href: "/hod", label: t("nav.hodHome") } : { href: "/exam-cell", label: t("examCell.title") }} />}
      {canEdit ? await Desk({ t, ctx, params }) : null}
      <Card>
        <CardHeader icon={<MedalIcon weight="duotone" className="size-5" />} title={t("academics.tracksList")} description={t("academics.tracksListBody")} />
        <CardBody className="space-y-4">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <SelectField key={status ?? ""} label={t("academics.fieldTrackState")} name="status" defaultValue={status ?? ""}>
              <option value="">{t("academics.trackStateAll")}</option>
              {TRACK_STATES.map((x) => <option key={x} value={x}>{t(`academics.track${x}`)}</option>)}
            </SelectField>
            <Button type="submit" variant="secondary">{t("academics.show")}</Button>
          </form>
          {list.items.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.tracksNone")} description={t(canEdit ? "academics.tracksNoneBody" : "academics.tracksNoneRead")} />
          ) : (
            <ul id="tracks" className="scroll-mt-24 divide-y divide-border text-sm" data-testid="tracks">
              {list.items.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="font-medium text-fg">{x.studentName}</span> <span className="text-fg-muted">{[x.studentCode, x.programmeCode, x.left ? t("academics.trackStudentLeft") : null, x.moved ? t("academics.trackStudentMoved") : null].filter(Boolean).join(" · ")}</span>
                    <span className="block text-fg">{trackTitle(t, x)}</span>
                    <span className="block text-fg-muted">{trackLine(t, x)}</span>
                    {x.guideLeft ? <span className="block text-warn">{t("academics.trackGuideLeft")}</span> : null}
                  </span>
                  <span className="flex items-center gap-3">
                    <TrackBadge t={t} status={x.status} />
                    {canEdit ? <Link href={`${PAGE}?student=${x.studentMembershipId}#student-tracks`} className={LINK} aria-label={t("academics.trackOpenOf", { name: x.studentName })}>{t("academics.trackOpen")}</Link> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pager page={list.page} pages={pages} from={from} to={to} total={list.total} hrefFor={(n) => `${PAGE}?${new URLSearchParams({ ...(status ? { status } : {}), list: String(n) })}#tracks`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: list.total }), pageOf: t("people.pageOf", { page: list.page, pages }) }} />
        </CardBody>
      </Card>
    </div>
  );
}

/** The office's own part: find a student, then their tracks, a new one, and the courses taken for each. */
async function Desk({ t, ctx, params }: { t: Translate; ctx: Parameters<typeof listTracks>[0]; params: Awaited<SearchParams> }) {
  const s = await academicsStructure(ctx);
  const filter = seatFilterOf(params, s.divisions);
  const student = one(params.student);
  const [seats, own] = await Promise.all([listSeats(ctx, filter), student ? listSeats(ctx, { studentMembershipId: student }) : null]);
  const offered = [...(own?.seats ?? []).filter((x) => !seats.seats.some((r) => r.studentMembershipId === x.studentMembershipId)), ...seats.seats];
  const seated = student !== undefined && /^c[a-z0-9]{20,}$/.test(student);
  const desk = seated ? await trackDesk(ctx, student).catch((e: { key?: string }) => (e.key === "academics.refuseTrackNoSeat" ? null : Promise.reject(e))) : null;
  return (
    <Card>
      <CardHeader icon={<ListPlusIcon weight="duotone" className="size-5" />} title={t("academics.tracksTitle")} description={t("academics.tracksBody")} />
      <CardBody className="space-y-5">
        <StudentFinder t={t} path={PAGE} filter={filter} seats={seats} programmes={s.programmes} divisions={s.divisions} />
        <form method="get" className="flex flex-wrap items-end gap-3">
          {Object.entries({ ...filterParams(filter), page: String(filter.page) }).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          <SelectField key={offered.map((x) => x.studentMembershipId).join()} label={t("academics.colStudent")} name="student" defaultValue={student ?? ""}>
            {offered.map((x) => <option key={x.studentMembershipId} value={x.studentMembershipId}>{`${x.name} · ${x.programmeCode}`}</option>)}
          </SelectField>
          <Button type="submit" variant="secondary">{t("academics.show")}</Button>
        </form>
        {student && desk ? <StudentDesk t={t} student={student} desk={desk} /> : null}
        {student && !desk ? <p className="text-sm text-fg-muted">{t("academics.refuseTrackNoSeat")}</p> : null}
      </CardBody>
    </Card>
  );
}

function StudentDesk({ t, student, desk }: { t: Translate; student: string; desk: TrackDesk }) {
  const extra = trackExtraCredits(desk.programme);
  const standing = desk.tracks.filter((x) => x.status === "ACTIVE");
  const known = desk.average.semesters >= RESEARCH_YEAR.semesters && desk.average.percent !== null;
  const nameOfTrack = new Map(desk.tracks.map((x) => [x.id, trackTitle(t, x)]));
  return (
    <section id="student-tracks" aria-label={desk.name} className="space-y-5 border-t border-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-fg"><GraduationCapIcon weight="duotone" className="size-5" />{`${desk.name} · ${desk.programme.code} ${desk.programme.name} · ${t("academics.semesterShort", { semester: desk.semester })}`}</h3>
      {desk.tracks.map((x) => (
        <div key={x.id} className="space-y-3 rounded-[var(--radius-md)] border border-border p-3">
          <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium text-fg">{trackTitle(t, x)}</span><TrackBadge t={t} status={x.status} /></p>
          <p className="text-sm text-fg-muted">{[trackLine(t, x), x.moved ? t("academics.trackStudentMoved") : null].filter(Boolean).join(" · ")}</p>
          {x.guideLeft ? <p className="text-sm text-warn">{t("academics.trackGuideLeft")}</p> : null}
          {x.status === "ACTIVE" && desk.open ? <TrackForm key={x.version} t={t} student={student} desk={desk} track={x} /> : null}
          <div className="flex flex-wrap gap-2">
            {x.status === "ACTIVE" ? (
              <>
                <StateButton t={t} track={x} status="FINISHED" />
                <StateButton t={t} track={x} status="LEFT" />
              </>
            ) : (
              <StateButton t={t} track={x} status="ACTIVE" />
            )}
          </div>
        </div>
      ))}
      {desk.open ? (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg">{t("academics.trackAddTitle")}</h4>
          {extra ? <p className="text-sm text-fg-muted">{t("academics.trackExtraHint", { from: extra.from, to: extra.to })}</p> : null}
          <p className="text-sm text-fg-muted">{t("academics.trackResearchHint", { min: RESEARCH_YEAR.minPercent, semesters: RESEARCH_YEAR.semesters, credits: RESEARCH_YEAR.projectCredits, n: RESEARCH_YEAR.studentsPerGuide })} {known ? t("academics.trackAverageHeld", { percent: desk.average.percent! }) : t("academics.trackAverageNotHeld", { held: desk.average.semesters, asked: RESEARCH_YEAR.semesters })}</p>
          <TrackForm key={desk.tracks.map((x) => x.id + x.status).join()} t={t} student={student} desk={desk} credits={extra?.from} />
        </div>
      ) : null}
      {desk.tracks.length && desk.courses.length ? (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg">{t("academics.trackCoursesTitle")}</h4>
          <p className="text-sm text-fg-muted">{t("academics.trackCoursesBody")}</p>
          <ul className="divide-y divide-border">
            {desk.courses.map((k) => {
              const others = k.trackId && !standing.some((x) => x.id === k.trackId) ? [k.trackId] : [];
              return (
                <li key={k.registrationId} className="py-2">
                  <ActionForm action={trackCourseAction} className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="registrationId" value={k.registrationId} />
                    <SelectField key={k.trackId ?? ""} label={`${k.code} ${k.name} · ${t(k.tenths === 10 ? "academics.creditsNOne" : "academics.creditsN", { n: k.tenths / 10 })} · ${k.termName}`} name="trackId" defaultValue={k.trackId ?? ""}>
                      <option value="">{t("academics.trackForDegree")}</option>
                      {[...standing.filter((x) => !k.core || !besideDegree(x.kind)).map((x) => x.id), ...others].map((id) => <option key={id} value={id}>{nameOfTrack.get(id) ?? "—"}</option>)}
                    </SelectField>
                    <Button type="submit" size="sm" variant="secondary">{t("common.save")}</Button>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

const STATE_BUTTON = { FINISHED: { label: "academics.trackFinish", ask: "academics.trackFinishAsk" }, LEFT: { label: "academics.trackLeave", ask: "academics.trackLeaveAsk" }, ACTIVE: { label: "academics.trackReopen", ask: "academics.trackReopenAsk" } } as const;
function StateButton({ t, track, status }: { t: Translate; track: TrackRow; status: keyof typeof STATE_BUTTON }) {
  const title = trackTitle(t, track);
  return (
    <ActionForm action={trackStateAction}>
      <input type="hidden" name="id" value={track.id} />
      <input type="hidden" name="status" value={status} />
      <ConfirmSubmit size="sm" variant="secondary" confirm={t(STATE_BUTTON[status].ask, { track: title })}>{t(STATE_BUTTON[status].label)}</ConfirmSubmit>
    </ActionForm>
  );
}

function TrackForm({ t, student, desk, track, credits }: { t: Translate; student: string; desk: TrackDesk; track?: TrackRow; credits?: number }) {
  const known = desk.average.semesters >= RESEARCH_YEAR.semesters && desk.average.percent !== null;
  const research = !track || track.kind === "HONOURS_RESEARCH";
  return (
    <ActionForm action={saveTrackAction} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="studentMembershipId" value={student} />
      {track ? (
        <>
          <input type="hidden" name="id" value={track.id} />
          <input type="hidden" name="version" value={track.version} />
          <input type="hidden" name="kind" value={track.kind} />
        </>
      ) : (
        <SelectField label={t("academics.fieldKind")} name="kind" defaultValue="MINOR">
          {TRACK_KINDS.map((k) => <option key={k} value={k}>{t(TRACK_KIND_KEY[k]!)}</option>)}
        </SelectField>
      )}
      <TextField label={t("academics.fieldTrackName")} name="name" required minLength={2} maxLength={120} defaultValue={track?.name ?? ""} hint={t("academics.fieldTrackNameHint")} />
      <TextField label={t("academics.fieldTrackFrom")} name="fromSemester" type="number" min={1} max={desk.programme.durationYears * 2} required defaultValue={track?.fromSemester ?? ""} />
      <TextField label={t("academics.fieldTrackCredits")} name="credits" type="number" min={1} max={100} step={0.1} required defaultValue={track ? track.creditsTenths / 10 : (credits ?? "")} />
      {research ? (
        <SelectField label={t("academics.fieldTrackGuide")} name="guideMembershipId" defaultValue={track?.guideMembershipId ?? ""}>
          <option value="">{t("academics.trackGuideNone")}</option>
          {track?.guideMembershipId && !desk.guides.some((g) => g.id === track.guideMembershipId) ? <option value={track.guideMembershipId}>{track.guideName}</option> : null}
          {desk.guides.map((g) => <option key={g.id} value={g.id}>{t("academics.trackGuideHas", { name: g.name, n: g.students, most: RESEARCH_YEAR.studentsPerGuide })}</option>)}
        </SelectField>
      ) : null}
      {!track && !known ? <TextField label={t("academics.fieldTrackAverage", { semesters: RESEARCH_YEAR.semesters })} name="averagePercent" type="number" min={0} max={100} step={0.01} hint={t("academics.fieldTrackAverageHint")} /> : null}
      <div className="self-end">
        <Button type="submit" variant={track ? "secondary" : "primary"}>{t(track ? "common.save" : "academics.trackAdd")}</Button>
      </div>
    </ActionForm>
  );
}
