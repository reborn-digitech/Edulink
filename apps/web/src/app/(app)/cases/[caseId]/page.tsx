import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CaseDetail, CaseKind } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { casePage, caseTitle } from "@/lib/cases/desk";
import { todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/tenancy";
import { CaseForms } from "@/components/cases/case-forms";
import { CaseOrdersCard } from "@/components/cases/case-orders";
import { CaseSteps } from "@/components/cases/case-steps";
import { CaseCurtain } from "@/components/cases/curtain";
import { CasePapers } from "@/components/cases/papers";
import { dayWords, isLate, Notice, say, StateBadge, type Say } from "@/components/cases/parts";
import { TakeOff } from "@/components/cases/take-off";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { removePersonAction } from "../actions";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ caseId: string }> };

/** The reference alone in the browser's tab and its history, and nothing at all to whoever may not open the case. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getT();
  return { title: (await caseTitle(await requireUser(), (await params).caseId)) ?? t("casePages.title"), robots: { index: false, follow: false } };
}

/** One case (24 Dec 2026). The opening is written down before a word of it is read (lib/cases/desk.ts), and the page says so. */
export default async function OneCasePage({ params }: Props) {
  const ctx = await requireUser();
  const { caseId } = await params;
  const got = await casePage(ctx, caseId).catch((error: unknown) => {
    // Named in it, of another committee, or no such case: one answer.
    if (error instanceof AccessError) notFound();
    throw error;
  });
  const [t, locale] = [await getT(), await getLocale()];
  const s = say(t, locale, got.timeZone);
  const { detail: c, orders: o } = got;
  return (
    <CaseCurtain drawn={randomUUID()}>
      <div className="space-y-5">
        <PageHeader title={(c ?? o)!.reference} back={{ href: "/cases", label: t("casePages.back") }} description={c ? s.word(`casePages.kind.${c.kind}`) : undefined} />
        <Notice tone="info" title={t("casePages.opened")}>
          <p className="text-fg-muted">{[t("casePages.openedBody"), ...(c ? [t("casePages.seatLine", { seat: s.word(`casePages.seat.${c.seat}`) })] : [])].join(" ")}</p>
        </Notice>
        {c?.policeAlone ? <Notice>{t("casePages.policeAloneIntro")}</Notice> : null}
        {o?.reliefOnly ? <Notice>{t("casePages.reliefIntro")}</Notice> : null}
        {c ? <Standing c={c} today={todayKey(got.timeZone)} s={s} /> : null}
        {c && !c.policeAlone ? <Complaint c={c} s={s} /> : null}
        {c && !c.policeAlone ? <People c={c} s={s} /> : null}
        {c ? <CaseSteps c={c} s={s} /> : null}
        {c ? <CaseForms c={c} s={s} /> : null}
        {o ? <CaseOrdersCard o={o} kind={(c?.kind as CaseKind | undefined) ?? null} finding={c?.finding ?? null} members={c?.members ?? []} s={s} /> : null}
        {c ? <CasePapers c={c} timeZone={got.timeZone} t={t} locale={locale} /> : null}
        {c?.reads ? <Reads c={c} s={s} /> : null}
      </div>
    </CaseCurtain>
  );
}

