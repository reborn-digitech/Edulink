/**
 * THE SAMPLE LETTERS (24 December 2026): what ZZ Vidya and the demo colleges keep in their register of approvals, entered
 * through the register's own functions, as a college's office enters them.
 *
 *   buildSampleLetters   this session's affiliation and the yearly approval of each council that has a course here, with
 *                        the seats of every course; the fire certificate, the occupancy certificate, and next session's
 *                        affiliation as planned. The seats are the numbers the courses already hold, so that no figure
 *                        of a return moves. Called when the courses are all there.
 *   buildSamplePoints    the points raised: a condition of the affiliation answered, sent and accepted, and a shortfall
 *                        answered by the person named and still to be sent; NAAC's question on last year's report, and
 *                        one on the peer team's visit, where the college has them. Called at the END, when they exist.
 *
 * No paper is stored with a letter: the rows say what a letter says and nobody's file is made up. Run again, a letter is
 * found by its number and a point by its words, and nothing is written.
 */
import type { PrismaClient } from "@prisma/client";
import { approvalSaveSchema, pointsAddSchema } from "@edulink/contracts";
import { addPoints, closePoint, markPointSent, replyToPoint } from "../src/lib/approval-points";
import { saveApproval } from "../src/lib/approvals";
import { actorOf, atADesk, dayFromNow, passed } from "./at-a-desk";

export type LettersOf = {
  schoolId: string;
  /** The first calendar year of the session that runs. */
  year: number;
  /** "ZZ " at a test college, nothing at a demo one. */
  mark: string;
  /** The office's own membership, which enters everything. */
  office: string;
};
/** The colleagues whom a point is given to, by membership. */
export type PointsOf = LettersOf & { library: string; staffing: string; iqac: string };

const affiliationNumber = (s: LettersOf, code: string) => `${s.mark}AFF/${code}/${s.year}/118`;

