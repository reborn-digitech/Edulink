import "server-only";
import { academicYearOf, type FresherMentors, type FresherMentorSave } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { onAntiRaggingCommittee } from "./anti-ragging";
import { audit } from "./audit";
import { nameOf } from "./college-office";
import { todayKey } from "./dates";
import { db } from "./db";
import { assertCollege, assertModuleOn } from "./modules";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";

/**
 * SENIORS FOR FRESHERS (29 December 2026): the mentoring cell the ragging rules of 2009 ask a college to keep. A fresher
 * is a student in their first year at this college, whatever year of the course they entered; a senior is any student who
 * came before. Each fresher has one senior in a year, and changing the senior changes the row. The office, the principal
 * and the anti-ragging committee keep the list; the two people read their own, by name, and nobody writes a note on either.
 */
type Tx = typeof db;
const WITHOUT_SHOWN = 200;
const SENIORS_SHOWN = 50;

/** The office, the principal and whoever sits on the anti-ragging committee: the freshers' survey on ragging (ragging-surveys.ts) is theirs too. */
export async function keeper(ctx: ActiveContext): Promise<{ schoolId: string; userId: string }> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role) throw new AccessError("access.noActiveSchoolSelected");
  if (ctx.role !== "ADMIN" && ctx.role !== "PRINCIPAL" && !(await onAntiRaggingCommittee(ctx))) throw new AccessError("access.wrongRoleForThisAction");
  await assertCollege(ctx.schoolId);
  await assertModuleOn(ctx.schoolId, "IQAC");
  return { schoolId: ctx.schoolId, userId: ctx.user.id };
}

const yearNow = async (schoolId: string, now: Date) => academicYearOf(todayKey(await schoolZone(schoolId), now));

type Student = { id: string; userId: string; name: string; detail: string; entry: number | null; here: boolean; programmeId: string | null; code: string };
/** The students asked for, with the year each came in: the academic seat's, else the enrolment's. `here`: neither left nor finished. */
async function studentsOf(client: Tx, schoolId: string, where: { id?: { in: string[] }; leftAt?: null }): Promise<Student[]> {
  const [codes, rows] = await Promise.all([
    client.programme.findMany({ where: { schoolId }, select: { id: true, code: true } }),
    client.membership.findMany({
      where: { schoolId, role: "STUDENT", ...where },
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
      select: {
        id: true,
        userId: true,
        studentCode: true,
        status: true,
        leftAt: true,
        user: { select: { name: true, preferredName: true } },
        academicSeat: { select: { entryYear: true, status: true, programmeId: true } },
        programmeEnrolments: { where: { status: "ACTIVE" }, orderBy: { createdAt: "desc" }, take: 1, select: { yearOfEntry: true, programmeId: true } },
      },
    }),
  ]);
  const code = new Map(codes.map((p) => [p.id, p.code]));
  return rows.map((m) => {
    const place = m.academicSeat ?? m.programmeEnrolments[0];
    return {
      id: m.id,
      userId: m.userId,
      name: nameOf(m.user),
      detail: [place && code.get(place.programmeId), m.studentCode].filter(Boolean).join(" · "),
      entry: m.academicSeat?.entryYear ?? m.programmeEnrolments[0]?.yearOfEntry ?? null,
      here: m.leftAt === null && m.status === "ACTIVE" && (m.academicSeat ? m.academicSeat.status === "ACTIVE" : place !== undefined),
      programmeId: place?.programmeId ?? null,
      code: m.studentCode ?? "",
    };
  });
}
const isFresher = (s: Student, year: number) => s.here && s.entry === year;
const isSenior = (s: Student, year: number) => s.here && s.entry !== null && s.entry < year;
/** The students in their first year here today, by membership: all of them, or those among `ids`. */
export async function freshersHere(schoolId: string, now: Date = new Date(), ids?: string[]): Promise<Set<string>> {
  const year = await yearNow(schoolId, now);
  return new Set((await studentsOf(db, schoolId, { leftAt: null, ...(ids ? { id: { in: ids } } : {}) })).filter((s) => isFresher(s, year)).map((s) => s.id));
}
const person = (s: Student) => ({ membershipId: s.id, name: s.name, detail: s.detail });