function Standing({ c, today, s }: { c: CaseDetail; today: string; s: Say }) {
  const { t } = s;
  const warnings = [
    ...(c.warnings ?? []),
    ...(c.policeAlone || c.people.some((p) => p.part === "COMPLAINED_OF") ? [] : ["NOBODY_COMPLAINED_OF"]),
    ...(c.people.some((p) => !p.hasAccount) ? ["TYPED_NAME"] : []),
  ];
  return (
    <Card>
      <CardHeader title={t("casePages.standsTitle")} />
      <CardBody className="space-y-4 text-sm">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          <Fact label={t("casePages.labelState")}><StateBadge state={c.state} waits={c.waitsForDecision} s={s} /></Fact>
          {c.policeAlone ? null : <Fact label={t("casePages.labelFinding")}>{c.finding ? s.word(`caseWork.finding.${c.finding}`) : t("casePages.noFinding")}</Fact>}
          <Fact label={t("casePages.fieldReceived")}>{s.time(c.receivedAt)}</Fact>
          {c.receivedHow ? <Fact label={t("casePages.labelHow")}>{s.word(`casePages.how.${c.receivedHow}`)}</Fact> : null}
          {c.incidentOn ? <Fact label={t("casePages.labelIncident")}>{s.day(c.incidentOn)}</Fact> : null}
          {c.hold ? <Fact label={t("casePages.labelHold")}>{s.word(`casePages.hold.${c.hold}`)}</Fact> : null}
        </dl>
        {c.closedOn ? <p>{t("casePages.closed", { date: s.day(c.closedOn) })}</p> : null}
        {c.waitsForAbout ? <p>{t("casePages.waitsForAbout")}</p> : null}
        {c.lateReason ? (
          <div>
            <p className="font-medium">{t("casePages.labelLate")}</p>
            <p className="whitespace-pre-wrap break-words">{c.lateReason}</p>
          </div>
        ) : null}
        {warnings.length > 0 ? (
          <Notice>
            <ul className="space-y-1">
              {warnings.map((w) => (
                <li key={w}>{s.word(`casePages.warning.${w}`)}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        <div>
          <h3 className="font-medium">{t("casePages.daysTitle")}</h3>
          {c.days.length === 0 ? <p className="text-fg-muted">{t("casePages.noDays")}</p> : null}
          <ul className="divide-y divide-border">
            {c.days.map((d) => (
              <li key={d.code} className="flex flex-wrap justify-between gap-x-4 py-1.5">
                <span>{s.word(`casePages.day.${d.code}`)}</span>
                <span className={isLate(d) ? "font-medium text-danger" : "text-fg-muted"}>{dayWords(d, today, s)}</span>
              </li>
            ))}
          </ul>
        </div>
      </CardBody>
    </Card>
  );
}
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-fg-muted">{label}</dt>
    <dd>{children}</dd>
  </div>
);

function Complaint({ c, s }: { c: CaseDetail; s: Say }) {
  return (
    <Card>
      <CardHeader title={s.t("casePages.complaintTitle")} />
      <CardBody className="space-y-2 text-sm">
        <p className="whitespace-pre-wrap break-words">{c.text}</p>
        {/* The door asks again who is reading, and writes the opening of the paper down. */}
        {c.attachmentFileId ? (
          <a href={`/api/files/${c.attachmentFileId}`} className="inline-flex min-h-11 items-center text-accent-strong underline">
            {s.t("casePages.attachment")}
          </a>
        ) : null}
      </CardBody>
    </Card>
  );
}

function People({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  return (
    <Card>
      <CardHeader title={t("casePages.peopleTitle")} />
      <CardBody className="text-sm">
        {c.people.length === 0 ? <p className="text-fg-muted">{t("casePages.noPeople")}</p> : null}
        <ul className="divide-y divide-border">
          {c.people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{p.name}</span>
                <span className="block text-fg-muted">{p.hasAccount ? t(p.student ? "casePages.isStudent" : "casePages.isEmployee") : t("casePages.noAccount")}</span>
              </span>
              <Badge tone="outline">{s.word(`casePages.part.${p.part}`)}</Badge>
              {p.mayGo ? <TakeOff action={removePersonAction} caseId={c.id} partyId={p.id} t={t} /> : null}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

/** Every opening of the case and its papers, for the head and the presiding member. */
function Reads({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  return (
    <Card>
      <CardHeader title={t("casePages.readsTitle")} description={t("casePages.readsIntro")} />
      <CardBody className="space-y-2 text-sm">
        <ul className="max-h-96 divide-y divide-border overflow-y-auto" tabIndex={0} aria-label={t("casePages.readsTitle")}>
          {c.reads!.map((r, i) => (
            <li key={i} className="py-1.5">
              {t("casePages.readLine", { name: r.by, seat: s.word(`casePages.seat.${r.seat}`), what: s.word(`casePages.readWhat.${r.what}`), at: s.time(r.at) })}
            </li>
          ))}
        </ul>
        {c.readsMore ? <p className="text-fg-muted">{t("casePages.readsMore")}</p> : null}
      </CardBody>
    </Card>
  );
}
