import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { AccessError } from "@/lib/access-error";
import { approvalCourses, oneApproval, sessionChoices } from "@/lib/approvals";
import { formatDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { withdrawLetterAction } from "../actions";
import { LetterForm } from "../letter-form";
import { daysWords, pointsWords, seatsWords, sessionsWords, STATE_TONE, word } from "../words";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("approvals.detailTitle"), robots: { index: false, follow: false } };
}

/** One entry of the register (24 Dec 2026): read by the principal, put right or withdrawn by the office and the quality coordinator. */
export default async function LetterPage({ params }: { params: Promise<{ approvalId: string }> }) {
  const ctx = await requireRole("ADMIN", "IQAC", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const { approvalId } = await params;
  const [t, locale, letter] = await Promise.all([
    getT(),
    getLocale(),
    oneApproval(ctx, approvalId).catch((error: unknown) => {
      if (error instanceof AccessError && error.code === "NOT_FOUND") return null;
      throw error;
    }),
  ]);
  if (!letter) notFound();
  const mayWrite = ctx.role !== "PRINCIPAL" && letter.state !== "WITHDRAWN";
  const [courses, choices] = mayWrite ? await Promise.all([approvalCourses(ctx), sessionChoices(ctx)]) : [[], { now: 0, sessions: [] }];
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const facts: [string, string | null][] = [
    [t("approvals.fieldBody"), word(t, "body", letter.body)],
    [t("approvals.fieldPurpose"), word(t, "purpose", letter.purpose)],
    [t("approvals.colSession"), sessionsWords(t, letter)],
    [t("approvals.fieldApplicationNumber"), letter.applicationNumber],
    [t("approvals.fieldAppliedOn"), letter.appliedOn && day(letter.appliedOn)],
    [t("approvals.fieldLetterNumber"), letter.letterNumber],
    [t("approvals.fieldLetterDate"), letter.letterDate && day(letter.letterDate)],
    [t("approvals.fieldValidUntil"), letter.validUntil && [day(letter.validUntil), letter.daysLeft === null ? null : daysWords(t, letter.daysLeft)].filter(Boolean).join(" · ")],
    [t("approvals.colSeats"), seatsWords(letter) || null],
    [t("approvals.fieldNote"), letter.note || null],
    [t("approvals.colWithdrawnReason"), letter.withdrawnReason],
  ];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={letter.title || word(t, "kind", letter.kind)} description={letter.title ? word(t, "kind", letter.kind) : undefined} back={{ href: "/admin/approvals", label: t("approvals.back") }} />
      <Card>
        <CardHeader title={t("approvals.detailTitle")} action={<Badge tone={STATE_TONE[letter.state] ?? "neutral"}>{word(t, "state", letter.state)}</Badge>} />
        <CardBody className="space-y-3 text-sm">
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[14rem_1fr]">
            {facts.map(([name, value]) =>
              value ? (
                <div key={name} className="contents">
                  <dt className="text-fg-muted">{name}</dt>
                  <dd className="min-w-0 break-words whitespace-pre-line">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
          {letter.fileId ? (
            <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/api/files/${letter.fileId}`} target="_blank" rel="noreferrer">
              {t("approvals.openPaper")}
            </a>
          ) : (
            <p className="text-fg-muted">{t("approvals.noPaper")}</p>
          )}
          <Link className="flex min-h-11 items-center text-accent-strong underline" href={`/admin/approvals/points?approvalId=${letter.id}`}>
            {[t("approvalPoints.title"), letter.openPoints ? pointsWords(t, letter.openPoints) : null].filter(Boolean).join(" · ")}
          </Link>
        </CardBody>
      </Card>
      {mayWrite ? (
        <>
          <Card>
            <CardHeader title={t("approvals.changeTitle")} description={t("approvals.changeBody")} />
            <CardBody>
              <LetterForm letter={letter} courses={courses} sessions={choices.sessions} now={choices.now} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("approvals.withdrawTitle")} description={t("approvals.withdrawBody")} />
            <CardBody>
              <ActionForm action={withdrawLetterAction} className="space-y-3">
                <input type="hidden" name="approvalId" value={letter.id} />
                <TextField name="reason" required minLength={4} maxLength={400} label={t("approvals.withdrawReason")} />
                <ConfirmSubmit variant="danger" size="sm" confirm={t("approvals.withdrawConfirm")}>
                  {t("approvals.withdraw")}
                </ConfirmSubmit>
              </ActionForm>
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
