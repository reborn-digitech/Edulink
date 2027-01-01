import "server-only";
import { createHash } from "node:crypto";
import { COUNCIL_SEATS, type CouncilRecord, type CouncilYear, type StudentCouncilNoticeSave, type StudentCouncilSave, type StudentCouncilView } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { dateKeyInZone, todayKey } from "./dates";
import { isCollegeKind } from "./institution";
import { readJson, readJsonArray } from "./json";
import { assertCollege, institutionKindOf } from "./modules";
import { notify } from "./notify";
import { schoolZone } from "./school-zone";
import { createPost } from "./bulletin";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * STUDENT COUNCIL NOTICES (R-2 / A3-inventory-10, the risks batch of 5 October
 * 2026; migration 20261005230101_council_notices).
 *
 * THE COUNCIL is a Committee of kind STUDENT_COUNCIL, one per school and, since
 * 24 December 2026, at a college one for each year (`termFrom`, `termTo`): last
 * year's stays with its members, its notices and how it was chosen. Kept by
 * the office here — `saveCouncil` is its one writer: the IQAC committee page
 * names members as text, and refuses this kind, because a council member's
 * right to post is read from the membership ids kept here.
 *
 * A NOTICE is a bulletin post of category COUNCIL with `authorCommitteeId`
 * set, written through `postCouncilNotice` by a member of the council or by
 * the office on its behalf, and nowhere else (createPost refuses the category
 * without the council). Everything after is the bulletin's: a student's notice
 * waits for the office's review like any student post; the office's is live at
 * once and may be narrowed to families, staff or students; readers find it by
 * the bulletin's audience rules; the feed and the post sign it with the
 * council's name (the review desk sees the writer beside it).
 */

const READ: readonly Role[] = ["STUDENT", "ADMIN", "PRINCIPAL"];
const OFFICE: readonly Role[] = ["ADMIN", "PRINCIPAL"];
type Member = { name: string; role: string; membershipId: string | null; seat?: string | null };
type Election = { heldOn: string; how: string; posts: { post: string; candidates: { name: string; membershipId: string | null; votes: number | null; elected: boolean }[] }[] };
type Tx = typeof db;

function callerOf(ctx: ActiveContext, roles: readonly Role[]) {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  return { schoolId: ctx.schoolId, membershipId: ctx.membershipId, role: ctx.role, userId: ctx.user.id };
}

