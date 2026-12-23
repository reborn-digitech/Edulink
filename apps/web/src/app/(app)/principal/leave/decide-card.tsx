"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "@/lib/navigation";
import { CheckIcon, XIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { LEAVE_KIND_LABEL_KEY, LEAVE_STATUS_KEY, type LeaveKind, type LeaveStatus, type LeaveRow } from "@/lib/leave-kinds";
import { actionError } from "@/lib/action-error";
import { decide } from "./actions";
import { useLocale, useT } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { formatDateKey } from "@/lib/dates";
import { formatTimeRange } from "@/lib/school-day";
import { PersonLink } from "@/components/person-link";
import { fieldClass } from "@/components/ui/field-class";

/**
 * One request, and the decision.
 *
 * THE COVER CHOICE IS PART OF APPROVING, not a separate job afterwards. A leave
 * screen that records an absence and leaves somebody to remember the register is
 * how a class ends up unmarked on a Tuesday — the register is the thing that
 * must happen whether or not anybody remembered. So the cover picker sits
 * inside the approve action, pre-filled with the applicant's suggestion and
 * freely overridable, and the count of classes it will cover is shown before
 * the button is pressed.
 */
export type GroupOption = {
  membershipId: string;
  name: string;
  hint: string | null;
  teachesSubject: boolean;
};

export type GroupPick = {
  classId: string;
  className: string;
  subject: string;
  lessonCount: number;
  /** Ranked for this group: teaches the subject first, then free-ness. */
  options: GroupOption[];
};

/** One lecture a college lecturer will miss on the leave days. */
export type LectureMissed = { dateKey: string; startMinute: number; endMinute: number; courseCode: string; courseName: string; divisionName: string | null };

export function DecideCard({
  request,
  staff,
  groups,
  classesCovered,
  lectureCount,
  lectures,
  balance,
}: {
  request: LeaveRow;
  /** Ranked by the timetable: free people first, each with a why. */
  staff: { membershipId: string; name: string; hint: string | null }[];
  /**
   * The applicant's week sliced by (class, subject) — one picker each, so a
   * teacher of Maths and History can be replaced by a mathematician AND a
   * historian, and two classes of one subject can go to two people. Empty for
   * an applicant with no timetabled lessons, where the single picker is the
   * whole story.
   */
  groups: GroupPick[];
  /**
   * How many CLASSES this person is due in — the registers they mark and the
   * lessons they teach, de-duplicated. Exactly the number of cover rows
   * approving will write.
   */
  classesCovered: number;
  /**
   * A college lecturer's lectures on the leave days: how many, and the first
   * of them. Approving writes no cover for these; the head of department names
   * who takes each on the lecture board, and the choice here is shown there.
   */
  lectureCount: number;
  lectures: LectureMissed[];
  /** The applicant's leave this year, from the staff record. Null when the desk has no record at all. */
  balance?: { entitlement: number | null; used: number; pending: number; remaining: number | null; thisRequest: number } | null;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [cover, setCover] = useState(
    staff.find((s) => s.membershipId === request.nominatedMembershipId)?.membershipId ?? "",
  );
  /** classId|subject → chosen membershipId ("" = follow the single picker). */
  const [groupCover, setGroupCover] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [declining, setDeclining] = useState(false);

  function answer(decision: "APPROVED" | "DECLINED") {
    startTransition(async () => {
      const coverAssignments =
        decision === "APPROVED"
          ? groups
              .map((group) => ({
                classId: group.classId,
                subject: group.subject,
                coverMembershipId: groupCover[`${group.classId}|${group.subject}`] || cover || "",
              }))
              .filter((a) => a.coverMembershipId)
          : [];
      const result = await decide(request.id, decision, {
        note,
        coverMembershipId: decision === "APPROVED" ? cover || null : null,
        coverAssignments: coverAssignments.length > 0 ? coverAssignments : undefined,
      });
      if (!result.ok) {
        toast({ tone: "danger", title: t("principal.notSaved"), description: actionError(t, result) });
        return;
      }
      toast({
        tone: "ok",
        title:
          decision === "APPROVED" ? t("principal.leaveApproved") : t("principal.leaveDeclined"),
        description:
          decision === "APPROVED" && result.coversCreated
            ? result.coversCreated === 1
              ? t("principal.coverArrangedOne")
              : t("principal.coverArrangedMany", { count: result.coversCreated })
            : undefined,
      });
      router.refresh();
    });
  }

  return (
    <div className="rounded-[var(--radius-md)] border border-border bg-surface p-4" data-testid="leave-decide" data-leave-id={request.id}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <PersonLink membershipId={request.applicantMembershipId} name={request.applicantName} className="block font-semibold text-fg" />
          <p className="text-xs text-fg-muted">
            {request.toDateKey !== request.fromDateKey
              ? t("calendar.rangeTo", {
                  from: formatDateKey(request.fromDateKey, { day: "numeric", month: "short" }, locale),
                  to: formatDateKey(request.toDateKey, { day: "numeric", month: "short" }, locale),
                })
              : formatDateKey(request.fromDateKey, { day: "numeric", month: "short" }, locale)}{" "}
            ·{" "}
            {LEAVE_KIND_LABEL_KEY[request.kind as LeaveKind]
              ? t(LEAVE_KIND_LABEL_KEY[request.kind as LeaveKind])
              : request.kind}
          </p>
          {balance && (
            <p className="mt-1 text-xs" data-testid="leave-balance">
              {balance.entitlement === null ? (
                <span className="text-fg-muted">{t(balance.used === 1 ? "staff.deskNoEntitlementOne" : "staff.deskNoEntitlement", { used: balance.used })}</span>
              ) : (
                <>
                  <span className={cn(balance.remaining !== null && balance.remaining - balance.thisRequest < 0 ? "text-danger" : "text-fg-muted")}>
                    {t("staff.deskBalance", { used: balance.used, entitlement: balance.entitlement, remaining: balance.remaining ?? 0 })}
                  </span>
                  {balance.remaining !== null && balance.remaining - balance.thisRequest < 0 && (
                    <span className="font-semibold text-danger"> · {t("staff.deskOver", { over: balance.thisRequest - balance.remaining })}</span>
                  )}
                </>
              )}
            </p>
          )}
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-fg">
            {request.reason}
          </p>
        </div>
        <Badge tone="warn" size="sm">
          {t(LEAVE_STATUS_KEY[request.status as LeaveStatus] ?? "leaveStatus.pending")}
        </Badge>
      </div>

      <div className="mt-4 rounded-[var(--radius-sm)] bg-surface-muted p-3">
        <label className="block">
          <span className="block text-xs font-medium text-fg">{t("principal.whoCovers")}</span>
          <span className="mt-0.5 block text-xs text-fg-muted">
            {classesCovered === 0
              ? lectureCount === 0
                ? t("principal.noCoverNeeded")
                : ""
              : classesCovered === 1
                ? t("principal.appliesToOne")
                : t("principal.appliesToMany", { count: classesCovered })}
            {lectureCount > 0
              ? ` ${lectureCount === 1 ? t("principal.lecturesMissedOne") : t("principal.lecturesMissedMany", { count: lectureCount })}`
              : ""}
            {request.nominatedName
              ? ` ${t("principal.theySuggested", { name: request.nominatedName })}`
              : ""}
          </span>
          <select
            value={cover}
            data-testid="leave-cover"
            disabled={classesCovered === 0 && lectureCount === 0}
            onChange={(e) => setCover(e.target.value)}
            className={fieldClass("mt-1.5 disabled:opacity-60")}
          >
            <option value="">{t("principal.nobodyYet")}</option>
            {staff.map((person) => (
              <option key={person.membershipId} value={person.membershipId}>
                {person.name}
                {person.hint ? ` — ${person.hint}` : ""}
              </option>
            ))}
          </select>
        </label>

        {lectureCount > 0 && (
          <div className="mt-3 text-xs leading-relaxed text-fg-muted" data-testid="leave-lectures">
            <p>
              {t("principal.lecturesWhoNames")}{" "}
              <Link href={`/admin/academics/substitutions?date=${lectures[0]!.dateKey}`} className="font-medium text-accent-strong hover:underline">
                {t("principal.lecturesOpenBoard")}
              </Link>
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold text-fg">{t("principal.lecturesList")}</summary>
              <ul className="mt-1 space-y-1">
                {lectures.map((l) => (
                  <li key={`${l.dateKey}|${l.startMinute}|${l.courseCode}|${l.divisionName ?? ""}`}>
                    {[formatDateKey(l.dateKey, { weekday: "short", day: "numeric", month: "short" }, locale), formatTimeRange(l.startMinute, l.endMinute), `${l.courseCode} ${l.courseName}`, l.divisionName].filter(Boolean).join(" · ")}
                  </li>
                ))}
              </ul>
              {lectureCount > lectures.length && <p className="mt-1">{t("principal.lecturesFirst", { shown: lectures.length, total: lectureCount })}</p>}
            </details>
          </div>
        )}

        {/* The combinations: one picker per (class, subject), each defaulting
            to the single choice above so naming one person still covers
            everything — and any slice can be handed to somebody else, with
            the subject-teachers listed first and labelled. */}
        {groups.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-semibold text-fg">
              {t("reviews.coverBySubject")}
            </summary>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              {t("reviews.coverBySubjectHint")}
            </p>
            <ul className="mt-2 space-y-2">
              {groups.map((group) => {
                const key = `${group.classId}|${group.subject}`;
                return (
                  <li key={key}>
                    <label className="block">
                      <span className="block text-xs font-medium text-fg">
                        {group.className} · {group.subject}{" "}
                        <span className="font-normal text-fg-muted">
                          ({t("reviews.lessonsN", { count: group.lessonCount })})
                        </span>
                      </span>
                      <select
                        value={groupCover[key] ?? ""}
                        onChange={(e) =>
                          setGroupCover((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        className={fieldClass("mt-1")}
                      >
                        <option value="">{t("principal.nobodyYet")}</option>
                        {group.options.map((person) => (
                          <option key={person.membershipId} value={person.membershipId}>
                            {person.name}
                            {person.teachesSubject ? ` ★ ${t("reviews.teachesSubjectMark")}` : ""}
                            {person.hint ? ` — ${person.hint}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </div>

      {declining && (
        <label className="mt-3 block">
          <span className="block text-xs font-medium text-fg">{t("principal.whyTheyWillSee")}</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={fieldClass("mt-1")}
          />
        </label>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          loading={pending}
          icon={<CheckIcon weight="bold" />}
          onClick={() => answer("APPROVED")}
          data-testid="leave-approve"
        >
          {cover && classesCovered > 0 ? t("principal.approveAndCover") : t("principal.approve")}
        </Button>
        {declining ? (
          <Button
            size="sm"
            variant="danger"
            loading={pending}
            icon={<XIcon weight="bold" />}
            onClick={() => answer("DECLINED")}
          >
            {t("principal.confirmDecline")}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setDeclining(true)}>
            {t("principal.decline")}
          </Button>
        )}
      </div>
    </div>
  );
}
