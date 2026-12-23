import type { Metadata } from "next";
import Link from "next/link";
import { HandshakeIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/tenancy";
import { notFound } from "next/navigation";
import { isCollegeKind } from "@/lib/institution";
import { menuKinds } from "@/lib/school-only-page";
import { accessTo } from "@/lib/platform-features";
import { PlanCard } from "@/components/plan-card";
import {
  MAX_OPEN_REQUESTS,
  adultsDecideFor,
  listMentorRequests,
  listMentorships,
  pairingOptions,
  requestableExperts,
} from "@/lib/mentoring";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { EmptyState } from "@/components/ui/states";

/**
 * The thread's lifecycle, in the reader's words. PENDING_CONSENT never reaches
 * this table — the awaitingConsent branch above the Badge names it first.
 */
const MENTOR_STATUS_KEY: Partial<Record<string, TranslationKey>> = {
  ACTIVE: "mentoring.statusActive",
  CLOSED: "mentoring.statusClosed",
  REQUESTED: "mentoring.statusRequested",
};
import { PairForm } from "./pair-form";
import { AskForm } from "./ask-form";
import { RequestQueue } from "./request-queue";
import { getRelativeTime, getT } from "@/lib/i18n/server";
import { PersonLink } from "@/components/person-link";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { PageHeader } from "@/components/ui/page-header";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("meta.mentoring") };
}

/**
 * Mentoring, from whichever side you are on.
 *
 * ONE PAGE FOR ALL FOUR READERS — expert, pupil, guardian and staff — because
 * the list they should see is the same list filtered by who they are, and
 * `listMentorships` does that filtering from the session. A separate page per
 * role would be four places for the visibility rule to drift.
 */
