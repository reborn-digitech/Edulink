import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldCheckIcon, UsersThreeIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { RoundForm, RoundTable } from "@/components/duties/rounds";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { antiRaggingRegister, onAntiRaggingCommittee } from "@/lib/anti-ragging";
import { yearlyKinds } from "@/lib/cases/yearly";
import { hasDuty } from "@/lib/duties";
import { formatDateKey } from "@/lib/dates";
import { momentFormatter, schoolZone } from "@/lib/school-zone";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { antiRaggingRoundAction, removeAntiRaggingRoundAction } from "../actions";

const BACK = "/duties/anti-ragging";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("duties.antiRagging.title") };
}

const STATUS_KEY: Record<string, TranslationKey> = {
  OPEN: "duties.antiRagging.statusOPEN",
  ACKNOWLEDGED: "duties.antiRagging.statusACKNOWLEDGED",
  RESOLVED: "duties.antiRagging.statusRESOLVED",
  ESCALATED: "duties.antiRagging.statusESCALATED",
};

/**
 * THE ANTI-RAGGING REGISTER (5 Oct 2026), the duties framework's model page:
 * a FACULTY or HOD on the squad (the duty ANTI_RAGGING_SQUAD), the office, the
 * head and whoever sits on the anti-ragging committee, whatever their role.
 * The squad's rounds of every place, logged and corrected here, the complaints to the committee by state and due
 * day without their words, and the committee. lib/anti-ragging.ts reads it.
 */
export default async function AntiRaggingPage({ searchParams }: { searchParams: Promise<{ fix?: string }> }) {
  const ctx = await requireUser();
  const t = await getT();
  const locale = await getLocale();
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const seat = await onAntiRaggingCommittee(ctx);
  const office = ctx.role === "ADMIN" || ctx.role === "PRINCIPAL";
  if (!office && !seat && !((ctx.role === "FACULTY" || ctx.role === "HOD") && (await hasDuty(ctx, "ANTI_RAGGING_SQUAD")))) notFound();
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) return <ModuleOff page module="IQAC" t={t} college />;
  const r = await antiRaggingRegister(ctx);
  // The reports to the university are drawn up by whoever reads the year's figures of ragging (lib/cases/yearly.ts).
  const reports = (await yearlyKinds(ctx))?.kinds.includes("RAGGING") ?? false;
  // As the warden's own page writes the same round.
  const when = await momentFormatter(ctx.schoolId);
  const { fix } = await searchParams;
  const was = fix ? r.rounds.find((x) => x.id === fix && x.version) : undefined;
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("duties.antiRagging.title")}
        description={t("duties.antiRagging.intro")}
        actions={
          office || seat ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary">
                <Link href="/duties/anti-ragging/mentors">{t("duties.freshers.title")}</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href="/duties/anti-ragging/surveys">{t("raggingSurvey.title")}</Link>
              </Button>
              {reports ? (
                <Button asChild variant="secondary">
                  <Link href="/cases/report/sent?kind=RAGGING_WEEKLY">{t("committeeReports.title")}</Link>
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t("duties.antiRagging.statRounds")} value={r.summary.rounds30} />
        <StatTile label={t("duties.antiRagging.statFlagged")} value={r.summary.flagged30} tone={r.summary.flagged30 ? "warn" : "neutral"} />
        <StatTile label={t("duties.antiRagging.statOpen")} value={r.summary.open} tone={r.summary.open ? "warn" : "ok"} />
        <StatTile label={t("duties.antiRagging.statOverdue")} value={r.summary.overdue} tone={r.summary.overdue ? "danger" : "ok"} />
      </div>

      <Card>
        <CardHeader icon={<ShieldCheckIcon weight="duotone" className="size-5" />} title={t("duties.antiRagging.roundsTitle")} description={t("duties.antiRagging.roundsBody")} />
        <CardBody>
          {r.rounds.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("duties.antiRagging.roundsNone")} description={t("duties.antiRagging.roundsNoneBody")} />
          ) : (
            <>
              {(r.roundsTotal ?? 0) > r.rounds.length ? <p className="mb-3 text-sm text-fg-muted">{t("duties.antiRagging.roundsAll", { shown: r.rounds.length, total: r.roundsTotal ?? 0 })}</p> : null}
              <RoundTable rounds={r.rounds} fix={r.log ? BACK : null} t={t} when={when} />
            </>
          )}
        </CardBody>
      </Card>

      {r.log ? (
        <Card>
          <CardHeader title={t(was ? "duties.antiRagging.correctTitle" : "duties.antiRagging.logTitle")} description={t("duties.antiRagging.logBody")} />
          <CardBody>
            <RoundForm places={r.log} me={r.log.me} was={was} back={BACK} zone={await schoolZone(ctx.schoolId)} save={antiRaggingRoundAction} remove={removeAntiRaggingRoundAction} t={t} />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader icon={<WarningIcon weight="duotone" className="size-5" />} title={t("duties.antiRagging.complaintsTitle")} description={t("duties.antiRagging.complaintsBody")} />
        <CardBody>
          {r.complaints.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("duties.antiRagging.complaintsNone")} description={t("duties.antiRagging.complaintsNoneBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {r.complaints.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{t("duties.antiRagging.complaintLine", { filed: formatDateKey(c.filedOn, { dateStyle: "medium" }, locale), due: formatDateKey(c.dueOn, { dateStyle: "medium" }, locale) })}</span>
                  <span className="flex gap-1.5">
                    <Badge tone={c.status === "RESOLVED" ? "ok" : c.status === "ESCALATED" ? "info" : "warn"}>{t(STATUS_KEY[c.status]!)}</Badge>
                    {c.overdue ? <Badge tone="danger">{t("duties.antiRagging.overdue")}</Badge> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<UsersThreeIcon weight="duotone" className="size-5" />} title={t("duties.antiRagging.committeeTitle")} description={r.committee?.name ?? t("duties.antiRagging.committeeNone")} />
        {r.committee && r.committee.members.length > 0 ? (
          <CardBody>
            <ul className="list-inside list-disc text-sm text-fg">
              {r.committee.members.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </CardBody>
        ) : null}
      </Card>
    </div>
  );
}