export async function buildSampleLetters(db: PrismaClient, s: LettersOf): Promise<number> {
  const { year, mark } = s;
  const college = await db.school.findUniqueOrThrow({ where: { id: s.schoolId }, select: { code: true, aicteApprovalRef: true } });
  const courses = await db.programme.findMany({ where: { schoolId: s.schoolId, archivedAt: null, intake: { gt: 0 } }, orderBy: { code: "asc" }, select: { id: true, intake: true, regulator: true } });
  const seatsOf = (rows: typeof courses) => rows.map((p) => ({ programmeId: p.id, seats: p.intake }));
  const session = { fromSession: year, toSession: year };
  const councils = [...new Set(courses.map((p) => p.regulator))].filter((r) => r !== "UGC").sort();

  const letters = [
    { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", appliedOn: `${year - 1}-12-15`, letterNumber: affiliationNumber(s, college.code), letterDate: `${year}-05-20`, ...session, validUntil: `${year + 1}-05-31`, seats: seatsOf(courses) },
    ...councils.map((body) => ({
      kind: "COUNCIL_YEARLY", body, appliedOn: `${year}-01-20`, ...session, validUntil: `${year + 1}-06-30`, letterDate: `${year}-04-30`,
      // The college's own page names AICTE's letter: the register and the page speak of one.
      letterNumber: (body === "AICTE" && college.aicteApprovalRef?.split(",")[0]) || `${mark}${body}/${college.code}/${year}/42`,
      seats: seatsOf(courses.filter((p) => p.regulator === body)),
    })),
    { kind: "FIRE_SAFETY", body: "FIRE_SERVICE", letterNumber: `${mark}FIRE/${college.code}/${year}/7`, letterDate: `${year}-04-01`, validUntil: `${year + 1}-03-31`, note: `${mark}The main building and the hostel.` },
    { kind: "OCCUPANCY", body: "LOCAL_AUTHORITY", letterNumber: `${mark}OCC/${college.code}/2011/3`, letterDate: "2011-06-14", note: `${mark}The main building.` },
    // A year asked for ahead of the calendar still has no letter of a day to come.
  ].map((l) => approvalSaveSchema.parse({ ...l, letterDate: passed(l.letterDate), ...("appliedOn" in l ? { appliedOn: passed(l.appliedOn) } : {}) }));

  return atADesk(async () => {
    const office = await actorOf(db, s.schoolId, s.office);
    let made = 0;
    for (const letter of letters) {
      if (await db.collegeApproval.findFirst({ where: { schoolId: s.schoolId, letterNumber: letter.letterNumber }, select: { id: true } })) continue;
      await saveApproval(office, letter);
      made += 1;
    }
    // Next session's, not applied for yet: the reminder and the standing are read from it. An application entered since stands in its place.
    if (!(await db.collegeApproval.findFirst({ where: { schoolId: s.schoolId, kind: "AFFILIATION_YEARLY", fromSession: year + 1 }, select: { id: true } }))) {
      await saveApproval(office, approvalSaveSchema.parse({ kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "PLANNED", fromSession: year + 1, toSession: year + 1, note: `${mark}To be applied for in December.` }));
      made += 1;
    }
    return made;
  });
}

export async function buildSamplePoints(db: PrismaClient, s: PointsOf): Promise<number> {
  const { schoolId, year, mark } = s;
  const { code } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { code: true } });
  const [letter, report, visit] = await Promise.all([
    db.collegeApproval.findFirstOrThrow({ where: { schoolId, letterNumber: affiliationNumber(s, code) }, select: { id: true } }),
    db.collegeFiling.findFirst({ where: { schoolId, kind: "AQAR", year: year - 1 }, orderBy: { generatedAt: "asc" }, select: { id: true } }),
    db.peerTeamVisit.findFirst({ where: { schoolId, framework: "NAAC" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);
  const received = passed(`${year}-05-25`);
  return atADesk(async () => {
    const office = await actorOf(db, schoolId, s.office);
    let made = 0;
    /** The point's id where it is new; null where it stands, whatever became of it since. */
    const raise = async (point: { approvalId?: string; filingId?: string; visitId?: string; kind: string; text: string; receivedOn: string; dueOn: string | null; ownerMembershipId: string }) => {
      const { text, ...rest } = point;
      if (await db.collegeApprovalPoint.findFirst({ where: { schoolId, text }, select: { id: true } })) return null;
      made += 1;
      return (await addPoints(office, pointsAddSchema.parse({ ...rest, texts: [text] }))).ids[0]!;
    };

    const condition = await raise({ approvalId: letter.id, kind: "CONDITION", text: `${mark}The library's reading hall is to seat sixty before the session begins; report the work done.`, receivedOn: received, dueOn: `${year}-07-31`, ownerMembershipId: s.library });
    if (condition) {
      await replyToPoint(await actorOf(db, schoolId, s.library), condition, { reply: `${mark}Sixty-four seats are in place since June; the photographs are at the library's desk.` });
      await markPointSent(office, condition, { sentOn: passed(`${year}-07-10`) });
      await closePoint(office, condition, { result: "ACCEPTED", closedOn: passed(`${year}-08-05`), next: null });
    }
    const shortfall = await raise({ approvalId: letter.id, kind: "DEFICIENCY", text: `${mark}Two teaching posts were vacant on the day of the visit; send the appointment letters.`, receivedOn: received, dueOn: dayFromNow(21), ownerMembershipId: s.staffing });
    if (shortfall) await replyToPoint(await actorOf(db, schoolId, s.staffing), shortfall, { reply: `${mark}One post is filled; the interview for the other is on the notice board.` });
    if (report) await raise({ filingId: report.id, kind: "QUESTION", text: `${mark}Upload the minutes of the two meetings of the quality cell that the report names.`, receivedOn: dayFromNow(-4), dueOn: dayFromNow(11), ownerMembershipId: s.iqac });
    if (visit) await raise({ visitId: visit.id, kind: "QUESTION", text: `${mark}The chair asks for the programme of the second day before the team travels.`, receivedOn: dayFromNow(-2), dueOn: dayFromNow(14), ownerMembershipId: s.iqac });
    return made;
  });
}
