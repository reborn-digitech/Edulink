import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, EyeIcon } from "@phosphor-icons/react/ssr";
import { requireUser, AccessError } from "@/lib/tenancy";
import { getMentorship } from "@/lib/mentoring";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { MentorPanel } from "./panel";
import { getT } from "@/lib/i18n/server";
import { PersonLink } from "@/components/person-link";
import { PageHeader } from "@/components/ui/page-header";
import { birthdateNotOnRecordText } from "@/components/birthdate-not-on-record";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
  title: t("meta.mentoring"),
  robots: { index: false, follow: false },
};
}

export default async function MentorThreadPage({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  const t = await getT();
  const ctx = await requireUser();
  const { threadId } = await params;

  let thread;
  try {
    thread = await getMentorship(ctx, threadId);
  } catch (error) {
    if (error instanceof AccessError && error.key === "access.mentorshipIsTheStudents")
      return (
        <EmptyState
          heading="h1"
          title={t("mentoring.studentsOwnTitle")}
          description={t("access.mentorshipIsTheStudents")}
          action={<Button asChild size="sm" variant="secondary"><Link href="/parent">{t("mentoring.studentsOwnBack")}</Link></Button>}
        />
      );
    if (error instanceof AccessError) notFound();
    throw error;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link
        href="/mentoring"
        className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeftIcon weight="bold" className="size-4" />
        {t("mentoring.all")}
      </Link>

      <PageHeader title={<><PersonLink membershipId={thread.studentMembershipId} name={thread.studentName} /> &amp; {thread.expertName}</>} description={thread.purpose} />

      {/* Said to EVERY reader, including the child, before they read a word.
          Nobody should discover afterwards that their messages were visible. */}
      <p className="flex items-start gap-2 rounded-[var(--radius-md)] border border-border bg-surface-muted p-3 text-xs text-fg-muted">
        <EyeIcon weight="bold" className="mt-0.5 size-4 shrink-0" />
        <span>
          {/* An adult at a college decides which guardians read, and reads here who does now (22 Dec 2026). */}
          {thread.sharedWith ? (
            <>
              {t("mentoring.ownNote", { school: thread.schoolName })}{" "}
              {thread.sharedWith.length > 0 ? t("mentoring.ownSharedWith", { names: thread.sharedWith.join(", ") }) : t("mentoring.ownSharedNone")}{" "}
              <Link href="/student/consent" className="font-medium text-accent hover:underline">
                {t("consent.title")}
              </Link>
            </>
          ) : (
            t(thread.studentDecides ? "mentoring.notPrivateAdult" : "mentoring.notPrivateNote", { name: thread.studentName, school: thread.schoolName })
          )}
        </span>
      </p>

      {thread.awaitingConsent && (
        <Badge tone="warn" size="sm">
          {t(thread.studentDecides ? (thread.canAgree ? "mentoring.awaitingYou" : "mentoring.awaitingStudent") : "mentoring.awaitingGuardian")}
        </Badge>
      )}
      {thread.birthdateNotOnRecord && <p className="text-sm text-fg-muted">{birthdateNotOnRecordText(thread.birthdateNotOnRecord, t)}</p>}
      {thread.status === "CLOSED" && (
        <Badge tone="neutral" size="sm">{t("mentoring.ended")}</Badge>
      )}

      <Card>
        <CardBody className="pt-5">
          <MentorPanel
            threadId={thread.id}
            canPost={thread.canPost}
            awaitingConsent={thread.awaitingConsent}
            canAgree={thread.canAgree}
            ownWord={thread.studentDecides}
            canClose={thread.canEnd}
            closed={thread.status === "CLOSED"}
            messages={thread.messages.map((m) => ({
              id: m.id,
              body: m.body,
              createdAt: m.createdAt.toISOString(),
              authorName: m.authorName,
              mine: m.mine,
            }))}
          />
        </CardBody>
      </Card>
    </div>
  );
}
