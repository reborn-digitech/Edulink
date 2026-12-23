import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/tenancy";
import { getLocale, getT } from "@/lib/i18n/server";
import { peopleToName, pointDetail, POINT_READERS } from "@/lib/approval-points";
import { schoolZone } from "@/lib/school-zone";
import { todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField } from "@/components/ui/field";
import { ActionForm } from "@/components/ui/action-form";
import { PointDays } from "@/components/approval-points/dates";
import { PointLine, ReplyText, Typed } from "@/components/approval-points/point-card";
import { askAgainAction, changePointAction, closePointAction, sentPointAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("approvalPoints.title"), robots: { index: false, follow: false } };
}

/** One point: what is asked, who answers, the reply, and what the office does with it. */
export default async function PointPage({ params }: { params: Promise<{ pointId: string }> }) {
  const ctx = await requireRole(...POINT_READERS);
  const [t, locale, { pointId }] = await Promise.all([getT(), getLocale(), params]);
  const { point: p, earlier, nextId, asker, canWrite } = await pointDetail(ctx, pointId);
  const writable = canWrite && !p.closedOn;
  const [people, zone] = await Promise.all([writable ? peopleToName(ctx) : [], schoolZone(ctx.schoolId)]);
  const today = todayKey(zone);
  const link = "inline-flex min-h-11 items-center text-sm text-accent-strong underline";
  const id = <input type="hidden" name="pointId" value={p.id} />;
  return (
    <div className="space-y-5">
      <PageHeader title={t("approvalPoints.fieldText")} back={{ href: "/admin/approvals/points", label: t("approvalPoints.back") }} />
      <Card>
        <CardBody className="space-y-3 pt-5">
          <PointLine t={t} p={p} locale={locale} />
          <Typed>{p.text}</Typed>
          <p className="break-words text-sm text-fg-muted">{p.parent.href ? <Link className={link} href={p.parent.href}>{p.parent.label}</Link> : p.parent.label}</p>
          <p className="text-sm">{p.ownerName ? t("approvalPoints.answersLine", { name: p.ownerName }) : t(writable ? "approvalPoints.nameAnother" : "approvalPoints.nobodyNamed")}</p>
          {nextId ? (
            <Link className={link} href={`/admin/approvals/points/${nextId}`}>
              {t("approvalPoints.seeNext")}
            </Link>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("approvalPoints.replyTitle")} />
        <CardBody>
          <ReplyText t={t} p={p} locale={locale} />
        </CardBody>
      </Card>
      {writable ? (
        <>
          {p.reply ? (
            <Card>
              <CardHeader title={t("approvalPoints.sentTitle")} description={t("approvalPoints.sentIntro")} />
              <CardBody>
                <ActionForm action={sentPointAction} className="grid gap-4 sm:grid-cols-2">
                  {id}
                  <DateField label={t("approvalPoints.fieldSent")} name="sentOn" defaultValue={p.sentOn ?? today} max={today} required />
                  <div className="flex items-end">
                    <Button type="submit">{t("approvalPoints.sent")}</Button>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title={t("approvalPoints.closeTitle")} />
            <CardBody>
              <ActionForm action={closePointAction} className="grid gap-4 sm:grid-cols-2">
                {id}
                <SelectField label={t("approvalPoints.fieldResult")} name="result" defaultValue="ACCEPTED">
                  <option value="ACCEPTED">{t("approvalPoints.result.ACCEPTED")}</option>
                  <option value="DROPPED">{t("approvalPoints.result.DROPPED")}</option>
                </SelectField>
                <DateField label={t("approvalPoints.fieldClosed")} name="closedOn" defaultValue={today} max={today} required />
                <div>
                  <ConfirmSubmit confirm={t("approvalPoints.closeConfirm")}>{t("approvalPoints.close")}</ConfirmSubmit>
                </div>
              </ActionForm>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("approvalPoints.againTitle")} description={t("approvalPoints.againIntro")} />
            <CardBody>
              <ActionForm action={askAgainAction} className="grid gap-4 sm:grid-cols-2">
                {id}
                <TextAreaField label={t("approvalPoints.fieldAgainText")} name="againText" maxLength={2000} required className="sm:col-span-2" />
                <PointDays kind={p.kind} asker={asker} today={today} />
                <div>
                  <ConfirmSubmit variant="secondary" confirm={t("approvalPoints.closeConfirm")}>
                    {t("approvalPoints.again")}
                  </ConfirmSubmit>
                </div>
              </ActionForm>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("approvalPoints.changeTitle")} description={t("approvalPoints.changeIntro")} />
            <CardBody>
              <ActionForm action={changePointAction} className="grid gap-4 sm:grid-cols-2">
                {id}
                <TextAreaField label={t("approvalPoints.fieldText")} name="text" defaultValue={p.text} maxLength={2000} required className="sm:col-span-2" />
                <DateField label={t("approvalPoints.fieldDue")} name="dueOn" defaultValue={p.dueOn ?? ""} />
                <SelectField label={t("approvalPoints.fieldOwner")} name="ownerMembershipId" hint={t("approvalPoints.fieldOwnerHint")} defaultValue={p.ownerMembershipId ?? ""}>
                  <option value="">{t("approvalPoints.nobodyYet")}</option>
                  {people.map((x) => (
                    <option key={x.membershipId} value={x.membershipId}>{`${x.name} (${x.role})`}</option>
                  ))}
                </SelectField>
                <div>
                  <Button type="submit" variant="secondary">
                    {t("approvalPoints.change")}
                  </Button>
                </div>
              </ActionForm>
            </CardBody>
          </Card>
        </>
      ) : null}
      {earlier.length ? (
        <Card>
          <CardHeader title={t("approvalPoints.earlierTitle")} />
          <CardBody>
            <ul className="divide-y divide-border">
              {earlier.map((e) => (
                <li key={e.id} className="space-y-2 py-4 first:pt-0">
                  <PointLine t={t} p={e} locale={locale} />
                  <Typed>{e.text}</Typed>
                  <h3 className="text-sm font-semibold text-fg">{t("approvalPoints.replyTitle")}</h3>
                  <ReplyText t={t} p={e} locale={locale} />
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
