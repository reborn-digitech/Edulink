import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadSimpleIcon, PaperPlaneTiltIcon, ShieldCheckIcon } from "@phosphor-icons/react/ssr";
import { DATA_REQUEST_KINDS, NOTICE_PARTS, NOTICE_VERSION, type MyData, type MyDataRequest } from "@edulink/contracts";
import { NoticeShown } from "@/components/privacy/notice-shown";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { POINT_STAFF } from "@/lib/approval-points";
import { myData } from "@/lib/data-requests";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/tenancy";
import { askAboutDataAction, withdrawRequestAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("dataPrivacy.title"), robots: { index: false, follow: false } };
}

const LINK = "inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4";

/**
 * MY DATA AT THE COLLEGE (29 December 2026): the privacy notice, a copy to take, what to ask the college, and what it
 * answered. Under /account, as it is the person's own: somebody who has left the college still has data there.
 */
export default async function MyDataPage() {
  const ctx = await requireUser();
  const [t, locale, mine] = await Promise.all([getT(), getLocale(), myData(ctx)]);
  if (mine.colleges.length === 0) notFound();
  const staff = (POINT_STAFF as readonly string[]).includes(ctx.role ?? "") && mine.colleges.some((c) => c.schoolId === ctx.schoolId);
  const version = formatDateKey(NOTICE_VERSION, { dateStyle: "medium" }, locale);
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={t("dataPrivacy.title")} description={t("dataPrivacy.intro")} />
      {mine.colleges.some((c) => c.seenAt === null) ? <NoticeShown version={NOTICE_VERSION} language={locale} /> : null}
      <Card>
        <CardHeader icon={<ShieldCheckIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.noticeTitle")} description={mine.colleges.map((c) => c.name).join(" · ")} />
        <CardBody className="space-y-4 text-sm">
          {NOTICE_PARTS.map((part) => (
            <section key={part} className="space-y-1">
              <h3 className="font-semibold text-fg">{t(`dataPrivacy.notice.${part}`)}</h3>
              <p className="text-fg-muted">{t(`dataPrivacy.notice.${part}Body`)}</p>
            </section>
          ))}
          <p className="text-xs text-fg-muted">{t("dataPrivacy.noticeVersion", { date: version })}</p>
          <Link href="/privacy" className={LINK}>
            {t("dataPrivacy.fullPolicy")}
          </Link>
        </CardBody>
      </Card>
      {ctx.role === "STUDENT" || (ctx.role === "PARENT" && mine.colleges.some((c) => c.children.length > 0)) ? (
        <Card>
          <CardHeader icon={<DownloadSimpleIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.copyTitle")} description={t("dataPrivacy.copyBody")} />
          <CardBody>
            {ctx.role === "STUDENT" ? (
              <Button asChild size="sm" variant="secondary" icon={<DownloadSimpleIcon weight="bold" />}>
                <a href="/api/v1/family/export" download>
                  {t("exports.download")}
                </a>
              </Button>
            ) : (
              <Link href="/parent/settings" className={LINK}>
                {t("dataPrivacy.copyParent")}
              </Link>
            )}
          </CardBody>
        </Card>
      ) : null}
      {staff ? (
        <Card>
          <CardHeader icon={<DownloadSimpleIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.copyTitle")} description={t("dataPrivacy.copyStaffBody")} />
          <CardBody>
            <Button asChild size="sm" variant="secondary" icon={<DownloadSimpleIcon weight="bold" />}>
              <a href="/api/v1/privacy/copy" download>
                {t("exports.download")}
              </a>
            </Button>
          </CardBody>
        </Card>
      ) : null}
      <Ask t={t} mine={mine} />
      <Card>
        <CardHeader title={t("dataPrivacy.mineTitle")} />
        <CardBody className="text-sm">
          {mine.requests.length === 0 ? (
            <p className="text-fg-muted">{t("dataPrivacy.mineNone")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {mine.requests.map((r) => (
                <Asked key={r.id} t={t} locale={locale} r={r} college={mine.colleges.length > 1} />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      {mine.askedAboutMe?.length ? (
        <Card data-testid="asked-about-me">
          <CardHeader title={t("dataPrivacy.guardianTitle")} description={t("dataPrivacy.guardianBody")} />
          <CardBody className="text-sm">
            <ul className="divide-y divide-border">
              {mine.askedAboutMe.map((r) => (
                <Asked key={r.id} t={t} locale={locale} r={r} college={mine.colleges.length > 1} by={r.askedBy ? t("dataPrivacy.askedBy", { name: r.askedBy }) : t("dataPrivacy.askedByGone")} />
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function Ask({ t, mine }: { t: Translate; mine: MyData }) {
  const several = mine.colleges.length > 1;
  const at = (who: string, college: string) => (several ? t("dataPrivacy.atCollege", { who, college }) : who);
  const whom = mine.colleges.flatMap((c) => [{ value: c.schoolId, label: at(t("dataPrivacy.me"), c.name) }, ...c.children.map((k) => ({ value: `${c.schoolId}:${k.studentMembershipId}`, label: at(k.name, c.name) }))]);
  return (
    <Card>
      <CardHeader icon={<PaperPlaneTiltIcon weight="duotone" className="size-5" />} title={t("dataPrivacy.askTitle")} description={t("dataPrivacy.askIntro")} />
      <CardBody>
        <ActionForm action={askAboutDataAction} className="space-y-3">
          {whom.length > 1 ? (
            <SelectField name="who" label={t("dataPrivacy.fieldWho")} defaultValue={whom[0]!.value}>
              {whom.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </SelectField>
          ) : (
            <input type="hidden" name="who" value={whom[0]!.value} />
          )}
          <SelectField name="kind" label={t("dataPrivacy.fieldKind")} defaultValue="ACCESS">
            {DATA_REQUEST_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`dataPrivacy.kind.${k}`)}
              </option>
            ))}
          </SelectField>
          <TextAreaField name="words" label={t("dataPrivacy.fieldWords")} hint={t("dataPrivacy.fieldWordsHint")} maxLength={1000} />
          <Button type="submit">{t("dataPrivacy.ask")}</Button>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

/** `by`: who asked, where that was a guardian of the reader; only who asked takes it back. */
function Asked({ t, locale, r, college, by }: { t: Translate; locale: string; r: MyDataRequest; college: boolean; by?: string }) {
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  return (
    <li className="space-y-1 py-3" data-testid={`request-${r.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{t(`dataPrivacy.kind.${r.kind}`)}</span>
        <Badge tone={r.status === "OPEN" ? "warn" : r.status === "ANSWERED" ? "ok" : "neutral"}>{t(`dataPrivacy.status.${r.status}`)}</Badge>
      </div>
      {college ? <p className="text-fg-muted">{r.college}</p> : null}
      {by ? <p>{by}</p> : null}
      {r.about ? <p>{t("dataPrivacy.about", { name: r.about })}</p> : null}
      {r.words ? <p className="whitespace-pre-wrap break-words">{r.words}</p> : null}
      <p className="text-fg-muted">
        {t("dataPrivacy.receivedOn", { date: day(r.receivedOn) })}
        {" · "}
        {r.status !== "OPEN" ? t("dataPrivacy.closedOn", { date: day(r.answeredOn ?? r.receivedOn) }) : r.dueOn ? t("dataPrivacy.dueOn", { date: day(r.dueOn) }) : t("dataPrivacy.noDueYet")}
      </p>
      {r.note ? <p className="whitespace-pre-wrap break-words">{t("dataPrivacy.answer", { note: r.note })}</p> : null}
      {r.note === null && (r.status === "ANSWERED" || r.status === "REFUSED") ? <p>{t("dataPrivacy.answerTheirs")}</p> : null}
      {r.status === "OPEN" && !by ? (
        <ActionForm action={withdrawRequestAction}>
          <input type="hidden" name="requestId" value={r.id} />
          <Button type="submit" size="sm" variant="secondary" aria-label={`${t("dataPrivacy.withdraw")}: ${t(`dataPrivacy.kind.${r.kind}`)}`}>
            {t("dataPrivacy.withdraw")}
          </Button>
        </ActionForm>
      ) : null}
    </li>
  );
}
