import type { Metadata } from "next";
import Link from "next/link";
import { BroomIcon, DownloadSimpleIcon, UserPlusIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import type { Prisma } from "@prisma/client";
import { requireRole } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { DirectoryControls } from "./controls";
import { DirectoryMenu } from "./directory-menu";
import { formatDate, formatDateKey } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { readJsonArray } from "@/lib/json";
import { getT, getRelativeTime } from "@/lib/i18n/server";
import { isDeliverableEmail } from "@/lib/login-name";
import { TabBar } from "@/components/ui/tabs";
import { DIRECTORY_FILE_MAX, isCollegeRole, ROLE_META, SCHOOL_ROLES, type SchoolRole } from "@/lib/constants";
import { isCollegeKind } from "@/lib/institution";
import { isDutyRole, parseDuties } from "@edulink/contracts";
import { offeredDuties } from "@/lib/duties";
import { pendingParentInvites } from "@/lib/parent-link";
import { PersonLink } from "@/components/person-link";
import { isGovernmentInstitution, offersStaffLeaving } from "@/lib/staff-leaving";
import { openGuiding } from "@/lib/open-guiding";
import { openTeaching } from "@/lib/open-teaching";
import { GuidingLine } from "./guiding-line";
import { TeachingLine } from "./teaching-line";
import { dayKeyOf } from "@/lib/joining-day";
import { TEACHERS_LIST_ROLES } from "@/lib/on-the-rolls";
import { PageHeader } from "@/components/ui/page-header";
import { birthdateElsewhereRows } from "@/lib/student-place";
import { designationText } from "@/lib/said";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("meta.schoolDirectory") };
}

const PAGE_SIZE = 50;

/** A role's name inside a line: its first letter small, unless the word is initials (IQAC). */
const midSentence = (name: string) => name.replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase());

