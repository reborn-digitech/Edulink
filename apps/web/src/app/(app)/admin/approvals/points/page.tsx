import type { Metadata } from "next";
import Link from "next/link";
import { ChatTextIcon } from "@phosphor-icons/react/ssr";
import { POINT_KINDS, pointsQuerySchema } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { getLocale, getT } from "@/lib/i18n/server";
import { hasPaper, listPoints, peopleToName, pointParents, POINT_READERS, POINTS_PAGE } from "@/lib/approval-points";
import { schoolZone } from "@/lib/school-zone";
import { todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ActionForm } from "@/components/ui/action-form";
import { Pager } from "@/components/ui/pager";
import { PointParentFields, type UnderGroup } from "@/components/approval-points/dates";
import { day, PointLine, Typed } from "@/components/approval-points/point-card";
import { addPointsAction } from "./actions";

const HERE = "/admin/approvals/points";
const UNDER_FIELD = { APPROVAL: "approvalId", FILING: "filingId", VISIT: "visitId" } as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("approvalPoints.title"), robots: { index: false, follow: false } };
}

/** Everything a council, the university or a visiting team asks, on one page (24 Dec 2026): the office and the coordinator write, the principal reads. */
export default async function PointsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole(...POINT_READERS);
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  const asked = pointsQuerySchema.safeParse(Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === "string" && v)));
  const query = asked.success ? asked.data : pointsQuerySchema.parse({});
  const under = { ...(query.approvalId ? { approvalId: query.approvalId } : {}), ...(query.filingId ? { filingId: query.filingId } : {}), ...(query.visitId ? { visitId: query.visitId } : {}) };
  const { items, canWrite, total = 0 } = await listPoints(ctx, query);
  const link = (next: { show?: string; page?: number }) => `${HERE}?${new URLSearchParams({ ...under, show: next.show ?? query.show, ...(next.page && next.page > 1 ? { page: String(next.page) } : {}) })}`;
  const open = query.show === "open";
  const pages = Math.max(1, Math.ceil(total / POINTS_PAGE));
  const form = canWrite ? await addForm() : null;
  const underName = form?.groups.flatMap((g) => g.options).find((o) => o.value === form.chosen)?.label ?? items[0]?.parent.label ?? null;
  const filtered = Object.keys(under).length > 0;
  const printable = query.approvalId ? await hasPaper(ctx.schoolId, query.approvalId) : false;

  async function addForm() {
    const [parents, people, zone] = await Promise.all([pointParents(ctx, under), peopleToName(ctx), schoolZone(ctx.schoolId)]);
    const groups: UnderGroup[] = [
      { label: t("approvalPoints.groupLetters"), options: parents.letters },
      { label: t("approvalPoints.groupFilings"), options: parents.filings },
      { label: t("approvalPoints.groupVisits"), options: parents.visits },
    ].filter((g) => g.options.length > 0);
    const wanted = Object.entries(under).map(([k, id]) => `${k}:${id}`)[0] ?? "";
    return { groups, people, cut: parents.cut, today: todayKey(zone), chosen: groups.some((g) => g.options.some((o) => o.value === wanted)) ? wanted : "" };
  }

  return (
    <div className="space-y-5">
      <PageHeader title={t("approvalPoints.title")} description={t(canWrite ? "approvalPoints.intro" : "approvalPoints.introRead")} />
      <nav aria-label={t("approvalPoints.title")} className="flex flex-wrap gap-2">
        {(["open", "closed"] as const).map((show) => (
          <Button key={show} asChild size="sm" variant={query.show === show ? "soft" : "ghost"}>
            <Link href={link({ show })} aria-current={query.show === show ? "page" : undefined}>
              {t(show === "open" ? "approvalPoints.tabOpen" : "approvalPoints.tabClosed")}
            </Link>
          </Button>
        ))}
      </nav>
      {filtered ? (
        <Card>
          <CardBody className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-5 text-sm text-fg-muted">
            {underName ? <span className="min-w-0 break-words">{t("approvalPoints.ofOne", { name: underName })}</span> : null}
            <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`${HERE}?show=${query.show}`}>
              {t("approvalPoints.showAll")}
            </Link>
            {printable ? (
              <span className="min-w-0">
                <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/api/v1/approvals/points/paper?approvalId=${query.approvalId}`}>
                  {t("approvalPoints.print")}
                </a>
                <span className="block text-xs">{t("approvalPoints.printHint")}</span>
              </span>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader title={t(open ? "approvalPoints.openTitle" : "approvalPoints.closedTitle")} />
        <CardBody>
          {items.length === 0 ? (
            <EmptyState icon={<ChatTextIcon weight="duotone" />} title={t(open ? "approvalPoints.noneOpen" : "approvalPoints.noneClosed")} description={t(!open ? "approvalPoints.noneClosedBody" : canWrite ? "approvalPoints.noneOpenBody" : "approvalPoints.noneOpenRead")} />
          ) : (
            <ul className="divide-y divide-border">
              {items.map((p) => (
                <li key={p.id} className="space-y-2 py-4 first:pt-0" data-testid="point">
                  <PointLine t={t} p={p} locale={locale} />
                  <Typed>{p.text}</Typed>
                  {filtered ? (
                    <p className="break-words text-sm text-fg-muted">{p.parent.label}</p>
                  ) : (
                    <Link className="block break-words py-3 text-sm text-accent-strong underline" href={`${HERE}?show=${query.show}&${UNDER_FIELD[p.parent.of]}=${p.parent.id}`}>
                      {p.parent.label}
                    </Link>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                    {p.ownerName ? <span className="text-fg">{t("approvalPoints.answersLine", { name: p.ownerName })}</span> : open ? <Badge tone="warn">{t(canWrite ? "approvalPoints.nameAnother" : "approvalPoints.nobodyNamed")}</Badge> : null}
                    <span className="text-fg-muted">{p.sentOn ? t("approvalPoints.stateSent", { date: day(p.sentOn, locale) }) : t(p.reply ? "approvalPoints.stateReplied" : "approvalPoints.stateNoReply")}</span>
                    <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`${HERE}/${p.id}`} aria-label={`${t("approvalPoints.open")}: ${p.text.slice(0, 60)}`}>
                      {t("approvalPoints.open")}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Pager page={query.page} pages={pages} from={items.length ? (query.page - 1) * POINTS_PAGE + 1 : 0} to={(query.page - 1) * POINTS_PAGE + items.length} total={total} hrefFor={(page) => link({ page })} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from: items.length ? (query.page - 1) * POINTS_PAGE + 1 : 0, to: (query.page - 1) * POINTS_PAGE + items.length, total }), pageOf: t("people.pageOf", { page: query.page, pages }) }} className="mt-4" />
        </CardBody>
      </Card>
      {form ? (
        <Card>
          <CardHeader title={t("approvalPoints.addTitle")} description={t("approvalPoints.addIntro")} />
          <CardBody>
            {form.groups.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("approvalPoints.noParent")}</p>
            ) : (
              <ActionForm action={addPointsAction} className="grid gap-4 sm:grid-cols-2">
                <PointParentFields key={form.chosen} groups={form.groups} kinds={POINT_KINDS} chosen={form.chosen} today={form.today} cut={form.cut}>
                  <TextAreaField label={t("approvalPoints.fieldTexts")} name="texts" hint={t("approvalPoints.fieldTextsHint")} rows={6} required className="sm:col-span-2" />
                </PointParentFields>
                <OwnerField t={t} people={form.people} />
                <div className="flex items-end">
                  <Button type="submit">{t("approvalPoints.add")}</Button>
                </div>
              </ActionForm>
            )}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function OwnerField({ t, people }: { t: Awaited<ReturnType<typeof getT>>; people: { membershipId: string; name: string; role: string }[] }) {
  return (
    <SelectField label={t("approvalPoints.fieldOwner")} name="ownerMembershipId" hint={t("approvalPoints.fieldOwnerHint")} defaultValue="">
      <option value="">{t("approvalPoints.nobodyYet")}</option>
      {people.map((p) => (
        <option key={p.membershipId} value={p.membershipId}>{`${p.name} (${p.role})`}</option>
      ))}
    </SelectField>
  );
}