const ROW = { id: true, name: true, membersJson: true, termFrom: true, termTo: true, electionJson: true, createdAt: true } as const;
type Row = { id: string; name: string; membersJson: string; termFrom: string | null; termTo: string | null; electionJson: string | null; createdAt: Date };
const councilRows = (schoolId: string, client: Tx = db): Promise<Row[]> => client.committee.findMany({ where: { schoolId, kind: "STUDENT_COUNCIL" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: ROW });
const versionOf = (r: Pick<Row, "name" | "membersJson" | "termFrom" | "termTo" | "electionJson">) => createHash("sha256").update(JSON.stringify([r.name, r.membersJson, r.termFrom, r.termTo, r.electionJson])).digest("hex").slice(0, 24);

/**
 * The council of today, if there is one: the one whose year covers today. With none, a council entered without a year
 * stands until one with a year has sat, for a day at least, while both were on record; it does not come back when that
 * year ends, as its members could otherwise post again in every gap between two terms. A council of a past or a coming
 * year put on record beside it takes no place away.
 */
function councilAt(rows: readonly Row[], today: string, zone: string): Row | null {
  const dated = rows.find((r) => r.termFrom !== null && r.termFrom <= today && (r.termTo === null || r.termTo >= today));
  const undated = dated ? undefined : rows.find((r) => r.termFrom === null);
  if (!undated) return dated ?? null;
  const both = (r: Row) => [undated, r].map((x) => dateKeyInZone(x.createdAt, zone)).sort()[1]!;
  return rows.some((r) => r.termFrom !== null && r.termFrom <= today && (r.termTo === null || r.termTo >= both(r))) ? null : undated;
}

/** The council and what the reader may do: a member or the office posts; the office keeps it. */
export async function councilView(ctx: ActiveContext): Promise<StudentCouncilView> {
  const c = callerOf(ctx, READ);
  const [rows, zone, kind] = await Promise.all([councilRows(c.schoolId), schoolZone(c.schoolId), institutionKindOf(c.schoolId)]);
  const council = councilAt(rows, todayKey(zone), zone);
  const members = readJsonArray<Member>(council?.membersJson);
  const ids = members.map((m) => m.membershipId).filter((x): x is string => Boolean(x));
  const people = ids.length ? await db.membership.findMany({ where: { id: { in: ids }, schoolId: c.schoolId }, select: { id: true, status: true, leftAt: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } } }) : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const here = (id: string | null) => id !== null && byId.get(id)?.status === "ACTIVE" && !byId.get(id)?.leftAt;
  const isMember = members.some((m) => m.membershipId === c.membershipId && here(m.membershipId));
  // Who has left a college sits no longer; the office reads them, marked as left, in the record of every year.
  const sitting = isCollegeKind(kind) ? members.filter((m) => here(m.membershipId)) : members;
  const others = members.filter((m) => !m.membershipId).map((m) => ({ name: m.name, role: m.role }));
  return {
    council: council
      ? {
          id: council.id,
          name: council.name,
          members: sitting.flatMap((m) => {
            const p = m.membershipId ? byId.get(m.membershipId) : undefined;
            return p ? [{ membershipId: p.id, name: p.user.preferredName ?? p.user.name, role: m.role, className: p.enrollments[0]?.class.name ?? null, ...(m.seat && m.seat !== "BY_LOT" ? { seat: m.seat } : {}) }] : [];
          }),
          ...(others.length ? { others } : {}),
          ...(council.termFrom ? { termFrom: council.termFrom } : {}),
          ...(council.termTo ? { termTo: council.termTo } : {}),
        }
      : null,
    canPost: Boolean(council) && (OFFICE.includes(c.role) || (c.role === "STUDENT" && isMember)),
    canKeep: c.role === "ADMIN",
  };
}

/** A college's councils of every year and the students on its other committees, for the office and the principal. */
export async function councilRecord(ctx: ActiveContext): Promise<CouncilRecord> {
  const c = callerOf(ctx, OFFICE);
  await assertCollege(c.schoolId);
  const [rows, zone] = await Promise.all([councilRows(c.schoolId), schoolZone(c.schoolId)]);
  const today = todayKey(zone);
  const [years, otherBodies] = await Promise.all([councilYears(c.schoolId, rows, councilAt(rows, today, zone)?.id ?? null, today), studentsOnOtherBodies(c.schoolId, zone)]);
  return { years, otherBodies };
}