export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    role?: string;
    classId?: string;
    sort?: string;
    page?: string;
    status?: string;
    member?: string;
  }>;
}) {
  // The reader's language, not English under a Hindi or Marathi page (QA-20).
  const relativeTime = await getRelativeTime();
  const ctx = await requireRole("ADMIN");
  const params = await searchParams;
  const t = await getT();

  const query = (params.q ?? "").trim().slice(0, 80);
  const roleFilter = SCHOOL_ROLES.includes(params.role as SchoolRole)
    ? (params.role as SchoolRole)
    : null;
  const sort = params.sort === "recent" ? "recent" : "name";
  // The role chips by the institution's kind (4 Oct 2026): a college's six staff roles at a college, TEACHER elsewhere.
  const zone = await schoolZone(ctx.schoolId);
  const kindRow = await db.school.findUnique({ where: { id: ctx.schoolId }, select: { kind: true, managementType: true } });
  const roleChips = SCHOOL_ROLES.filter((r) => (isCollegeKind(kindRow?.kind) ? r !== "TEACHER" : !isCollegeRole(r)));
  // The duties a college's streams offer its teachers (5 Oct 2026): the row menu's editor on a FACULTY or HOD.
  const dutiesOffered = isCollegeKind(kindRow?.kind) ? await offeredDuties(ctx.schoolId) : [];
  // Anything other than the literal "SUSPENDED" means the ordinary view. Not a
  // pass-through of `params.status` into the query — this is user input, and it
  // lands in a WHERE clause.
  // THREE VIEWS, and "LEFT" is not a membership status — it is `leftAt` being
  // set. Kept out of the `status` column deliberately: a pupil who transfers
  // away was ACTIVE right up to the day they went, and rewriting that would
  // lose the difference between "we paused them" and "they moved school".
  const status =
    params.status === "SUSPENDED" ? "SUSPENDED" : params.status === "LEFT" ? "LEFT" : "ACTIVE";
  // Page is user input; clamp it rather than trusting it into a skip. At one member the list is that row, read from the
  // first, whatever page was asked.
  const page = typeof params.member === "string" && params.member.length > 0 ? 1 : Math.max(1, Math.min(1000, Number.parseInt(params.page ?? "1", 10) || 1));

  const classFilter = params.classId
    ? await db.class.findFirst({
        where: { id: params.classId, schoolId: ctx.schoolId },
        select: { id: true, name: true },
      })
    : null;

  // One member asked for by id (decision 0013, rule 3's notice links here): that row of this school alone, whatever the
  // other filters, a paused pupil's included; an id of another school is nobody's.
  const member = typeof params.member === "string" && params.member.length > 0 ? params.member : null;

  // schoolId first and always — the filters below only ever narrow it. (§6)
  const where: Prisma.MembershipWhereInput = member ? { schoolId: ctx.schoolId, id: member } : {
    schoolId: ctx.schoolId,
    ...(status === "LEFT"
      ? { leftAt: { not: null } }
      : { status, leftAt: null }),
    // Everyone but the alumni, who have a chip of their own: a school's leavers would otherwise outnumber its roll (3 Oct 2026).
    ...(roleFilter ? { role: roleFilter } : { role: { not: "ALUMNUS" } }),
    ...(classFilter
      ? {
          OR: [
            { enrollments: { some: { classId: classFilter.id, status: "ACTIVE" } } },
            { classTeachers: { some: { classId: classFilter.id } } },
          ],
        }
      : {}),
    ...(query
      ? {
          user: {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { preferredName: { contains: query, mode: "insensitive" } },
              { email: { contains: query, mode: "insensitive" } },
            ],
          },
        }
      : {}),
  };

  // Parents the office has invited and who have not yet accepted, per pupil —
  // shown on the row so nobody sends a second link.
  const [parentInvites, members, total, classes, roleCounts, suspendedCount, leftCount] = await Promise.all([
    pendingParentInvites(ctx),
    db.membership.findMany({
      where,
      include: {
        // passwordHash is read on the server only, to pass the row a yes or no (TA-037); the hash never leaves this page's render.
        user: { select: { name: true, preferredName: true, email: true, avatarKey: true, birthdate: true, passwordHash: true } },
        enrollments: {
          where: { status: "ACTIVE" },
          include: { class: { select: { name: true } } },
        },
        classTeachers: { include: { class: { select: { name: true } } } },
        schoolRecord: { select: { id: true, destination: true } },
        staffRecord: true,
        facultyRecord: { select: { designation: true, joinedOn: true } },
        scheduledDeparture: { select: { leaveOnKey: true } },
      },
      orderBy:
        sort === "recent" ? { joinedAt: "desc" } : [{ user: { name: "asc" } }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.membership.count({ where }),
    db.class.findMany({
      where: { schoolId: ctx.schoolId, archivedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.membership.groupBy({
      by: ["role"],
      where: { schoolId: ctx.schoolId, status: "ACTIVE", leftAt: null },
      _count: true,
    }),
    db.membership.count({ where: { schoolId: ctx.schoolId, status: "SUSPENDED", leftAt: null } }),
    db.membership.count({ where: { schoolId: ctx.schoolId, leftAt: { not: null } } }),
  ]);

  /**
   * Class names sort like a person reads them, not like the database collates
   * them — "Grade 10" belongs after "Grade 3", and byte order puts it first.
   * Postgres cannot be asked for this per query, so the list is re-sorted here;
   * it is a filter dropdown of at most a few dozen rows.
   */
  const classCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  classes.sort((a, b) => classCollator.compare(a.name, b.name));

  // A former pupil's row whose person is a student at another school or college now, at a school the operator has
  // checked: the office where they study adds or changes their date of birth (decision 0012's amendment to point 32,
  // clause (h)), and the row's menu offers no such item. At a school not checked no row is marked.
  const birthdateElsewhere = await birthdateElsewhereRows(ctx.schoolId, members);
  const staff = members.filter((m) => m.role !== "STUDENT").map((m) => m.id);
  const [guiding, teaching] = await Promise.all([openGuiding(ctx.schoolId, staff), openTeaching(ctx.schoolId, staff)]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // The export is THE LIST ON SCREEN. Standing on "Left" and pressing Export
  // used to download the active roll — the status never travelled.
  const exportHref = `/admin/people/export?${new URLSearchParams({
    ...(query ? { q: query } : {}),
    ...(roleFilter ? { role: roleFilter } : {}),
    ...(classFilter ? { classId: classFilter.id } : {}),
    ...(status !== "ACTIVE" ? { status } : {}),
  })}`;
  const exportParts = Array.from({ length: Math.ceil(total / DIRECTORY_FILE_MAX) }, (_, i) => ({ part: i + 1, from: i * DIRECTORY_FILE_MAX + 1, to: Math.min(total, (i + 1) * DIRECTORY_FILE_MAX) }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title={t("nav.people")} description={roleCounts
              .map((c) =>
                // At a college the roles are named as its menu names them, each with its number: its office is no "school admin", and an "accounts" cannot be counted.
                isCollegeKind(kindRow?.kind) ? `${t(c.role === "ADMIN" ? "role.collegeAdmin" : ROLE_META[c.role as SchoolRole].pluralKey)}: ${c._count}` : t("people.countOfRole", {
                  count: c._count,
                  // "1 admin", not "1 admins" — the role has a singular.
                  // "Accounts" is the desk's name and cannot be counted: one is "1 accounts staff" too.
                  role: midSentence(t(
                    c._count === 1 && c.role !== "ACCOUNTS"
                      ? ROLE_META[c.role as SchoolRole].labelKey
                      : ROLE_META[c.role as SchoolRole].pluralKey,
                  )),
                }),
              )
              .join(" · ") || t("people.nobodyYet")} />
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" icon={<UserPlusIcon weight="bold" />}>
            <Link href="/admin/intake">{t(isCollegeKind(kindRow?.kind) ? "qaInterface.admitStudents" : "intake.fromPeople")}</Link>
          </Button>
          {/* owner-batch-item2a (27 Oct 2026): a cleaner, cook, guard or peon, put on the books with no login. */}
          <Button asChild variant="secondary" icon={<BroomIcon weight="bold" />}>
            <Link href="/admin/people/support">{t("supportStaff.addButton")}</Link>
          </Button>
          {/* At one member the list on screen is that member's row, so the roll is not offered for export there. A roll longer than one file is offered in parts below. */}
          {member || exportParts.length > 1 ? null : (
            <>
              <Button asChild variant="secondary" icon={<DownloadSimpleIcon weight="bold" />}>
                <a href={exportHref}>{t("people.exportCsv")}</a>
              </Button>
              <Button asChild variant="secondary" icon={<DownloadSimpleIcon weight="bold" />}>
                <a href={`${exportHref}&format=xlsx`}>{t("people.exportXlsx")}</a>
              </Button>
            </>
          )}
        </div>
      </div>
      {exportParts.length > 1 ? (
        <div className="space-y-1 text-sm text-fg-muted" data-testid="export-parts">
          <p>{t("people.exportInParts", { total, size: DIRECTORY_FILE_MAX })}</p>
          <ul>
            {exportParts.map((p) => (
              <li key={p.part}>
                {t("people.exportPart", { from: p.from, to: p.to })}{" "}
                <a className="font-medium text-accent-strong hover:underline" href={`${exportHref}&part=${p.part}`}>{t("people.exportCsv")}</a>
                {" · "}
                <a className="font-medium text-accent-strong hover:underline" href={`${exportHref}&part=${p.part}&format=xlsx`}>{t("people.exportXlsx")}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <TabBar
        ariaLabel={t("nav.people")}
        current="directory"
        tabs={[
          { key: "directory", href: "/admin/people", label: t("people.tabDirectory") },
          { key: "invites", href: "/admin/invites", label: t("people.tabInvites") },
        ]}
      />

      <DirectoryControls
        query={query}
        role={roleFilter}
        classId={classFilter?.id ?? ""}
        sort={sort}
        status={status}
        suspendedCount={suspendedCount}
        leftCount={leftCount}
        classes={classes}
        roles={roleChips}
      />

      {status === "SUSPENDED" && (
        <p className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-relaxed text-fg">
          {t("people.suspendedNote")}
        </p>
      )}

      {status === "LEFT" && (
        <p className="rounded-[var(--radius-md)] border border-border bg-surface-muted px-4 py-3 text-sm leading-relaxed text-fg">
          {t("people.leftNote")}
        </p>
      )}

      {members.length === 0 ? (
        <EmptyState
          icon={<UsersThreeIcon weight="duotone" className="size-8" />}
          title={
            member || query || roleFilter || classFilter
              ? t("people.noMatches")
              : t("people.nobodyHereYet")
          }
          description={
            member || query || roleFilter || classFilter
              ? t("people.noMatchesBody")
              : t("people.nobodyHereBody")
          }
          action={
            member || query || roleFilter || classFilter ? (
              <Button asChild variant="secondary">
                <Link href="/admin/people">{t("people.clearFilters")}</Link>
              </Button>
            ) : (
              <Button asChild>
                <Link href="/admin/invites/new">{t("people.invitePeople")}</Link>
              </Button>
            )
          }
        />
      ) : (
        <>
          <p className="text-xs text-fg-muted" aria-live="polite">
            {t("people.showingRange", {
              from: (page - 1) * PAGE_SIZE + 1,
              to: Math.min(page * PAGE_SIZE, total),
              total,
            })}
          </p>

          <ul className="space-y-2">
            {members.map((member) => {
              const displayName = member.user.preferredName ?? member.user.name;
              const role = member.role as SchoolRole;
              const classNames = [
                ...member.enrollments.map((e) => e.class.name),
                ...member.classTeachers.map((t) => t.class.name),
              ];
              const subjects = readJsonArray<string>(member.subjects);

              // An admin cannot pause themselves, so the control is not
              // offered — a disabled button that always refuses teaches nothing.
              const isSelf = member.id === ctx.membershipId;

              return (
                <li key={member.id}>
                  <Card>
                    <div className="flex flex-wrap items-center gap-3 p-3.5">
                      <Avatar avatarKey={member.user.avatarKey} name={member.user.name} size="md" />

                      <div className="min-w-0 flex-1">
                        <PersonLink membershipId={member.id} name={displayName} className="block truncate font-semibold text-fg" />
                        {/* A row is for finding somebody: the name, the class, the role. A
                            pupil's email, legal name and date of birth are on their page
                            (the walk of 2026-10-01: 28 five-line cards, a child's birth
                            date on a list). Staff keep their title or address, which is
                            how the office tells two teachers apart. */}
                        {role !== "STUDENT" && (
                          <p className="truncate text-xs text-fg-muted">
                            {/* A support worker added by the office has no address and no sign-in (owner-batch-item2a). */}
                            {member.title ?? member.user.email ?? (role === "SUPPORT" ? t("supportStaff.noSignIn") : t("people.noEmail"))}
                          </p>
                        )}
                        {classNames.length > 0 && (
                          <p className="mt-0.5 truncate text-xs text-fg-subtle">
                            {classNames.join(" · ")}
                          </p>
                        )}
                        {subjects.length > 0 && (
                          <p className="mt-0.5 truncate text-xs text-fg-subtle">
                            {subjects.join(", ")}
                          </p>
                        )}
                        {/* A college teacher's duties (5 Oct 2026), on the person's card. */}
                        {isDutyRole(role) && parseDuties(member.dutiesJson).length > 0 && (
                          <p className="mt-0.5 truncate text-xs text-fg-subtle" data-testid="duties">
                            {t("duties.cardLine", { duties: parseDuties(member.dutiesJson).map((d) => t(`duties.${d}.name`)).join(", ") })}
                          </p>
                        )}
                        {member.leftAt && (
                          <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                            {t("people.leftAgo", {
                              when: relativeTime(member.leftAt),
                            })}
                            {member.schoolRecord?.destination
                              ? ` · ${t("people.wentTo", { where: member.schoolRecord.destination })}`
                              : ""}
                            {member.schoolRecord && (
                              <>
                                {" · "}
                                <Link href={`/certificate/${member.schoolRecord.id}`} className="font-medium text-accent-strong hover:underline">
                                  {t("tc.openDocument")}
                                </Link>
                              </>
                            )}
                          </p>
                        )}
                        {role !== "STUDENT" && member.staffRecord && (member.staffRecord.designation || member.staffRecord.joinedOn) && (
                          <p className="mt-0.5 text-xs text-fg-subtle">
                            {[designationText(t, member.staffRecord.designation), member.staffRecord.joinedOn ? t("staff.joined", { date: formatDate(member.staffRecord.joinedOn) }) : null].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {/* A pupil's later last day, and a member of staff's (TA-046). */}
                        {!member.leftAt && member.scheduledDeparture && (
                          <p className="mt-1 text-xs font-medium text-warn">
                            {t("people.leavingOn", { date: formatDateKey(member.scheduledDeparture.leaveOnKey, { dateStyle: "medium" }) })}
                          </p>
                        )}
                        {/* What another teacher has to take over, on the row of whoever has left or is about to. */}
                        {(member.leftAt || member.scheduledDeparture) && guiding.has(member.id) && <GuidingLine guiding={guiding.get(member.id)!} />}
                        {(member.leftAt || member.scheduledDeparture) && teaching.has(member.id) && <TeachingLine teaching={teaching.get(member.id)!} />}
                        {/* The name papers print, where it is not the one the row is called by: staff only; a pupil's is on their page. */}
                        {role !== "STUDENT" && member.user.name !== displayName && (
                          <p className="mt-0.5 text-xs text-fg-subtle" data-testid="legal-name">
                            {t("people.legalNameLine", { name: member.user.name })}
                          </p>
                        )}
                        {/* A pupil with no date of birth on file is still flagged, because the filings need it; the date itself is not. */}
                        {role === "STUDENT" && !member.leftAt && !member.user.birthdate && (
                          <p className="mt-0.5 text-xs text-fg-subtle">{t("people.noBirthdate")}</p>
                        )}
                        {role === "STUDENT" &&
                          !member.leftAt &&
                          (parentInvites.get(member.id) ?? []).map((inv) => (
                            <p key={inv.email} className="mt-1 text-xs leading-relaxed text-fg-muted">
                              {t("people.parentInvited", { email: inv.email })}
                            </p>
                          ))}
                        {member.status === "SUSPENDED" && !member.leftAt && (
                          <p className="mt-1 text-xs leading-relaxed text-warn">
                            {t("people.pausedAgo", {
                              when: member.suspendedAt
                                ? relativeTime(member.suspendedAt)
                                : "",
                            })}
                            {member.suspendedReason ? ` · ${member.suspendedReason}` : ""}
                          </p>
                        )}
                      </div>

                      {role === "STUDENT" && member.studentCode && (
                        <Badge tone="neutral" size="sm" className="hidden font-mono sm:inline-flex">
                          {member.studentCode}
                        </Badge>
                      )}
                      <Badge
                        tone={role === "ADMIN" ? "accent" : role === "TEACHER" ? "info" : "ok"}
                        size="sm"
                      >
                        {t(role === "ADMIN" && isCollegeKind(kindRow?.kind) ? "role.collegeAdmin" : ROLE_META[role].labelKey)}
                      </Badge>

                      {/* Every verb for the row lives behind one kebab. Pupils
                          get the leaving verbs; staff who leave get a
                          reference, not a leaving certificate — see
                          school-record.ts. A staff row that has left offers
                          nothing, and the menu owns that arithmetic. */}
                      {!isSelf && (role === "STUDENT" || !member.leftAt) && (
                        <DirectoryMenu
                          membershipId={member.id}
                          name={displayName}
                          zone={zone}
                          isStudent={role === "STUDENT"}
                          college={isCollegeKind(kindRow?.kind)}
                          isSupport={role === "SUPPORT"}
                          isTeacher={role === "TEACHER" || role === "PRINCIPAL"}
                          subjects={subjects}
                          birthdate={member.user.birthdate?.toISOString().slice(0, 10) ?? ""}
                          birthdateElsewhere={birthdateElsewhere.has(member.id)}
                          legalName={member.user.name}
                          handleOnly={!isDeliverableEmail(member.user.email)}
                          hasPassword={member.user.passwordHash !== null}
                          leavingOnKey={member.scheduledDeparture?.leaveOnKey ?? null}
                          staffRecord={
                            role === "STUDENT"
                              ? undefined
                              : {
                                  staffNumber: member.staffRecord?.staffNumber ?? "",
                                  designation: designationText(t, member.staffRecord?.designation) ?? "",
                                  designationStored: member.staffRecord?.designation ?? "",
                                  qualification: member.staffRecord?.qualification ?? "",
                                  joinedOnKey: dayKeyOf(member.staffRecord?.joinedOn) ?? member.facultyRecord?.joinedOn ?? "",
                                  birthdateKey: member.staffRecord?.birthdate?.toISOString().slice(0, 10) ?? "",
                                  serviceJoinedOnKey: member.staffRecord?.serviceJoinedOn?.toISOString().slice(0, 10) ?? "",
                                  leaveDaysPerYear: member.staffRecord?.leaveDaysPerYear?.toString() ?? "",
                                  gender: member.staffRecord?.gender ?? "",
                                  socialCategory: member.staffRecord?.socialCategory ?? "",
                                  academicQualification: member.staffRecord?.academicQualification ?? "",
                                  professionalQualification: member.staffRecord?.professionalQualification ?? "",
                                  appointmentType: member.staffRecord?.appointmentType ?? "",
                                  appointedSubject: member.staffRecord?.appointedSubject ?? "",
                                  ...(isCollegeKind(kindRow?.kind) ? { college: { checkInMinute: member.staffRecord?.checkInMinute ?? null, ...(TEACHERS_LIST_ROLES.includes(role) ? {} : { staffGroup: member.staffRecord?.staffGroup ?? null }), facultyRecord: member.facultyRecord } } : {}),
                                }
                          }
                          duties={isDutyRole(role) && isCollegeKind(kindRow?.kind) ? { held: parseDuties(member.dutiesJson), offered: dutiesOffered } : undefined}
                          suspended={member.status === "SUSPENDED"}
                          hasLeft={member.leftAt !== null}
                          staffLeaving={offersStaffLeaving(role)}
                          government={isGovernmentInstitution(kindRow?.managementType)}
                          guiding={guiding.get(member.id)}
                          teaching={teaching.get(member.id)}
                        />
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>

          {pages > 1 && (
            <nav className="flex items-center justify-between gap-3 pt-2" aria-label={t("people.pagination")}>
              <Button
                asChild={page > 1}
                variant="secondary"
                size="sm"
                disabled={page === 1}
              >
                {page > 1 ? (
                  <Link href={buildHref(params, page - 1)}>{t("people.previous")}</Link>
                ) : (
                  <span>{t("people.previous")}</span>
                )}
              </Button>
              <span className="text-xs text-fg-muted">
                {t("people.pageOf", { page, pages })}
              </span>
              <Button
                asChild={page < pages}
                variant="secondary"
                size="sm"
                disabled={page >= pages}
              >
                {page < pages ? (
                  <Link href={buildHref(params, page + 1)}>{t("people.next")}</Link>
                ) : (
                  <span>{t("people.next")}</span>
                )}
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

function buildHref(params: Record<string, string | undefined>, page: number): string {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && key !== "page") next.set(key, value);
  }
  next.set("page", String(page));
  return `/admin/people?${next}`;
}