/** The list of a year. A year that is over is read as it was kept, and written no more. */
export async function fresherMentors(ctx: ActiveContext, asked: { year?: number; programmeId?: string; find?: string } = {}, now: Date = new Date()): Promise<FresherMentors> {
  const desk = await keeper(ctx);
  const current = await yearNow(desk.schoolId, now);
  const year = asked.year ?? current;
  if (year > current) throw new RuleRefusal("duties.freshers.refuseYear", 422, undefined, "year");
  const rows = await db.fresherMentor.findMany({ where: { schoolId: desk.schoolId, year }, select: { seniorMembershipId: true, fresherMembershipId: true } });
  const [everybody, programmes] = await Promise.all([
    year === current ? studentsOf(db, desk.schoolId, { leftAt: null }) : Promise.resolve([]),
    db.programme.findMany({ where: { schoolId: desk.schoolId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
  ]);
  const known = new Map(everybody.map((s) => [s.id, s]));
  const missing = [...new Set(rows.flatMap((r) => [r.seniorMembershipId, r.fresherMembershipId]))].filter((id) => !known.has(id));
  for (const s of missing.length ? await studentsOf(db, desk.schoolId, { id: { in: missing } }) : []) known.set(s.id, s);
  const ofProgramme = (s: Student) => !asked.programmeId || s.programmeId === asked.programmeId;
  const byName = (a: Student, b: Student) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  const groups = new Map<string, Student[]>();
  const cared = new Set<string>();
  for (const r of rows) {
    const [senior, fresher] = [known.get(r.seniorMembershipId), known.get(r.fresherMembershipId)];
    // A fresher who has left needs no senior any more; in a year that is over the list stays as it was kept.
    if (!senior || !fresher || (year === current && !fresher.here)) continue;
    if (senior.here) cared.add(fresher.id);
    if (ofProgramme(fresher)) groups.set(senior.id, [...(groups.get(senior.id) ?? []), fresher]);
  }
  const freshers = everybody.filter((s) => isFresher(s, year));
  const without = freshers.filter((s) => !cared.has(s.id) && ofProgramme(s));
  const find = asked.find?.trim().toLowerCase();
  const seniors = find ? everybody.filter((s) => isSenior(s, year) && (s.name.toLowerCase().includes(find) || s.code.toLowerCase().includes(find))) : [];
  return {
    year,
    canWrite: year === current,
    groups: [...groups].map(([id, list]) => ({ senior: known.get(id)!, list: list.sort(byName) })).sort((a, b) => byName(a.senior, b.senior)).map(({ senior, list }) => ({ senior: { ...person(senior), left: year === current && !senior.here }, freshers: list.map(person) })),
    without: without.slice(0, WITHOUT_SHOWN).map(person),
    withoutTotal: without.length,
    seniors: seniors.slice(0, SENIORS_SHOWN).map(person),
    seniorsTotal: seniors.length,
    programmes,
    freshers: freshers.length,
  };
}

/** Freshers given a senior, given another, or left without one, in the year that runs. Each who gains or loses somebody is told once; a second press changes nothing. */
export async function saveFresherMentors(ctx: ActiveContext, input: FresherMentorSave, now: Date = new Date()): Promise<{ changed: number }> {
  const desk = await keeper(ctx);
  const year = await yearNow(desk.schoolId, now);
  const to = input.seniorMembershipId;
  const asked = new Map(input.freshers.map((f) => [f.membershipId, f.was]));
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`fresher-mentors:${desk.schoolId}`}))`;
    const held = new Map((await tx.fresherMentor.findMany({ where: { schoolId: desk.schoolId, year, fresherMembershipId: { in: [...asked.keys()] } }, select: { fresherMembershipId: true, seniorMembershipId: true } })).map((r) => [r.fresherMembershipId, r.seniorMembershipId]));
    const people = new Map((await studentsOf(tx, desk.schoolId, { id: { in: [...new Set([...asked.keys(), ...held.values(), ...(to ? [to] : [])])] } })).map((s) => [s.id, s]));
    const senior = to ? people.get(to) : null;
    if (to && (!senior || !isSenior(senior, year))) throw new RuleRefusal("duties.freshers.refuseSenior", 422, undefined, "seniorMembershipId");
    const change = [...asked.keys()].filter((id) => (held.get(id) ?? null) !== to);
    for (const id of change) {
      const s = people.get(id);
      // Taken away, the row may be of somebody who has left; given, only a fresher who is here.
      if (!s || (to && !isFresher(s, year))) throw new RuleRefusal("duties.freshers.refuseFresher", 422, undefined, "freshers");
      const was = asked.get(id);
      if (was !== undefined && (was || null) !== (held.get(id) ?? null)) throw new RuleRefusal("duties.freshers.refuseChanged", 409, { name: s.name });
    }
    if (change.length === 0) return null;
    if (to) for (const id of change) await tx.fresherMentor.upsert({ where: { fresherMembershipId_year: { fresherMembershipId: id, year } }, create: { schoolId: desk.schoolId, year, seniorMembershipId: to, fresherMembershipId: id, byUserId: desk.userId }, update: { seniorMembershipId: to, byUserId: desk.userId } });
    else await tx.fresherMentor.deleteMany({ where: { schoolId: desk.schoolId, year, fresherMembershipId: { in: change } } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: to ? "duties.fresherMentors.give" : "duties.fresherMentors.take", targetType: "School", targetId: desk.schoolId, meta: { year, freshers: change.length } }, tx);
    return { change: change.map((id) => people.get(id)!), senior, before: [...new Set(change.flatMap((id) => held.get(id) ?? []))].flatMap((id) => people.get(id) ?? []) };
  });
  if (!done) return { changed: 0 };
  const { change, senior, before } = done;
  const tell = (s: Student, titleKey: "duties.freshers.notifyFresher" | "duties.freshers.notifyFresherGone" | "duties.freshers.notifySenior", titleVars?: Record<string, string>) =>
    s.here ? notify({ userId: s.userId, schoolId: desk.schoolId, kind: "SYSTEM", titleKey, titleVars, bodyKey: "duties.freshers.notifyBody", url: "/student/academics" }).catch(() => undefined) : undefined;
  await Promise.all([...change.map((s) => (senior ? tell(s, "duties.freshers.notifyFresher", { name: senior.name }) : tell(s, "duties.freshers.notifyFresherGone"))), ...[...(senior ? [senior] : []), ...before].map((s) => tell(s, "duties.freshers.notifySenior"))]);
  return { changed: change.length };
}

/** What a student reads of it on their own page: this year's senior, and the freshers they guide, by name. Undefined where nobody was given to them. */
export async function ownFirstYear(schoolId: string, membershipId: string, now: Date = new Date()): Promise<{ senior: string | null; freshers: string[] } | undefined> {
  const year = await yearNow(schoolId, now);
  const rows = await db.fresherMentor.findMany({ where: { schoolId, year, OR: [{ seniorMembershipId: membershipId }, { fresherMembershipId: membershipId }] }, select: { seniorMembershipId: true, fresherMembershipId: true } });
  if (rows.length === 0) return undefined;
  const people = (await studentsOf(db, schoolId, { id: { in: rows.flatMap((r) => [r.seniorMembershipId, r.fresherMembershipId]) } })).filter((s) => s.here);
  const senior = rows.find((r) => r.fresherMembershipId === membershipId)?.seniorMembershipId;
  const guided = new Set(rows.filter((r) => r.seniorMembershipId === membershipId).map((r) => r.fresherMembershipId));
  return { senior: people.find((s) => s.id === senior)?.name ?? null, freshers: people.filter((s) => guided.has(s.id)).map((s) => s.name) };
}
