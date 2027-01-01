import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShieldCheckIcon, ShieldWarningIcon, TrayIcon } from "@phosphor-icons/react/ssr";
import { DATA_REQUEST_KINDS, DATA_REQUESTS_A_PAGE, privacyDeskQuerySchema, type DataBreach, type DeskDataRequest, type PrivacyDesk } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DateTimeField } from "@/components/ui/date-time-field";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { BESIDE_BOX, BESIDE_BUTTON } from "@/components/ui/field-class";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { EmptyState } from "@/components/ui/states";
import { ROLE_META, type Role } from "@/lib/constants";
import { privacyDesk } from "@/lib/data-requests";
import { formatDateKey, formatInZone } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { localInputOf } from "@/lib/zone-input";
import { answerRequestAction, changeBreachAction, correctRequestAction, enterRequestAction, recordBreachAction, setDueDayAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("dataPrivacy.deskTitle"), robots: { index: false, follow: false } };
}

const PAGE = "/admin/privacy";
const SUMMARY = "min-h-11 cursor-pointer py-2.5 text-accent-strong";
type Say = { t: Translate; locale: string; d: PrivacyDesk };

/** WHAT PEOPLE ASK ABOUT THEIR DATA, AND DATA BREACHES (29 December 2026): the college's register, and who was shown the privacy notice. */
export default async function PrivacyDeskPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const raw = await searchParams;
  // An address typed by hand is read part by part: one that does not hold is left out.
  const asked = Object.fromEntries((["page", "q"] as const).flatMap((k) => {
    const one = privacyDeskQuerySchema.safeParse({ [k]: raw[k] || undefined });
    return one.success && one.data[k] !== undefined ? [[k, one.data[k]]] : [];
  })) as ReturnType<typeof privacyDeskQuerySchema.parse>;
  const [t, locale, d] = await Promise.all([getT(), getLocale(), privacyDesk(ctx, asked)]);
  const say = { t, locale, d };
  const from = d.closed.total ? (d.closed.page - 1) * DATA_REQUESTS_A_PAGE + 1 : 0;
  const to = Math.min(d.closed.page * DATA_REQUESTS_A_PAGE, d.closed.total);
  return (
    <div className="space-y-5">
      <PageHeader title={t("dataPrivacy.deskTitle")} description={t("dataPrivacy.deskIntro")} />
      <Card>
        <CardHeader icon={<TrayIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.openTitle")} description={t("dataPrivacy.openIntro")} />
        <CardBody className="space-y-4 text-sm">
          {d.open.length === 0 ? (
            <EmptyState icon={<TrayIcon weight="duotone" className="size-8" />} title={t("dataPrivacy.openNone")} description={t("dataPrivacy.openNoneBody")} />
          ) : (
            <ul className="divide-y divide-border">
              {d.open.map((r) => (
                <li key={r.id} className="space-y-3 py-3" data-testid={`request-${r.id}`}>
                  <Told say={say} r={r} />
                  <Open say={say} r={r} />
                </li>
              ))}
            </ul>
          )}
          <details>
            <summary className={SUMMARY}>{t("dataPrivacy.enterTitle")}</summary>
            <p className="text-fg-muted">{t("dataPrivacy.enterIntro")}</p>
            <ActionForm action={enterRequestAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
              <Entry say={say} />
              <div className="sm:col-span-2">
                <Button type="submit">{t("dataPrivacy.enter")}</Button>
              </div>
            </ActionForm>
          </details>
        </CardBody>
      </Card>
      <Breaches say={say} />
      <Shown say={say} q={asked.q} />
      <Card id="closed" className="scroll-mt-24">
        <CardHeader title={t("dataPrivacy.closedTitle")} />
        <CardBody className="space-y-3 text-sm">
          {d.closed.total === 0 ? <p className="text-fg-muted">{t("dataPrivacy.closedNone")}</p> : null}
          <ul className="divide-y divide-border">
            {d.closed.items.map((r) => (
              <li key={r.id} className="space-y-1 py-3" data-testid={`request-${r.id}`}>
                <Told say={say} r={r} />
                <p className="text-fg-muted">{t("dataPrivacy.closedOn", { date: formatDateKey(r.answeredOn ?? r.receivedOn, { dateStyle: "medium" }, locale) })}</p>
                {r.note ? <p className="whitespace-pre-wrap break-words">{t("dataPrivacy.answer", { note: r.note })}</p> : null}
              </li>
            ))}
          </ul>
          <Pager
            page={d.closed.page}
            pages={d.closed.pages}
            from={from}
            to={to}
            total={d.closed.total}
            hrefFor={(page) => `${PAGE}?${new URLSearchParams({ ...(asked.q ? { q: asked.q } : {}), page: String(page) })}#closed`}
            labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: d.closed.total }), pageOf: t("people.pageOf", { page: d.closed.page, pages: d.closed.pages }) }}
          />
        </CardBody>
      </Card>
    </div>
  );
}

