import type { Metadata } from "next";
import Link from "next/link";
import { IdentificationCardIcon, NotebookIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { leaveBalancesFor, SCHOOL_STAFF_ROLES, STAFF_ROLES } from "@/lib/staff-records";
import { readJsonArray } from "@/lib/json";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { formatDate } from "@/lib/dates";
import { getT } from "@/lib/i18n/server";
import { PersonLink } from "@/components/person-link";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { ROLE_META, type Role } from "@/lib/constants";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { adminDutiesHeld, isCollegeKind } from "@edulink/contracts";
import { institutionKindOf } from "@/lib/modules";
import { headDutyAction } from "./actions";
import { designationText } from "@/lib/said";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("staff.rosterTitle") };
}

/**
 * The head's staff roster.
 *
 * WHAT THE DESK COULD NOT SHOW. The leave desk carries one line — used, left
 * — because a decision card is not a filing cabinet. The full record the
 * office keeps (staff number, designation, qualification, the joining date a
 * letter quotes) was readable by the head through the library and reachable
 * nowhere: `staffRecordFor` said yes and no page asked. This is that page:
 * one row per member of staff, record beside balance, READ-ONLY — the head
 * reads the file, the office keeps it, and the page says which is which.
 *
 * Admins are on the roster too: the head's view is of the staff, and the
 * office staff are staff. Balances are omitted for people with no
 * entitlement AND no leave — a row of "no entitlement set" for a school
 * that does not use entitlements would be noise pretending to be warning.
 */
