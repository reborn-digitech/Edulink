import type { Metadata } from "next";
import Link from "next/link";
import { EnvelopeOpenIcon, MagnifyingGlassIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { isCollegeKind, missingOnPaper } from "@edulink/contracts";
import { institutionKindOf } from "@/lib/modules";
import { raggingOrderStands } from "@/lib/cases/ragging-order";
import { templatesView } from "@/lib/certificates";
import { RAGGING_CERTIFICATE_KINDS } from "@/lib/certificate-rules";
import { completionState } from "@/lib/college-records";
import { headsShortWords } from "@/lib/academics-credits";
import { officeRequest, officeRequests } from "@/lib/certificate-requests";
import { pupilRecordFor } from "@/lib/pupil-records";
import { signerReadiness } from "@/lib/signatures";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/lib/i18n/server";
import { schoolZone } from "@/lib/school-zone";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { CERTIFICATE_KIND_KEY } from "@/components/certificates/labels";
import { IssueForm } from "./issue-form";
import { RequestQueue } from "./request-queue";
import { fieldClass } from "@/components/ui/field-class";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("certificates.issueTitle") };
}

const CUID = /^c[a-z0-9]{20,}$/;
const PUPIL_LIMIT = 300;

/**
 * Issuing one certificate: the pupil, the template, and what the record
 * lacks before the paper is numbered. The pupil is chosen from the roll —
 * a search box narrows a big school's list to a name or a code — and the
 * choice lives in the URL so the page can look the record up and say, before
 * the serial is spent, which rows would print as a dash. A family's request
 * (`requestId`, from the queue above the form or the office's notification)
 * chooses the pupil and the kind's first template and carries its purpose
 * into the form; issuing then answers the request.
 */