/** What was asked, by whom, about whom, and its days. */
function Told({ say: { t, locale }, r }: { say: Say; r: DeskDataRequest }) {
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{t(`dataPrivacy.kind.${r.kind}`)}</span>
        {r.status === "OPEN" ? <Badge tone={r.late ? "danger" : r.dueOn ? "neutral" : "warn"}>{r.late ? t("dataPrivacy.late") : r.dueOn ? t("dataPrivacy.dueBy", { date: day(r.dueOn) }) : t("dataPrivacy.noDay")}</Badge> : <Badge tone={r.status === "ANSWERED" ? "ok" : "neutral"}>{t(`dataPrivacy.status.${r.status}`)}</Badge>}
        {r.entered ? <Badge tone="neutral">{t("dataPrivacy.onPaper")}</Badge> : null}
      </div>
      <p>{r.askedBy ? t("dataPrivacy.askedBy", { name: r.askedBy }) : t("dataPrivacy.askedByGone")}</p>
      {r.about ? (
        <p>
          {t("dataPrivacy.aboutStudent", { name: r.about.name, code: r.about.studentCode ?? "" }).trim()}
          {r.about.left ? ` (${t("dataPrivacy.studentLeft")})` : ""}
        </p>
      ) : null}
      <p className={r.words ? "whitespace-pre-wrap break-words" : "text-fg-muted"}>{r.words || t("dataPrivacy.noWords")}</p>
      <p className="text-fg-muted">
        {t("dataPrivacy.receivedOn", { date: day(r.receivedOn) })}
        {r.late && r.dueOn ? ` · ${t("dataPrivacy.dueBy", { date: day(r.dueOn) })}` : ""}
      </p>
    </div>
  );
}

