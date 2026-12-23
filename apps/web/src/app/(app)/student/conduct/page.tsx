import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScrollIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind, type PartyCase } from "@edulink/contracts";
import { FileLink, Typed } from "@/components/approval-points/point-card";
import { day, keyed } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { myDiscipline } from "@/lib/cases/discipline";
import { conductFor } from "@/lib/conduct";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { appealAction, replyAction, signConductAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("conduct.title"), robots: { index: false, follow: false } };
}

/** The student reads the code of conduct and signs it; and reads a notice about themselves, answers it, and appeals (24 Dec 2026). */
export default async function StudentConductPage() {
  const ctx = await requireRole("STUDENT");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, code, mine] = await Promise.all([getT(), getLocale(), conductFor(ctx), myDiscipline(ctx)]);
  const current = code.current;
  return (
    <div className="space-y-5">
      <PageHeader title={t("conduct.title")} description={t("conduct.introStudent")} />

      {mine.items.length > 0 ? (
        <section aria-labelledby="own-matters" className="space-y-4">
          <div className="space-y-1">
            <h2 id="own-matters" className="text-lg font-semibold text-fg">
              {t("discipline.mineTitle")}
            </h2>
            <p className="text-sm text-fg-muted">{t("discipline.mineIntro")}</p>
          </div>
          {mine.items.map((c) => (
            <Matter key={c.id} t={t} c={c} locale={locale} />
          ))}
        </section>
      ) : null}

      <Card>
        <CardHeader title={current ? t("conduct.version", { number: current.version }) : t("conduct.title")} description={current ? t("conduct.since", { date: day(current.firstDay, locale) }) : undefined} />
        <CardBody className="space-y-4">
          {current ? (
            <>
              {current.fileId ? <FileLink fileId={current.fileId} label={t("conduct.openFile")} /> : null}
              {current.text ? <Typed>{current.text}</Typed> : null}
              {code.mine ? (
                <p className="text-sm font-medium text-fg">{t(code.mine.how === "PAPER" ? "conduct.signedPaper" : "conduct.signedApp", { date: day(code.mine.signedOn, locale) })}</p>
              ) : (
                <ActionForm action={signConductAction} className="space-y-3">
                  <input type="hidden" name="codeId" value={current.id} />
                  <p className="text-sm text-fg-muted">{t("conduct.signIntro")}</p>
                  <Button type="submit">{t("conduct.sign")}</Button>
                </ActionForm>
              )}
            </>
          ) : (
            <EmptyState icon={<ScrollIcon weight="duotone" />} title={t("conduct.noneTitle")} description={t("conduct.noneBody")} />
          )}
        </CardBody>
      </Card>

      {code.versions.map((v) => (
        <Card key={v.id}>
          <CardHeader title={t("conduct.version", { number: v.version })} description={t("conduct.since", { date: day(v.firstDay, locale) })} />
          <CardBody className="space-y-3">
            <Badge>{t("conduct.upcoming")}</Badge>
            {v.fileId ? <FileLink fileId={v.fileId} label={t("conduct.openFile")} /> : null}
            {v.text ? <Typed>{v.text}</Typed> : null}
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

/** One matter as the student reads it, with what they may still write. */
function Matter({ t, c, locale }: { t: Translate; c: PartyCase; locale: string }) {
  const tt = keyed(t);
  return (
    <Card>
      <CardHeader title={t("discipline.matter", { reference: c.reference })} description={t("discipline.receivedLine", { date: day(c.receivedOn, locale) })} action={<Badge tone={c.state === "RESOLVED" ? "ok" : "neutral"}>{tt(`discipline.state.${c.state}`)}</Badge>} />
      <CardBody className="space-y-5">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-fg">{t("discipline.mineCharge")}</h3>
          <Typed>{c.text}</Typed>
        </div>
        <ol className="divide-y divide-border">
          {c.steps.map((s, i) => (
            <li key={`${s.code}-${i}`} className="space-y-1.5 py-3 text-sm first:pt-0">
              <p>
                <span className="font-medium text-fg">{s.code === "ANSWER" ? t("discipline.replyTitle") : tt(`discipline.step.${s.code}`)}</span> <span className="text-fg-muted">{day(s.on, locale)}</span>
              </p>
              {s.note ? <Typed>{s.note}</Typed> : null}
              {s.code === "HEARING" ? <p className="text-fg-muted">{t("discipline.heardLine")}</p> : null}
              {s.fileId ? <FileLink fileId={s.fileId} label={t("discipline.paper")} /> : null}
            </li>
          ))}
        </ol>
        {c.finding ? (
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-fg">{t("discipline.findingTitle")}</h3>
            <p className="text-sm text-fg">{tt(`discipline.finding.${c.finding}`)}</p>
          </div>
        ) : null}
        {c.orders.length > 0 ? (
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-fg">{t("discipline.ordersTitle")}</h3>
            <ul className="divide-y divide-border">
              {c.orders.map((o, i) => (
                <li key={i} className="space-y-1.5 py-3 text-sm first:pt-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-fg">{tt(`discipline.action.${o.actionCode}`)}</span>
                    <Badge>{tt(`discipline.orderState.${o.state}`)}</Badge>
                    {o.fromOn && o.toOn ? <span className="text-fg-muted">{t("discipline.period", { from: day(o.fromOn, locale), to: day(o.toOn, locale) })}</span> : null}
                  </div>
                  {o.note ? <Typed>{o.note}</Typed> : null}
                  {o.reasons ? <Typed>{o.reasons}</Typed> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {c.mayReply ? (
          <ActionForm action={replyAction} className="space-y-4">
            <input type="hidden" name="caseId" value={c.id} />
            <TextAreaField label={t("discipline.replyTitle")} name="text" hint={t("discipline.replyHint")} minLength={2} maxLength={8000} required />
            <FileField label={t("discipline.addPaper")} name="file" accept="application/pdf,image/*" />
            <Button type="submit">{t("discipline.sendReply")}</Button>
          </ActionForm>
        ) : null}
        {c.mayAppeal ? (
          <ActionForm action={appealAction} className="space-y-4">
            <input type="hidden" name="caseId" value={c.id} />
            <TextAreaField label={t("discipline.myAppealTitle")} name="note" hint={t("discipline.myAppealHint")} minLength={2} maxLength={4000} required />
            <FileField label={t("discipline.addPaper")} name="file" accept="application/pdf,image/*" />
            <Button type="submit">{t("discipline.sendAppeal")}</Button>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