/** Every council of the college, the newest year first, with how each was chosen. */
async function councilYears(schoolId: string, rows: readonly Row[], currentId: string | null, today: string): Promise<CouncilYear[]> {
  const read = rows.map((r) => ({ r, members: readJsonArray<Member>(r.membersJson), election: readJson<Election | null>(r.electionJson, null) }));
  const ids = new Set(read.flatMap(({ members, election }) => [...members, ...(election?.posts ?? []).flatMap((p) => p.candidates)]).flatMap((p) => (p.membershipId ? [p.membershipId] : [])));
  const [people, school] = await Promise.all([
    ids.size ? db.membership.findMany({ where: { schoolId, id: { in: [...ids] } }, select: { id: true, studentCode: true, status: true, leftAt: true } }) : [],
    db.school.findUnique({ where: { id: schoolId }, select: { region: true } }),
  ]);
  const byId = new Map(people.map((p) => [p.id, p]));
  const codeOf = (id: string | null) => (id ? (byId.get(id)?.studentCode ?? null) : null);
  const act = school?.region?.trim().toLowerCase() === "maharashtra";
  return read
    .map(({ r, members, election }) => {
      const hasLeft = (m: Member) => {
        const p = m.membershipId ? byId.get(m.membershipId) : undefined;
        return m.membershipId !== null && (!p || p.status !== "ACTIVE" || p.leftAt !== null);
      };
      const empty = act && (r.termTo === null || r.termTo >= today) ? COUNCIL_SEATS.filter((s) => !members.some((m) => m.seat === s && !hasLeft(m))) : [];
      return {
        id: r.id,
        name: r.name,
        termFrom: r.termFrom,
        termTo: r.termTo,
        current: r.id === currentId,
        version: versionOf(r),
        members: members.map((m) => ({ membershipId: m.membershipId, code: codeOf(m.membershipId), name: m.name, role: m.role, seat: m.seat ?? null, left: hasLeft(m) })),
        election: election ? { heldOn: election.heldOn, how: election.how, posts: election.posts.map((p) => ({ post: p.post, candidates: p.candidates.map((x) => ({ code: codeOf(x.membershipId), name: x.name, votes: x.votes, elected: x.elected })) })) } : null,
        ...(empty.length ? { emptySeats: [...empty] } : {}),
      };
    })
    .sort((a, b) => (b.termFrom ?? "").localeCompare(a.termFrom ?? "") || a.id.localeCompare(b.id));
}

/** The students on the college's other committees, by the seat they have there or by their account, now and before. */
async function studentsOnOtherBodies(schoolId: string, zone: string): Promise<CouncilRecord["otherBodies"]> {
  const seats = await db.committeeMember.findMany({
    where: { schoolId, committee: { kind: { not: "STUDENT_COUNCIL" } }, OR: [{ seat: "STUDENT" }, { member: { role: "STUDENT" } }] },
    select: { name: true, joinedOn: true, termEndsOn: true, leftAt: true, member: { select: { leftAt: true } }, committee: { select: { name: true, kind: true } } },
    orderBy: [{ committee: { name: "asc" } }, { createdAt: "desc" }, { id: "asc" }],
  });
  return seats.map((s) => ({ committee: s.committee.name, kind: s.committee.kind, name: s.name, from: s.joinedOn, to: [s.termEndsOn, ...[s.leftAt, s.member?.leftAt ?? null].map((d) => (d ? dateKeyInZone(d, zone) : null))].filter((d): d is string => d !== null).sort()[0] ?? null }));
}

/** The people named by code or by name, as they are kept. `mayHaveLeft`: of a council whose year is over; whoever is on this council's record already stays as well. */
async function peopleNamed<P extends { code: string; name: string }>(tx: Tx, schoolId: string, people: readonly P[], opts: { college: boolean; mayHaveLeft: boolean; onRecord: ReadonlySet<string> }, field: string): Promise<(P & { name: string; membershipId: string | null })[]> {
  const codes = [...new Set(people.map((p) => p.code).filter(Boolean))];
  const found = codes.length ? await tx.membership.findMany({ where: { schoolId, role: "STUDENT", studentCode: { in: codes, mode: "insensitive" } }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }], select: { id: true, studentCode: true, status: true, leftAt: true, user: { select: { name: true } } } }) : [];
  const students = found.filter((s) => (s.status === "ACTIVE" && (!opts.college || !s.leftAt)) || (opts.college && (opts.mayHaveLeft || opts.onRecord.has(s.id))));
  const byCode = new Map(students.map((s) => [(s.studentCode ?? "").toUpperCase(), s]));
  const unknown = codes.filter((code) => !byCode.has(code.toUpperCase()));
  if (unknown.length) throw new RuleRefusal("councilNotices.refuseUnknownCode", 422, { codes: unknown.join(", ") }, field);
  return people.map((p) => {
    const s = p.code ? byCode.get(p.code.toUpperCase())! : null;
    return { ...p, name: s ? s.user.name : p.name, membershipId: s?.id ?? null };
  });
}

