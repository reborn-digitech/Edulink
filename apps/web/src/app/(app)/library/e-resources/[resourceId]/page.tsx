import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IdentificationCardIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import { getT } from "@/lib/i18n/server";
import { listEResources } from "@/lib/college-campus";
import { eResourceUsers, USERS_BATCH } from "@/lib/library-eresource-users";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DateField, TextAreaField, TextField } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { EmptyState } from "@/components/ui/states";
import { Pager } from "@/components/ui/pager";
import { LINK } from "@/components/module-flash";
import { NotCollege } from "@/components/college-office/parts";
import { DeskFrame, deskContext } from "@/components/library/desk";
import { standingWords } from "@/components/library/eresource-membership";
import { day, money } from "@/components/library/parts";
import { eResourceTermAction, eResourceUserRemoveAction, eResourceUsersAddAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.eResourcesTitle"), robots: { index: false, follow: false } };
}

/** One e-resource at a college's desk (29 Dec 2026; CAMPUS-29): its membership, the terms before it, and whom the provider was asked to give access to. */
export default async function EResourcePage({ params, searchParams }: { params: Promise<{ resourceId: string }>; searchParams: Promise<{ page?: string }> }) {
  const { ctx, t, locale, on, canWrite, viewer } = await deskContext(true);
  if (!viewer.college) return <NotCollege t={t} />;
  const { resourceId } = await params;
  const backLink = { href: "/library/e-resources", label: t("collegeOffice.eResourcesTitle") };
  if (!on) return <DeskFrame viewer={viewer} t={t} on={false} current="eresources" title={t("collegeOffice.eResourcesTitle")}>{null}</DeskFrame>;
  const e = (await listEResources(ctx)).items.find((r) => r.id === resourceId);
  if (!e?.membership) notFound();
  const m = e.membership;
  const back = `/library/e-resources/${e.id}`;
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  // The names are the desk's alone: the principal and the quality coordinator read the membership.
  const users = canWrite ? await eResourceUsers(ctx, e.id, page) : null;
  const here = users ? users.total - users.left : 0;
  const hidden = (
    <>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="name" value={e.name} />
      <input type="hidden" name="url" value={e.url} />
      <input type="hidden" name="kind" value={e.kind} />
      <input type="hidden" name="version" value={m.version} />
    </>
  );
  const term = (x: { memberNumber?: string | null; validFrom: string; validUntil: string; costPaise?: number | null }) => [t("library.termDays", { from: day(x.validFrom, locale), until: day(x.validUntil, locale) }), x.memberNumber ? t("library.memberNumberShort", { number: x.memberNumber }) : null, x.costPaise == null ? t("library.costNotRecorded") : t("library.costShort", { amount: money(x.costPaise, locale) })].filter(Boolean).join(" · ");
  const from = users ? (users.page - 1) * 100 + 1 : 1;
  return (
    <DeskFrame viewer={viewer} t={t} on current="eresources" title={e.name} description={e.url} back={backLink}>
      <Card>
        <CardHeader icon={<IdentificationCardIcon weight="duotone" className="size-5" />} title={t("library.membershipTitle")} description={t(canWrite ? "library.membershipBody" : "library.membershipBodyRead")} />
        <CardBody className="space-y-4">
          {m.runs ? <p className="text-sm text-fg" data-testid="membership-runs">{t("library.membershipRuns", { standing: standingWords(m, t, locale) })}</p> : null}
          {canWrite ? (
            <ActionForm action={eResourceTermAction} className="grid gap-3 sm:grid-cols-4">
              {hidden}
              <TextField name="memberNumber" label={t("library.fieldMemberNumber")} maxLength={60} defaultValue={m.memberNumber ?? ""} autoComplete="off" />
              <DateField name="validFrom" label={t("library.fieldValidFrom")} defaultValue={m.validFrom ?? ""} />
              <DateField name="validUntil" label={t("library.fieldValidUntil")} defaultValue={m.validUntil ?? ""} />
              <TextField name="cost" label={t("library.fieldCost")} inputMode="decimal" maxLength={14} defaultValue={m.costPaise === null ? "" : String(m.costPaise / 100)} />
              <div className="sm:col-span-4"><Button type="submit" variant="secondary">{t("library.saveMembership")}</Button></div>
            </ActionForm>
          ) : m.validFrom && m.validUntil ? <p className="text-sm text-fg">{term({ ...m, validFrom: m.validFrom, validUntil: m.validUntil })}</p> : <p className="text-sm text-fg-muted">{t("library.termNOT_SAID")}</p>}
          {canWrite && m.validFrom && m.validUntil ? (
            <details>
              <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">{t("library.renewMembership")}</summary>
              <ActionForm action={eResourceTermAction} className="mt-2 grid gap-3 sm:grid-cols-4">
                {hidden}
                <input type="hidden" name="renew" value="1" />
                <TextField name="memberNumber" label={t("library.fieldMemberNumber")} maxLength={60} defaultValue={m.memberNumber ?? ""} autoComplete="off" />
                <DateField name="validFrom" label={t("library.fieldValidFrom")} required />
                <DateField name="validUntil" label={t("library.fieldValidUntil")} required />
                <TextField name="cost" label={t("library.fieldCost")} inputMode="decimal" maxLength={14} />
                <div className="sm:col-span-4"><Button type="submit" variant="secondary">{t("library.renewMembership")}</Button></div>
              </ActionForm>
            </details>
          ) : null}
          {m.before.length ? (
            <div>
              <h3 className="text-sm font-semibold text-fg">{t("library.termsBefore")}</h3>
              <ul className="mt-1 space-y-1 text-sm text-fg-muted">{[...m.before].reverse().map((x) => <li key={`${x.validFrom}-${x.validUntil}`}>{term(x)}</li>)}</ul>
              {canWrite ? (
                <ActionForm action={eResourceTermAction} className="mt-2">
                  {hidden}
                  <input type="hidden" name="takeBack" value="1" />
                  <ConfirmSubmit size="sm" variant="secondary" confirm={t("library.takeBackConfirm")}>{t("library.takeBackRenewal")}</ConfirmSubmit>
                </ActionForm>
              ) : null}
            </div>
          ) : null}
        </CardBody>
      </Card>
      {users ? (
        <Card>
          <CardHeader
            icon={<UsersThreeIcon weight="duotone" className="size-5" />}
            title={t(users.total === 1 ? "library.usersTitleOne" : "library.usersTitle", { count: users.total })}
            description={t("library.usersBody")}
            action={here ? <a className={`${LINK} text-sm`} href={`/api/v1/library/eresources/${e.id}/users/export?format=xlsx`}>{t("library.asSheet")}</a> : undefined}
          />
          <CardBody className="space-y-4">
            <ActionForm action={eResourceUsersAddAction} className="space-y-3">
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="resourceId" value={e.id} />
              <TextAreaField name="codes" label={t("library.usersCodes")} hint={t("library.usersCodesHint")} required rows={4} maxLength={50000} />
              <Button type="submit" variant="secondary">{t("library.usersAdd")}</Button>
            </ActionForm>
            {users.total > USERS_BATCH ? (
              <p className="text-sm text-fg-muted">
                {t("library.usersBatches", { size: USERS_BATCH })}{" "}
                {Array.from({ length: Math.ceil(users.total / USERS_BATCH) }, (_, i) => <a key={i} className={`${LINK} mr-3 inline-block`} href={`/api/v1/library/eresources/${e.id}/users/export?format=xlsx&batch=${i + 1}`}>{t("library.pdfPart", { from: i * USERS_BATCH + 1, to: Math.min(users.total, (i + 1) * USERS_BATCH) })}</a>)}
              </p>
            ) : null}
            {users.total === 0 ? <EmptyState className="border-0 bg-transparent py-4" title={t("library.usersNone")} description={t("library.usersNoneBody")} /> : (
              <ul id="users" className="scroll-mt-24 divide-y divide-border">
                {users.users.map((u) => (
                  <li key={u.membershipId} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium text-fg">{u.name}</span> {u.left ? <Badge tone="warn" size="sm">{t("library.userLeft")}</Badge> : null}
                      <span className="block text-xs text-fg-muted">{[u.code, u.email, t("library.givenOn", { date: day(u.givenOn, locale) })].filter(Boolean).join(" · ")}</span>
                    </span>
                    <ActionForm action={eResourceUserRemoveAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="resourceId" value={e.id} />
                      <input type="hidden" name="membershipId" value={u.membershipId} />
                      <ConfirmSubmit size="sm" variant="secondary" confirm={t("library.userRemoveConfirm", { name: u.name })} aria-label={t("library.userRemoveLabel", { name: u.name })}>{t("library.userRemove")}</ConfirmSubmit>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <Pager page={users.page} pages={users.pages} from={from} to={from + users.users.length - 1} total={users.total} hrefFor={(p) => `${back}?page=${p}#users`} labels={{ previous: t("library.previous"), next: t("library.next"), range: t("library.rangeOf", { from, to: from + users.users.length - 1, total: users.total }), pageOf: t("library.pageOf", { page: users.page, pages: users.pages }) }} />
          </CardBody>
        </Card>
      ) : null}
    </DeskFrame>
  );
}