export default async function MentoringPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status: rawStatus } = await searchParams;
  const t = await getT();
  const ctx = await requireUser();
  // Signing up with an expert, for this person (decision 0012, decision 3 and point 21): open; behind a plan they do
  // not hold, a pupil's plan card under the ask's own heading, where the ask would be; or hidden from them at their
  // school, nothing of it. The mentorships already theirs are drawn whatever the plan, as their doors answer them
  // (18 Dec 2026); with none, the card alone, or a page that is not found where the feature is hidden.
  const access = await accessTo(["EXPERT_SESSIONS"], ctx);
  if (access.state === "off") notFound();
  const signUp = access.state === "open";
  const isStaff = signUp && (ctx.role === "ADMIN" || ctx.role === "TEACHER");
  // Reviewing requests is the ADMIN's and the PRINCIPAL's, not every teacher's
  // — a pupil asking an outside adult into their life is a school-level
  // decision. `listMentorRequests` enforces it; this only decides what to fetch.
  const reviews = signUp && (ctx.role === "ADMIN" || ctx.role === "PRINCIPAL");

  const [threads, options, askable, requests] = await Promise.all([
    listMentorships(ctx),
    isStaff ? pairingOptions(ctx) : Promise.resolve({ experts: [], pupils: [] }),
    signUp ? requestableExperts(ctx) : Promise.resolve([]),
    reviews ? listMentorRequests(ctx) : Promise.resolve([]),
  ]);
  if (!signUp && threads.length === 0) {
    if (access.state === "plan") return <PlanCard plan={access.plan} feature={access.feature} />;
    notFound();
  }
  // Who agrees and who reads is said in the words that are true for this reader (an adult at a college, 22 Dec 2026).
  const adults = await adultsDecideFor(ctx, threads);
  const own = adults && ctx.role === "STUDENT";
  // A college's words by the kind of the place, whatever the age: a student under 18 is no school's pupil, and a
  // guardian's session names no place, so theirs follow the children's.
  const kinds = await menuKinds(ctx);
  const college = adults || (kinds.length > 0 && kinds.every((kind) => isCollegeKind(kind)));
  const ago = await getRelativeTime();
  // Waiting for this reader's own yes: a guardian's, or an adult student's for themself.
  const waiting = threads.filter((t) => t.awaitingConsent && (ctx.role === "PARENT" ? !t.studentDecides : own));
  const myOpenRequests = threads.filter((t) => t.status === "REQUESTED").length;
  const statusFilter = rawStatus === "ACTIVE" || rawStatus === "CLOSED" || rawStatus === "REQUESTED" ? rawStatus : null;
  const shown = statusFilter ? threads.filter((t) => t.status === statusFilter) : threads;

  return (
    <div className="space-y-5">
      <PageHeader title={t("feature.mentoring")} description={t(own ? "mentoring.introOwn" : college ? (ctx.role === "STUDENT" ? "mentoring.introUnder18" : "mentoring.introCollege") : "mentoring.intro")} />

      {access.state === "plan" && ctx.role === "STUDENT" && (
        <section aria-labelledby="mentoring-ask-locked" className="space-y-2.5">
          <h2 id="mentoring-ask-locked" className="text-sm font-semibold text-fg">
            {t("mentoring.askTitle")}
          </h2>
          <PlanCard plan={access.plan} feature={access.feature} />
        </section>
      )}

      {isStaff && <PairForm experts={options.experts} pupils={options.pupils} college={adults} />}

      {reviews && <RequestQueue requests={requests} asked={Object.fromEntries(requests.map((r) => [r.threadId, ago(r.askedAt)]))} college={adults} />}

      {signUp && ctx.role === "STUDENT" && (
        <AskForm experts={askable} openRequests={myOpenRequests} max={MAX_OPEN_REQUESTS} own={own} college={college} />
      )}

      {waiting.length > 0 && (
        <p className="flex items-start gap-2 rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft/40 p-3 text-sm text-fg">
          <WarningIcon weight="fill" className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>{waiting.length === 1 ? t("mentoring.needsYourAgreementOne") : t("mentoring.needsYourAgreement", { count: waiting.length })}</span>
        </p>
      )}

      {(threads.length > 2 || statusFilter) && (
        <DataToolbar
          facets={[
            {
              key: "status",
              label: t("mentoring.statusFilter"),
              value: statusFilter ?? "",
              options: [
                { value: "", label: t("vacancies.filterAll"), count: threads.length },
                ...(["ACTIVE", "REQUESTED", "CLOSED"] as const).map((st) => ({ value: st, label: t(MENTOR_STATUS_KEY[st] ?? "mentoring.statusActive"), count: threads.filter((th) => th.status === st).length })).filter((o) => o.count > 0),
              ],
            },
          ]}
          labels={{ clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") }}
        />
      )}

      {threads.length === 0 ? (
        <EmptyState
          icon={<HandshakeIcon weight="duotone" className="size-8" />}
          title={t("mentoring.emptyTitle")}
          description={t(college ? "mentoring.emptyBodyCollege" : "mentoring.emptyBody")}
        />
      ) : shown.length === 0 ? (
        <EmptyState title={t("common.noResultsTitle")} description={t("common.noResultsBody")} />
      ) : (
        <ul className="space-y-3">
          {shown.map((thread) => (
            <li key={thread.id}>
              {/* The pupil's name links to their page, so the card cannot be one <a> around it: a link inside a link is
                  invalid HTML and failed hydration on every /mentoring render (the walk of 4 October). The thread's
                  link is the purpose line, stretched over the card by its ::after; the name sits above it. */}
              <Card interactive className="relative">
                  <CardBody className="space-y-2 pt-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          thread.status === "ACTIVE"
                            ? "ok"
                            : thread.status === "CLOSED"
                              ? "neutral"
                              : "warn"
                        }
                        size="sm"
                      >
                        {thread.awaitingConsent
                          ? t(thread.studentDecides ? (own ? "mentoring.waitingForYou" : "mentoring.waitingForStudent") : "mentoring.waitingForGuardian")
                          : t(MENTOR_STATUS_KEY[thread.status] ?? "mentoring.statusActive")}
                      </Badge>
                      <span className="text-sm font-semibold text-fg">
                        <span className="relative z-10"><PersonLink membershipId={thread.studentMembershipId} name={thread.studentName} /></span> &amp; {thread.expertName}
                      </span>
                      {thread.unread > 0 && (
                        <Badge tone="accent" size="sm">{t("mentoring.newCount", { count: thread.unread })}</Badge>
                      )}
                    </div>
                    <Link
                      href={`/mentoring/${thread.id}`}
                      className="block text-[0.9375rem] text-fg-muted after:absolute after:inset-0 after:rounded-[var(--radius-lg)] after:content-['']"
                    >
                      <span className="sr-only">{thread.studentName} &amp; {thread.expertName}: </span>
                      {thread.purpose}
                    </Link>
                  </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