export default async function PrincipalStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; subject?: string }>;
}) {
  const { q, role: rawRole, subject: rawSubject } = await searchParams;
  const t = await getT();
  const ctx = await requireRole("PRINCIPAL", "ADMIN");
  const college = isCollegeKind(await institutionKindOf(ctx.schoolId));
  // The menu calls a college's office by its own name, so does the badge.
  const roleKey = (role: string) => (college && role === "ADMIN" ? "role.collegeAdmin" : (ROLE_META[role as Role]?.labelKey ?? "role.admin"));

  const allStaff = await db.membership.findMany({
    where: { schoolId: ctx.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, status: "ACTIVE", leftAt: null },
    select: {
      id: true,
      role: true,
      subjects: true,
      // The office's duties (owner-batch-item9): whether the head has given an admin the head's pages.
      dutiesJson: true,
      staffRecord: true,
      user: { select: { name: true, preferredName: true, avatarKey: true } },
      classTeachers: { where: { role: "LEAD" }, select: { class: { select: { name: true } } } },
    },
    orderBy: [{ role: "asc" }],
  });
  allStaff.sort((a, b) => (a.user.preferredName ?? a.user.name).localeCompare(b.user.preferredName ?? b.user.name, undefined, { sensitivity: "base" }));

  // The roster narrows by name, by role and by subject — a head looking
  // for "who else teaches Maths" scanned thirty cards for it.
  const roleFilter = rawRole && (SCHOOL_STAFF_ROLES as readonly string[]).includes(rawRole) ? rawRole : null;
  const subjectCounts = new Map<string, number>();
  for (const member of allStaff) for (const subject of readJsonArray<string>(member.subjects)) subjectCounts.set(subject, (subjectCounts.get(subject) ?? 0) + 1);
  const subjectOptions = [...subjectCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const subjectFilter = rawSubject && subjectCounts.has(rawSubject) ? rawSubject : null;
  const needle = (q ?? "").trim().toLowerCase();
  const staff = allStaff.filter((member) => {
    if (roleFilter && member.role !== roleFilter) return false;
    if (subjectFilter && !readJsonArray<string>(member.subjects).includes(subjectFilter)) return false;
    if (needle) {
      const hay = [member.user.name, member.user.preferredName ?? "", member.staffRecord?.staffNumber ?? "", member.staffRecord?.designation ?? ""].join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  const narrowed = Boolean(roleFilter || subjectFilter || needle);

  const balances = await leaveBalancesFor(ctx.schoolId!, staff.map((m) => m.id));
  // The head's pages on an admin (owner-batch-item9): the head gives and takes them back here; the office reads who holds them.
  const headHere = allStaff.some((m) => m.role === "PRINCIPAL");
  const holdsHeadPages = (member: { role: string; dutiesJson: string }) => member.role === "ADMIN" && adminDutiesHeld(member.dutiesJson, headHere).includes("HEAD_PAGES");

  return (
    <div className="space-y-5">
      <PageHeader title={t("staff.rosterTitle")} description={t("staff.rosterSubtitle")} />

      {(allStaff.length > 3 || narrowed) && (
        <DataToolbar
          search={{ value: q ?? "", placeholder: t("staff.searchPlaceholder"), label: t("common.searchLabel") }}
          facets={[
            {
              key: "role",
              label: t("staff.roleFilter"),
              value: roleFilter ?? "",
              options: [
                { value: "", label: t("vacancies.filterAll"), count: allStaff.length },
                ...SCHOOL_STAFF_ROLES.map((role) => ({ value: role, label: t(roleKey(role)), count: allStaff.filter((m) => m.role === role).length })).filter((o) => o.count > 0),
              ],
            },
            ...(subjectOptions.length > 1
              ? [{ key: "subject", label: t("staff.subjectFilter"), value: subjectFilter ?? "", as: "select" as const, options: [{ value: "", label: t("staff.allSubjects") }, ...subjectOptions.map(([subject, count]) => ({ value: subject, label: subject, count }))] }]
              : []),
          ]}
          labels={{ clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") }}
        />
      )}

      {staff.length === 0 ? (
        <EmptyState
          icon={<UsersThreeIcon weight="duotone" className="size-8" />}
          title={narrowed ? t("common.noResultsTitle") : t("staff.rosterEmpty")}
          description={narrowed ? t("common.noResultsBody") : t("staff.rosterEmptyBody")}
        />
      ) : (
        <ul className="space-y-3" data-testid="staff-roster">
          {staff.map((member) => {
            const name = member.user.preferredName ?? member.user.name;
            const record = member.staffRecord;
            const balance = balances.get(member.id)!;
            const subjects = readJsonArray<string>(member.subjects);
            const leads = member.classTeachers.map((row) => row.class.name);
            const facts: [string, string][] = record
              ? ([
                  [t("staff.staffNumber"), record.staffNumber],
                  [t("staff.designation"), designationText(t, record.designation)],
                  [t("staff.qualification"), record.qualification],
                  [t("staff.joinedOn"), record.joinedOn ? formatDate(record.joinedOn) : null],
                ].filter((row): row is [string, string] => Boolean(row[1])) as [string, string][])
              : [];
            const showBalance = balance.entitlement !== null || balance.used > 0 || balance.pending > 0;
            return (
              <li key={member.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <Avatar name={name} avatarKey={member.user.avatarKey} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-fg">
                        <PersonLink membershipId={member.id} name={name} />
                        <Badge tone="neutral" size="sm">{t(roleKey(member.role))}</Badge>
                        {/* The head's notes on this person: observations, targets, the year's appraisal (the office reads them). They are kept of the roles lib/appraisal.ts knows, and of no other. */}
                        {(STAFF_ROLES as readonly string[]).includes(member.role) && (
                          <Link href={`/principal/staff/${member.id}/appraisal`} className="inline-flex items-center gap-1 text-xs font-medium text-accent-strong hover:underline">
                            <NotebookIcon className="size-3.5" aria-hidden="true" />
                            {t("appraisal.open")}
                          </Link>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        {[
                          leads.length > 0 ? t("staff.leadOf", { classes: leads.join(", ") }) : null,
                          subjects.length > 0 ? subjects.join(", ") : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {member.role === "ADMIN" ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="head-duty">
                          <Badge tone={holdsHeadPages(member) ? "ok" : "neutral"} size="sm">
                            {holdsHeadPages(member) ? t("headDuty.holds") : t("headDuty.holdsNot")}
                          </Badge>
                          {ctx.role === "PRINCIPAL" ? (
                            <ActionForm action={headDutyAction} className="flex flex-wrap items-center gap-2">
                              <input type="hidden" name="membershipId" value={member.id} />
                              <input type="hidden" name="held" value={holdsHeadPages(member) ? "false" : "true"} />
                              <Button type="submit" size="sm" variant={holdsHeadPages(member) ? "ghost" : "secondary"}>
                                {holdsHeadPages(member) ? t("headDuty.takeBack") : t("headDuty.give")}
                                <span className="sr-only">: {name}</span>
                              </Button>
                            </ActionForm>
                          ) : null}
                        </div>
                      ) : null}
                      {facts.length > 0 ? (
                        <dl className="mt-2 grid gap-x-6 gap-y-0.5 text-sm sm:grid-cols-2">
                          {facts.map(([label, value]) => (
                            <div key={label} className="flex flex-wrap gap-x-2">
                              <dt className="text-fg-muted">{label}</dt>
                              <dd className="min-w-0 break-words font-medium text-fg">{value}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="mt-2 text-sm text-fg-subtle">{t("staff.nothingOnFile")}</p>
                      )}
                    </div>
                    {showBalance && (
                      <div className="w-full rounded-[var(--radius-md)] bg-surface-muted px-3 py-2 sm:w-auto sm:shrink-0 sm:text-right">
                        <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-fg-subtle">{t("staff.balanceTitle")}</p>
                        <p className="mt-0.5 text-sm font-semibold text-fg">
                          {balance.entitlement === null
                            ? t(balance.used === 1 ? "staff.noEntitlementOne" : "staff.noEntitlement", { used: balance.used })
                            : t("staff.balance", { used: balance.used, entitlement: balance.entitlement, remaining: balance.remaining ?? 0 })}
                        </p>
                        {balance.pending > 0 && <p className="text-xs text-fg-muted">{t("staff.balancePending", { pending: balance.pending })}</p>}
                      </div>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {allStaff.some((m) => m.role === "ADMIN") ? <p className="text-sm text-fg-muted">{t(college ? "headDuty.explainCollege" : "headDuty.explain")}</p> : null}

      <p className="flex items-center gap-2 rounded-[var(--radius-md)] bg-surface-muted p-3.5 text-xs leading-relaxed text-fg-muted">
        <IdentificationCardIcon className="size-4 shrink-0" aria-hidden="true" />
        <span>
          {t("staff.rosterReadOnly")}{" "}
          {ctx.role === "ADMIN" && (
            <Link href="/admin/people" className="font-medium text-accent-strong hover:underline">
              {t("staff.rosterEditLink")}
            </Link>
          )}
        </span>
      </p>
    </div>
  );
}