function Open({ say, r }: { say: Say; r: DeskDataRequest }) {
  const { t, d } = say;
  const kept = (
    <>
      <input type="hidden" name="requestId" value={r.id} />
      <input type="hidden" name="seen" value={r.seen} />
    </>
  );
  return (
    <div className="space-y-2">
      <ActionForm key={`day-${r.seen}`} action={setDueDayAction} className="flex flex-wrap items-start gap-3">
        {kept}
        <DateField name="dueOn" required label={t("dataPrivacy.fieldDue")} defaultValue={r.dueOn ?? ""} className={BESIDE_BUTTON} />
        <Button type="submit" size="sm" variant="secondary" className={BESIDE_BOX}>
          {t("dataPrivacy.setDay")}
        </Button>
      </ActionForm>
      {r.own ? (
        <p>{t("dataPrivacy.own")}</p>
      ) : (
        <details>
          <summary className={SUMMARY}>{t("dataPrivacy.answerTitle")}</summary>
          <p className="text-fg-muted">{t("dataPrivacy.answerIntro")}</p>
          <ActionForm key={`answer-${r.seen}`} action={answerRequestAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
            {kept}
            <SelectField name="outcome" label={t("dataPrivacy.fieldOutcome")} defaultValue="ANSWERED">
              {(["ANSWERED", "REFUSED", ...(r.entered ? (["WITHDRAWN"] as const) : [])] as const).map((o) => (
                <option key={o} value={o}>
                  {t(`dataPrivacy.outcome.${o}`)}
                </option>
              ))}
            </SelectField>
            <DateField name="answeredOn" required label={t("dataPrivacy.fieldAnsweredOn")} defaultValue={d.today} />
            <TextAreaField name="note" required minLength={3} maxLength={1000} label={t("dataPrivacy.fieldNote")} hint={t("dataPrivacy.fieldNoteHint")} className="sm:col-span-2" />
            <div className="sm:col-span-2">
              <Button type="submit" size="sm">
                {t("dataPrivacy.giveAnswer")}
              </Button>
            </div>
          </ActionForm>
        </details>
      )}
      {r.entered ? (
        <details>
          <summary className={SUMMARY}>{t("dataPrivacy.correct")}</summary>
          <ActionForm key={`correct-${r.seen}`} action={correctRequestAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
            {kept}
            <Entry say={say} r={r} />
            <div className="sm:col-span-2">
              <Button type="submit" size="sm" variant="secondary">
                {t("common.save")}
              </Button>
            </div>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}

function Entry({ say: { t, d }, r }: { say: Say; r?: DeskDataRequest }) {
  return (
    <>
      <TextField name="askedByName" required minLength={2} maxLength={120} label={t("dataPrivacy.fieldAskedBy")} defaultValue={r?.askedBy ?? ""} />
      <TextField name="studentCode" maxLength={60} label={t("dataPrivacy.fieldStudent")} defaultValue={r?.about?.studentCode ?? ""} />
      <SelectField name="kind" label={t("dataPrivacy.fieldKindTheirs")} defaultValue={r?.kind ?? "ACCESS"} className="sm:col-span-2">
        {DATA_REQUEST_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`dataPrivacy.kind.${k}`)}
          </option>
        ))}
      </SelectField>
      <TextAreaField name="words" maxLength={1000} label={t("dataPrivacy.fieldWords")} hint={t("dataPrivacy.fieldWordsHint")} defaultValue={r?.words ?? ""} className="sm:col-span-2" />
      <DateField name="receivedOn" required label={t("dataPrivacy.fieldReceived")} defaultValue={r?.receivedOn ?? d.today} />
      <DateField name="dueOn" label={t("dataPrivacy.fieldDue")} hint={t("dataPrivacy.fieldDueHint")} defaultValue={r?.dueOn ?? ""} />
    </>
  );
}

function Breaches({ say }: { say: Say }) {
  const { t, d } = say;
  return (
    <Card>
      <CardHeader icon={<ShieldWarningIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.breachTitle")} description={t("dataPrivacy.breachIntro")} />
      <CardBody className="space-y-3 text-sm">
        {d.breaches.length === 0 ? <p className="text-fg-muted">{t("dataPrivacy.breachNone")}</p> : null}
        <ul className="divide-y divide-border">
          {d.breaches.map((b) => (
            <Breach key={b.id} say={say} b={b} />
          ))}
        </ul>
        <details>
          <summary className={SUMMARY}>{t("dataPrivacy.breachNew")}</summary>
          <ActionForm action={recordBreachAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
            <BreachFields say={say} />
            <div className="sm:col-span-2">
              <Button type="submit">{t("dataPrivacy.breachSave")}</Button>
            </div>
          </ActionForm>
        </details>
      </CardBody>
    </Card>
  );
}

function Breach({ say, b }: { say: Say; b: DataBreach }) {
  const { t, locale, d } = say;
  const when = (iso: string) => formatInZone(new Date(iso), d.timeZone, { dateStyle: "medium", timeStyle: "short" }, locale);
  return (
    <li className="space-y-1 py-3" data-testid={`breach-${b.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{t("dataPrivacy.foundOn", { when: when(b.foundAt) })}</span>
        <Badge tone={b.closedAt ? "neutral" : "warn"}>{t(b.closedAt ? "dataPrivacy.breachDone" : "dataPrivacy.breachOpen")}</Badge>
      </div>
      <p className="whitespace-pre-wrap break-words">{b.what}</p>
      <p className="text-fg-muted">{b.peopleCount === null ? t("dataPrivacy.peopleUnknown") : b.peopleCount === 1 ? t("dataPrivacy.peopleOne") : t("dataPrivacy.people", { count: b.peopleCount })}</p>
      <ul>
        {([["toldBoard", b.boardToldAt], ["toldReport", b.boardReportAt], ["toldPeople", b.peopleToldAt]] as const).map(([key, at]) => (
          <li key={key} className={at ? undefined : "text-warn"}>{`${t(`dataPrivacy.${key}`)}: ${at ? when(at) : t("dataPrivacy.notTold")}`}</li>
        ))}
      </ul>
      {b.note ? <p className="whitespace-pre-wrap break-words text-fg-muted">{b.note}</p> : null}
      <details>
        <summary className={SUMMARY}>{t("dataPrivacy.breachEdit")}</summary>
        <ActionForm key={b.seen} action={changeBreachAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
          <input type="hidden" name="breachId" value={b.id} />
          <input type="hidden" name="seen" value={b.seen} />
          <BreachFields say={say} b={b} />
          <CheckboxField name="closed" value="1" defaultChecked={b.closedAt !== null} label={t("dataPrivacy.breachClosed")} description={t("dataPrivacy.breachClosedHint")} className="sm:col-span-2" />
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" variant="secondary">
              {t("common.save")}
            </Button>
          </div>
        </ActionForm>
      </details>
    </li>
  );
}

function BreachFields({ say: { t, d }, b }: { say: Say; b?: DataBreach }) {
  const box = (iso: string | null | undefined) => localInputOf(iso ?? null, d.timeZone);
  return (
    <>
      <DateTimeField name="foundAt" required label={t("dataPrivacy.fieldFoundAt")} defaultValue={box(b?.foundAt)} />
      <TextField name="peopleCount" type="number" min={0} inputMode="numeric" label={t("dataPrivacy.fieldPeople")} hint={t("dataPrivacy.fieldPeopleHint")} defaultValue={b?.peopleCount ?? ""} />
      <TextAreaField name="what" required minLength={3} maxLength={1000} label={t("dataPrivacy.fieldWhat")} hint={t("dataPrivacy.fieldWhatHint")} defaultValue={b?.what ?? ""} className="sm:col-span-2" />
      <DateTimeField name="boardToldAt" label={t("dataPrivacy.fieldBoardTold")} defaultValue={box(b?.boardToldAt)} />
      <DateTimeField name="boardReportAt" label={t("dataPrivacy.fieldBoardReport")} defaultValue={box(b?.boardReportAt)} />
      <DateTimeField name="peopleToldAt" label={t("dataPrivacy.fieldPeopleTold")} defaultValue={box(b?.peopleToldAt)} />
      <TextAreaField name="note" maxLength={1000} label={t("dataPrivacy.fieldBreachNote")} hint={t("dataPrivacy.fieldBreachNoteHint")} defaultValue={b?.note ?? ""} className="sm:col-span-2" />
    </>
  );
}

function Shown({ say: { t, locale, d }, q }: { say: Say; q?: string }) {
  const n = d.notice;
  const version = (v: string) => formatDateKey(v, { dateStyle: "medium" }, locale);
  return (
    <Card>
      <CardHeader icon={<ShieldCheckIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.shownTitle")} description={t("dataPrivacy.shownIntro", { date: version(n.version) })} />
      <CardBody className="space-y-3 text-sm">
        <ul className="divide-y divide-border">
          {([["shownStudents", n.students], ["shownStaff", n.staff], ["shownGuardians", n.guardians]] as const).map(([key, c]) => (
            <li key={key} className="flex justify-between gap-4 py-2" data-testid={key}>
              <span>{t(`dataPrivacy.${key}`)}</span>
              <span>{t("dataPrivacy.shownOf", { shown: c.shown, people: c.people })}</span>
            </li>
          ))}
        </ul>
        <form action={PAGE} className="flex flex-wrap items-end gap-3">
          <TextField name="q" label={t("dataPrivacy.findPerson")} defaultValue={q ?? ""} maxLength={80} />
          <Button type="submit" size="sm" variant="secondary">
            {t("dataPrivacy.find")}
          </Button>
        </form>
        {n.found ? (
          n.found.people.length === 0 ? (
            <p>{t("dataPrivacy.foundNone")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {n.found.people.map((p) => (
                <li key={p.userId} className="py-2">
                  <span className="font-medium">{p.name}</span> <span className="text-fg-muted">{t(ROLE_META[p.role as Role].labelKey)}</span>
                  {p.shown.length === 0 ? <p className="text-fg-muted">{t("dataPrivacy.neverShown")}</p> : null}
                  {p.shown.map((s) => (
                    <p key={s.version} className="text-fg-muted">
                      {t("dataPrivacy.shownLine", { version: version(s.version), date: formatInZone(new Date(s.at), d.timeZone, { dateStyle: "medium" }, locale), language: t(`dataPrivacy.language.${s.language}`) })}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          )
        ) : null}
        {n.found && n.found.more > 0 ? <p>{n.found.more === 1 ? t("dataPrivacy.foundMoreOne") : t("dataPrivacy.foundMore", { count: n.found.more })}</p> : null}
      </CardBody>
    </Card>
  );
}