export default async function IssueCertificatePage({ searchParams }: { searchParams: Promise<{ membershipId?: string; templateId?: string; requestId?: string; kind?: string; q?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  const t = await getT();
  const { membershipId: requestedPupil, templateId: requestedTemplate, requestId: requestedRequest, kind: requestedKind, q: rawQuery } = await searchParams;
  const q = rawQuery?.trim().slice(0, 80) ?? "";

  // A request that is no longer pending has been answered or taken back:
  // the page then behaves as if the id were not there.
  const requestRow = requestedRequest && CUID.test(requestedRequest) ? await officeRequest(ctx, requestedRequest) : null;
  const request = requestRow?.status === "PENDING" ? requestRow : null;
  const requested = requestedPupil ?? request?.studentMembershipId;
  const kind = request?.kind ?? requestedKind;

  const [view, queue, zone, pupils] = await Promise.all([
    templatesView(ctx),
    officeRequests(ctx),
    schoolZone(ctx.schoolId),
    db.membership.findMany({
      where: {
        schoolId: ctx.schoolId,
        role: "STUDENT",
        status: "ACTIVE",
        leftAt: null,
        ...(q ? { OR: [{ user: { name: { contains: q, mode: "insensitive" } } }, { user: { preferredName: { contains: q, mode: "insensitive" } } }, { studentCode: { contains: q, mode: "insensitive" } }] } : {}),
      },
      select: { id: true, studentCode: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } },
      orderBy: [{ user: { name: "asc" } }],
      take: PUPIL_LIMIT,
    }),
  ]);
  // A pupil's papers only: an appointment letter goes to a member of staff, on /admin/certificates/appointments (risks batch 5A).
  const templates = view.templates.filter((x) => x.active && x.kind !== "APPOINTMENT");
  const selectedId = requested && CUID.test(requested) ? requested : "";
  const templateId =
    requestedTemplate && templates.some((x) => x.id === requestedTemplate) ? requestedTemplate : (templates.find((x) => x.kind === kind)?.id ?? templates[0]?.id ?? "");

  // The chosen pupil may be outside the search's page; the record names them anyway.
  let record: Awaited<ReturnType<typeof pupilRecordFor>> | null = null;
  if (selectedId) {
    try {
      record = await pupilRecordFor(ctx, selectedId);
    } catch {
      record = null;
    }
  }
  const options = pupils.map((p) => ({ id: p.id, name: p.user.preferredName ?? p.user.name, code: p.studentCode, className: p.enrollments[0]?.class.name ?? null }));
  if (record && !options.some((o) => o.id === record!.studentMembershipId)) {
    options.unshift({ id: record.studentMembershipId, name: record.studentName, code: record.studentCode, className: record.className });
  }
  // Will the chosen template's lines print? A signer with no picture on file prints a bare line (10 Oct 2026).
  const chosenTemplate = view.templates.find((x) => x.id === templateId) ?? null;
  const missingLabels = record && chosenTemplate ? missingOnPaper(record.missing, chosenTemplate).map((f) => t(`pupilRecord.${f}` as TranslationKey)) : [];
  const college = isCollegeKind(await institutionKindOf(ctx.schoolId));
  const completion = college && record && chosenTemplate ? await completionState(ctx.schoolId, record.studentMembershipId, chosenTemplate.kind) : null;
  const asksRagging = college && chosenTemplate !== null && RAGGING_CERTIFICATE_KINDS.includes(chosenTemplate.kind);
  const readiness = chosenTemplate ? await signerReadiness(ctx, chosenTemplate.layout) : { lines: [], sealMissing: false };
  const side = (slot: "LEFT" | "RIGHT") => t(slot === "LEFT" ? "certificates.sideLeft" : "certificates.sideRight");
  const roleWord = (role: string) => t(role === "ADMIN" ? (college ? "role.collegeAdmin" : "role.admin") : college ? "iqac.designation.PRINCIPAL" : "role.principal");
  const signatureWarnings = [
    ...readiness.lines.filter((l) => !l.onFile).map((l) => (l.mine ? t("certificates.signatureMine", { side: side(l.slot) }) : t("certificates.signatureOther", { side: side(l.slot), role: roleWord(l.role) }))),
    ...(readiness.sealMissing ? [t("certificates.sealMissing")] : []),
  ];

  // The card is built once and placed by the page: first when a request was chosen from the queue (the
  // handoff of 10 Oct 2026 looked dead while the card sat under a long queue), under the queue otherwise.
  const formCard =
    templates.length === 0 ? (
        <EmptyState
          title={t("certificates.noTemplates")}
          description={t("certificates.noTemplatesBody")}
          action={
            <Button asChild size="sm">
              <Link href="/admin/certificates/new">{t("certificates.newTemplate")}</Link>
            </Button>
          }
        />
      ) : (
        <Card id="issue" className="scroll-mt-24" data-testid="issue-card">
          <CardBody className="space-y-4 pt-5">
            {/* The search is a plain GET so the list it narrows is the server's own. */}
            <form method="get" action="/admin/certificates/issue#issue" className="flex flex-wrap items-end gap-2">
              {templateId && <input type="hidden" name="templateId" value={templateId} />}
              {selectedId && <input type="hidden" name="membershipId" value={selectedId} />}
              {request && <input type="hidden" name="requestId" value={request.id} />}
              <label className="min-w-0 flex-1 basis-56">
                <span className="block text-sm font-medium text-fg">{t("certificates.findPupil")}</span>
                <input
                  type="search"
                  name="q"
                  defaultValue={q}
                  maxLength={80}
                  autoComplete="off"
                  className={fieldClass("mt-1.5")}
                />
              </label>
              <Button type="submit" variant="secondary" icon={<MagnifyingGlassIcon weight="bold" />}>
                {t("common.searchLabel")}
              </Button>
            </form>

            {request && (
              <div className="flex flex-wrap items-start gap-2 rounded-[var(--radius-md)] border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent-strong" data-testid="from-request">
                <EnvelopeOpenIcon weight="fill" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {t("certificateRequests.fromRequest", { name: request.studentName, kind: t(CERTIFICATE_KIND_KEY[request.kind]), purpose: request.purpose })}{" "}
                  <Link href="/admin/certificates/issue" className="font-semibold underline underline-offset-2" data-testid="back-to-queue">
                    {t("certificateRequests.backToQueue")}
                  </Link>
                </span>
              </div>
            )}

            {signatureWarnings.length > 0 && (
              <div className="flex flex-wrap items-start gap-2 rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn" data-testid="signature-warning">
                <WarningIcon weight="fill" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {signatureWarnings.join(" ")}{" "}
                  <Link href="/admin/signatures" className="font-semibold underline underline-offset-2">
                    {t("certificates.signaturesLink")}
                  </Link>
                </span>
              </div>
            )}

            {record && missingLabels.length > 0 && (
              <div className="flex flex-wrap items-start gap-2 rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn" data-testid="missing-warning">
                <WarningIcon weight="fill" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {t("certificates.missingWarning", { fields: missingLabels.join(", ") })}{" "}
                  <Link href={`/admin/records/${record.studentMembershipId}`} className="font-semibold underline underline-offset-2">
                    {t("certificates.fillRecord")}
                  </Link>
                </span>
              </div>
            )}

            <IssueForm
              key={request?.id ?? "plain"}
              pupils={options}
              templates={templates.map((x) => ({ id: x.id, name: x.name, kind: x.kind }))}
              selectedId={record?.studentMembershipId ?? selectedId}
              templateId={templateId}
              asksRagging={asksRagging}
              raggingOrder={asksRagging && record !== null && (await raggingOrderStands(ctx.schoolId, record.studentMembershipId))}
              earlierTerms={completion?.state === "EARLIER_TERMS" ? { earned: completion.earned, needed: completion.needed, courses: completion.courses, ...(completion.heads.length ? { heads: headsShortWords(t, completion.heads) } : {}) } : null}
              query={q}
              requestId={request?.id}
              purpose={request?.purpose ?? ""}
            />
          </CardBody>
        </Card>
      );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("certificates.issueTitle")} description={t("certificates.issueIntro")} back={{ href: "/admin/certificates", label: t("certificates.title") }} />
      {request ? (
        <>
          {formCard}
          <RequestQueue items={queue.items} pending={queue.pending} excludeId={request.id} zone={zone} />
        </>
      ) : (
        <>
          <RequestQueue items={queue.items} pending={queue.pending} zone={zone} />
          {formCard}
        </>
      )}
    </div>
  );
}