/**
 * The office names a council and its members, by student code; the same set again changes nothing. A code that names no
 * student on the roll here is refused and said. A college's council of a new year is a new row, and one that is there is
 * corrected by its id. Audited council.save.
 */
export async function saveCouncil(ctx: ActiveContext, input: StudentCouncilSave): Promise<StudentCouncilView> {
  const c = callerOf(ctx, ["ADMIN"]);
  const [kind, zone] = await Promise.all([institutionKindOf(c.schoolId), schoolZone(c.schoolId)]);
  const college = isCollegeKind(kind);
  if (input.termFrom || input.councilId || input.election !== undefined || input.members.some((m) => m.seat || !m.code)) await assertCollege(c.schoolId);
  if (!college && input.members.length > 40) throw new RuleRefusal("common.checkTheForm", 422, undefined, "members");
  const today = todayKey(zone);
  if (input.election && input.election.heldOn > today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "heldOn");
  const saved = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`council:${c.schoolId}`}))`;
    const rows = await councilRows(c.schoolId, tx);
    const own = input.councilId ? rows.find((r) => r.id === input.councilId) : undefined;
    if (input.councilId && !own) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    const sameYear = !own && input.termFrom ? rows.find((r) => r.termFrom === input.termFrom) : undefined;
    const existing = own ?? (input.termFrom ? undefined : (councilAt(rows, today, zone) ?? undefined));
    // Between two years nobody says of which council this list is.
    if (!existing && !input.termFrom && rows.length > 0) throw new RuleRefusal("councilNotices.refuseSayYear", 409);
    const base = existing ?? sameYear;
    const [termFrom, termTo] = [input.termFrom ?? base?.termFrom ?? null, input.termTo ?? base?.termTo ?? null];

    const was = readJsonArray<Member>(base?.membersJson);
    const election = readJson<Election | null>(base?.electionJson, null);
    const over = termTo !== null && termTo < today;
    const people = { college, mayHaveLeft: over, onRecord: new Set([...was, ...(election?.posts ?? []).flatMap((p) => p.candidates)].flatMap((p) => (p.membershipId ? [p.membershipId] : []))) };
    const members: Member[] = [];
    const seats = new Map<string, string | null | undefined>();
    for (const m of await peopleNamed(tx, c.schoolId, input.members, people, "members")) {
      const key = m.membershipId ?? m.name.toLowerCase();
      if (seats.has(key)) {
        // One line for each student: in two seats, one of them would be lost unsaid.
        if (m.seat !== seats.get(key)) throw new RuleRefusal("councilNotices.refuseTwoSeats", 422, { name: m.name }, "members");
        continue;
      }
      seats.set(key, m.seat);
      const seat = m.seat === undefined ? was.find((w) => w.membershipId !== null && w.membershipId === m.membershipId)?.seat : m.seat;
      members.push({ name: m.name, role: m.role, membershipId: m.membershipId, ...(seat ? { seat } : {}) });
    }
    const chosen: Election | null = input.election === undefined ? election : input.election && { heldOn: input.election.heldOn, how: input.election.how, posts: [] };
    if (input.election && chosen)
      for (const p of input.election.posts) chosen.posts.push({ post: p.post, candidates: (await peopleNamed(tx, c.schoolId, p.candidates, people, "election")).map((x) => ({ name: x.name, membershipId: x.membershipId, votes: x.votes, elected: x.elected })) });
    const to = { name: input.name, membersJson: JSON.stringify(members), termFrom, termTo, electionJson: chosen ? JSON.stringify(chosen) : null };
    if (base && versionOf(base) === versionOf(to)) return null;
    if (sameYear) throw new RuleRefusal("councilNotices.refuseYearTaken", 409, undefined, "termFrom");
    if (existing && input.version !== undefined && input.version !== versionOf(existing)) throw new RuleRefusal("councilNotices.refuseChanged", 409);
    if (termFrom) {
      const beside = rows.find((r) => r.id !== existing?.id && r.termFrom !== null && (termTo === null || r.termFrom <= termTo) && (r.termTo === null || r.termTo >= termFrom));
      if (beside) throw new RuleRefusal("councilNotices.refuseYearsMeet", 409, undefined, "termFrom");
    }
    const { id } = existing ? await tx.committee.update({ where: { id: existing.id }, data: to, select: { id: true } }) : await tx.committee.create({ data: { schoolId: c.schoolId, kind: "STUDENT_COUNCIL", ...to }, select: { id: true } });
    const sat = councilAt(rows, today, zone);
    const stillSits = sat?.id === id || councilAt([...rows.filter((r) => r.id !== id), { id, ...to, createdAt: existing?.createdAt ?? new Date() }], today, zone)?.id === sat?.id;
    return { id, replaced: stillSits ? null : (sat?.name ?? null), members, created: !existing, termFrom, fresh: college && !over ? members.flatMap((m) => (m.membershipId && !was.some((w) => w.membershipId === m.membershipId) ? [m.membershipId] : [])) : [] };
  });
  if (!saved) return councilView(ctx);
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "council.save", targetType: "Committee", targetId: saved.id, meta: { members: saved.members.length, created: saved.created, ...(saved.termFrom ? { termFrom: saved.termFrom } : {}) } });
  if (saved.fresh.length) for (const m of await db.membership.findMany({ where: { schoolId: c.schoolId, id: { in: saved.fresh }, status: "ACTIVE", leftAt: null }, select: { userId: true } })) await notify({ userId: m.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "councilNotices.notifyNamed", titleVars: { name: input.name }, url: "/bulletin/council" });
  return { ...(await councilView(ctx)), ...(saved.replaced ? { replaced: saved.replaced } : {}) };
}

/** A council entered by mistake goes; one that posted a notice or met stays on record. */
export async function removeCouncil(ctx: ActiveContext, councilId: string): Promise<StudentCouncilView> {
  const c = callerOf(ctx, ["ADMIN"]);
  await assertCollege(c.schoolId);
  if (!(await db.committee.findFirst({ where: { id: councilId, schoolId: c.schoolId, kind: "STUDENT_COUNCIL" }, select: { id: true } }))) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const gone = await db.committee.deleteMany({ where: { id: councilId, schoolId: c.schoolId, kind: "STUDENT_COUNCIL", meetings: { none: {} }, councilNotices: { none: {} } } });
  if (gone.count === 0) throw new RuleRefusal("councilNotices.refuseOnRecord", 409);
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "council.remove", targetType: "Committee", targetId: councilId, meta: {} });
  return councilView(ctx);
}

/** A notice signed by the council: a member's waits for the office's review, the office's is live. */
export async function postCouncilNotice(ctx: ActiveContext, input: StudentCouncilNoticeSave): Promise<{ postId: string; status: "PENDING" | "APPROVED" }> {
  const c = callerOf(ctx, READ);
  const view = await councilView(ctx);
  if (!view.council) throw new RuleRefusal("councilNotices.refuseNoCouncil", 409);
  if (!view.canPost) throw new AccessError("councilNotices.refuseNotMember");
  const created = await createPost(ctx, {
    scope: "SCHOOL",
    title: input.title,
    body: input.body,
    tags: [],
    media: [],
    category: "COUNCIL",
    // A student's post is for everyone (createPost holds that); the office may narrow the council's notice.
    audience: OFFICE.includes(c.role) ? input.audience : "ALL",
    authorCommitteeId: view.council.id,
  });
  return { postId: created.postId, status: created.status === "APPROVED" ? "APPROVED" : "PENDING" };
}
