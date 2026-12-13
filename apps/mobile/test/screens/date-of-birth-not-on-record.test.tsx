import { fireEvent, screen } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { ToastProvider } from "@/components";
import { FamilySessions } from "@/screens/family/sessions";
import { PostDetail } from "@/screens/family/post-detail";
import { FamilyHostelScreen } from "@/screens/hostel/family";
import { StudentPlacementScreen } from "@/screens/placement/student";
import { StudentConsentScreen } from "@/screens/college/consent";
import { Competitions } from "@/screens/shared/competitions";
import { CompetitionDetail } from "@/screens/shared/competition-detail";
import { FamilyAgenda } from "@/screens/family/agenda";
import { AlumniDirectory } from "@/screens/alumni/directory";
import { TeacherProfile } from "@/screens/teacher/profile";
import { json, me, mountStaff, type Answers } from "./staff-harness";

/**
 * A DATE OF BIRTH THAT IS NOT ON RECORD IS TOLD TO THE PERSON, ON THE PHONE (decision 0012's amendment to point 32,
 * clauses (e) and (h)). Each of the seven places held here, which makes a student or a former pupil wait for a
 * guardian, or refuses them, because they count as under eighteen, answers with the form of the sentence where it is
 * theirs to read: "Your date of birth is not on your school's record. Ask your school's office to add it.", at a
 * college with college for school, and after it, where the answer says so, the sentence that the office can do this
 * once Shalaghar has checked the school.
 * Every screen that draws such a place draws that answer after the place's own words; an answer without it draws the
 * place's own words alone. A refusal is the server's own sentence, which a screen shows as it is sent.
 */

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params, usePathname: () => "/" }));
jest.mock("expo-image", () => {
  const React = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return { Image: (props: object) => React.createElement(View, { ...props, testID: "expo-image" }) };
});
jest.setTimeout(30_000);

type Note = { college: boolean; afterCheck: boolean };
/** What an answer may carry, and the words a screen then draws: the sentence alone in a school's form, and the two in a college's. */
const TOLD: { note: Note; words: string }[] = [
  { note: { college: false, afterCheck: false }, words: "Your date of birth is not on your school's record. Ask your school's office to add it." },
  {
    note: { college: true, afterCheck: true },
    words: "Your date of birth is not on your college's record. Ask your college's office to add it. Your college's office can do this once Shalaghar has checked your college.",
  },
];
const ANY_OF_IT = /Your date of birth is not on your/;
const withNote = (note: Note | undefined) => (note ? { birthdateNotOnRecord: note } : {});

const atCollege = (role: RoleCode, modules: string[]) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules, institutionKind: "COLLEGE" });
const withModules = (role: RoleCode, modules: string[]) => ({ ...me(role), modules });
const iso = "2026-10-04T05:00:00.000Z";

/**
 * A screen mounted once for each answer that carries the sentence, and once for an answer that carries none: `drawn`
 * waits for the place's own words and holds what stands with them.
 */
async function eachAnswer(mount: (note: Note | undefined) => Promise<{ unmount: () => unknown }>, drawn: (words: string | null) => Promise<void>) {
  for (const { note, words } of TOLD) {
    const mounted = await mount(note);
    await drawn(words);
    await mounted.unmount();
  }
  await mount(undefined);
  await drawn(null);
}

beforeEach(() => {
  mockRouter.push.mockReset();
  mockRouter.params = {};
});

describe("a date of birth that is not on record is told to the person, on the phone", () => {
  it("a seat at a session: the sentence stands under a booking that waits for a guardian and after the note that a parent pays, as the answer carries it; an answer without it draws the place's own words alone", async () => {
    const booking = { id: "b1", kind: "ONE_TO_ONE", title: "ZZ Ask an engineer", startsAt: "2030-10-07T10:00:00.000Z", endsAt: "2030-10-07T10:30:00.000Z", providerName: "ZZ Dr Rao", providerKind: "EXPERT", purpose: "ZZ How do bridges stand?", status: "PENDING_CONSENT", meetingUrl: null, lateCancel: false, rating: null, paid: false, pricePaise: 0, payment: null, canConsent: false, canPay: false, canCancel: true, canRate: false, canReportUnheld: false };
    const priced = { id: "s3", kind: "ONE_TO_ONE", title: "ZZ Priced one-to-one", startsAt: "2030-10-10T10:00:00.000Z", endsAt: "2030-10-10T11:00:00.000Z", seatsLeft: 1, providerName: "ZZ Dr Rao", providerKind: "EXPERT", providerHeadline: "ZZ Careers in engineering", pricePaise: 20000, freeSeat: false };
    const answer = (note: Note | undefined) => ({
      freeCancelHours: 12,
      paymentsOn: true,
      children: [{ id: "m-child", name: "ZZ Asha", schoolName: "ZZ School", timeZone: "Asia/Kolkata", selfPays: false, allowance: { ONE_TO_ONE: { allowed: 2, used: 1, left: 1 }, WORKSHOP: { allowed: 2, used: 0, left: 2 } }, bookings: [booking], open: [priced], ...withNote(note) }],
    });
    await eachAnswer(
      (note) => mountStaff(<FamilySessions />, "STUDENT", { "GET /api/v1/gigs/sessions": () => json(answer(note)) }),
      async (words) => {
        expect(await screen.findByText("Waiting for a guardian")).toBeTruthy();
        expect(screen.getByText("Your parent or guardian pays for this seat. Asking sends them your request.")).toBeTruthy();
        if (words) expect(screen.getAllByText(words)).toHaveLength(2);
        else expect(screen.queryByText(ANY_OF_IT)).toBeNull();
      },
    );
  });

  it("a permission slip: the sentence stands after the slip's own words where the slip is withheld from the student, as the answer carries it; an answer without it draws the slip's own words alone", async () => {
    const post = {
      id: "p1", scope: "SCHOOL", category: "EVENTS", title: "ZZ Planetarium trip", body: "Friday on the field.", tags: [], media: [], status: "APPROVED", rejectionReason: null, pinned: false, createdAt: "2026-09-08T10:00:00.000Z", schoolId: "s1",
      className: null, audience: "ALL", audienceGrade: null, requiresAck: true, canAck: true, acked: false, ackCount: 0, author: { id: "u-t", name: "ZZ Teacher", avatarKey: null, membershipId: "m-t", role: "TEACHER" }, reactions: {}, myReactions: [],
      commentsWillBeHeld: false, comments: [], ackReport: [], consentQuestion: "May your child go?", consentBy: "2099-12-31",
    };
    const answers = (note: Note | undefined): Answers => ({
      "GET /api/v1/shared/bulletin/p1": () => json(post),
      "GET /api/v1/shared/bulletin/p1/consent": () => json({ question: "May your child go?", consentBy: "2099-12-31", open: true, children: [], ...withNote(note) }),
    });
    await eachAnswer(
      (note) => {
        mockRouter.params = { postId: "p1" };
        return mountStaff(
          <ToastProvider>
            <PostDetail />
          </ToastProvider>,
          "STUDENT",
          answers(note),
        );
      },
      async (words) => {
        expect(await screen.findByText("May your child go?")).toBeTruthy();
        expect(await screen.findByText("None of your children is asked this.")).toBeTruthy();
        if (words) expect(screen.getByText(words)).toBeTruthy();
        else expect(screen.queryByText(ANY_OF_IT)).toBeNull();
      },
    );
  });

  it("hostel leave: the sentence stands under an ask that waits for a guardian, as the answer carries it; an answer without it draws the ask's own words alone", async () => {
    const leave = { id: "czz00000000000000000leav1", allotmentId: "a1", membershipId: "czz000000000000000000pup1", name: "ZZ Asha", className: "ZZ 5A", hostelName: "ZZ Tilak House", roomNumber: "101", kind: "HOME", fromAt: "2026-10-10T10:30:00.000Z", toAt: "2026-10-12T12:30:00.000Z", destination: "ZZ Pune", reason: "", status: "AWAITING_CONSENT", requestedByName: "ZZ Asha", consentAt: null, consentByName: null, decidedAt: null, decidedByName: null, decisionNote: null, outAt: null, inAt: null, late: false, isMinor: true };
    const answer = (note: Note | undefined) => ({
      child: { membershipId: "czz000000000000000000pup1", name: "ZZ Asha" },
      allotment: { hostelName: "ZZ Tilak House", hostelKind: "MIXED", roomNumber: "101", floor: "1", bed: 1, fromDate: "2026-06-15", wardenName: "ZZ Sudhir" },
      tonight: { dateKey: "2026-10-04", slot: "NIGHT", status: "NOT_TAKEN" },
      leave: [leave],
      menuToday: [],
      canRequestLeave: true,
      canConsent: false,
      ...withNote(note),
    });
    await eachAnswer(
      (note) => mountStaff(<FamilyHostelScreen />, "STUDENT", { "GET /api/v1/family/hostel": () => json(answer(note)) }, { me: withModules("STUDENT", ["HOSTEL"]) }),
      async (words) => {
        expect(await screen.findByText(/Waiting for a guardian$/)).toBeTruthy();
        if (words) expect(screen.getByText(words)).toBeTruthy();
        else expect(screen.queryByText(ANY_OF_IT)).toBeNull();
      },
    );
  });

  it("a placement: the sentence stands under an application that waits for a guardian's consent, as the answer carries it; an answer without it draws the application alone; and under an application withdrawn before a guardian consented it is not drawn", async () => {
    const record = { cgpa: 7.5, liveBacklogs: 0, attendancePct: 85, programmeId: "p1", programmeName: "ZZ BSc Physics", batchYear: 2027, gender: null, category: null };
    const drive = { id: "d2", title: "ZZ Analyst d2", companyId: "c1", companyName: "ZZ Zeta Analytics", companyVerified: true, kind: "ON_CAMPUS", status: "OPEN", packageMinRupees: 600_000, packageMaxRupees: 700_000, hostName: "ZZ Vidya College", hosted: true, nextAt: null, applicants: 1, offers: 0, createdAt: iso, jd: "", bond: "", venues: "", rounds: [{ n: 1, kind: "TECHNICAL_INTERVIEW", note: "", at: null }], schedule: [] };
    const application = { id: "a1", driveId: "d2", studentMembershipId: "m1", studentName: "ZZ Riya", schoolName: "ZZ Vidya College", appliedAt: iso, consentAt: null, status: "APPLIED", round: null, record, skills: [], results: [], offer: null };
    const answer = (note: Note | undefined) => ({
      batchYear: 2027,
      profile: { skills: [], certifications: [], projects: [], optedOut: false, dreamFlag: false, higherStudies: false, entrepreneur: false, consentAt: null },
      record,
      drives: [{ drive, eligible: true, failed: [], application }],
      offers: [],
      internships: [],
      internshipCredits: 0,
      prep: [],
      mentorSlots: [],
      ...withNote(note),
    });
    // An application withdrawn before a guardian consented waits for nobody: the answer's sentence is not drawn under it.
    const withdrawn = await mountStaff(<StudentPlacementScreen />, "STUDENT", { "GET /api/v1/student/placement": () => json({ ...answer({ college: false, afterCheck: false }), drives: [{ drive, eligible: true, failed: [], application: { ...application, status: "WITHDRAWN" } }] }) }, { me: atCollege("STUDENT", ["ACADEMICS", "PLACEMENT"]) });
    expect(await screen.findByText("Withdrawn")).toBeTruthy();
    expect(screen.queryByText(ANY_OF_IT)).toBeNull();
    await withdrawn.unmount();
    await eachAnswer(
      (note) => mountStaff(<StudentPlacementScreen />, "STUDENT", { "GET /api/v1/student/placement": () => json(answer(note)) }, { me: atCollege("STUDENT", ["ACADEMICS", "PLACEMENT"]) }),
      async (words) => {
        expect(await screen.findByText("ZZ Analyst d2 · ZZ Zeta Analytics")).toBeTruthy();
        expect(screen.getByText("Applied")).toBeTruthy();
        if (words) expect(screen.getByText(words)).toBeTruthy();
        else expect(screen.queryByText(ANY_OF_IT)).toBeNull();
      },
    );
  });

  it("the end of a guardian's link: the sentence is the line the screen of a student's guardians opens with, as the answer carries it; an answer without it opens with the screen's own line", async () => {
    const GRANTS = ["ATTENDANCE", "RESULTS", "MONEY", "HOSTEL_TRANSPORT", "PLACEMENT", "MESSAGES"] as const;
    const lines = GRANTS.map((grant) => ({ grant, on: true, grantedAt: null }));
    const answer = (note: Note | undefined) => ({ applies: false, grants: lines, guardians: [{ guardianshipId: "g1", name: "ZZ Sunil Pathak", relation: "PARENT", since: "2026-06-12T05:00:00.000Z", grants: lines }], claims: [], ...withNote(note) });
    await eachAnswer(
      (note) => mountStaff(<StudentConsentScreen />, "STUDENT", { "GET /api/v1/student/consent": () => json(answer(note)) }, { me: atCollege("STUDENT", ["ACADEMICS"]) }),
      async (words) => {
        expect(await screen.findByText("Your guardians: ZZ Sunil Pathak.")).toBeTruthy();
        if (words) {
          expect(screen.getByText(words)).toBeTruthy();
          expect(screen.queryByText(/Your guardians see all of this without asking/)).toBeNull();
        } else {
          expect(screen.getByText(/Your guardians see all of this without asking/)).toBeTruthy();
          expect(screen.queryByText(ANY_OF_IT)).toBeNull();
        }
      },
    );
  });

  const ID = "co1";
  const card = { id: ID, title: "ZZ Maths Bee", summary: "Our own maths bee, in the hall.", organizerName: "ZZ School", organizerSchoolId: "s1", subject: "Maths", gradeLow: "4", gradeHigh: "6", verified: true, requiresParentConsent: true, registrationClosesAt: "2026-09-20T00:00:00.000Z", startsAt: "2026-10-01T00:00:00.000Z", endsAt: null };
  const waiting = (note: Note | undefined) => ({ id: "en1", status: "ENTERED", awaitingConsent: true, consentedAt: null, studentMembershipId: "p1", studentName: "ZZ Asha", submissionUrl: null, scoreMilli: null, rank: null, ...withNote(note) });
  const detail = { ...card, body: "Thirty questions, one hour, pencils only.", eligibility: "Any pupil in Years 4 to 6.", rules: "No calculators.", prizes: "A book token.", externalUrl: "https://example.org/bee", status: "PUBLISHED", leaderboardEnabled: true, isOrganiser: false, open: true, acceptingWork: true, enteredCount: 3, waiting: [], board: [] };

  it("a competition entry, in the list: the sentence stands after the words that the entry waits for a grown-up, as the answer carries it; an answer without it draws those words alone", async () => {
    await eachAnswer(
      (note) => mountStaff(<Competitions />, "STUDENT", { "GET /api/v1/shared/competitions": () => json({ school: [{ ...card, entry: waiting(note) }], platform: [], waiting: [] }) }),
      async (words) => {
        expect(await screen.findByText("Waiting for a grown-up to say yes")).toBeTruthy();
        if (words) expect(screen.getByText(words)).toBeTruthy();
        else expect(screen.queryByText(ANY_OF_IT)).toBeNull();
      },
    );
  });

  it("a competition entry, on the competition's own screen: the sentence stands after the line on handing in, as the answer carries it; an answer without it draws that line alone", async () => {
    await eachAnswer(
      (note) => {
        mockRouter.params = { competitionId: ID };
        return mountStaff(<CompetitionDetail />, "STUDENT", { [`GET /api/v1/shared/competitions/${ID}`]: () => json({ ...detail, open: false, entry: waiting(note), confirmOwnEntry: false }) });
      },
      async (words) => {
        expect(await screen.findByText("You can hand your entry in once a grown-up has said yes.")).toBeTruthy();
        expect(screen.getByText("Waiting for a grown-up to say yes")).toBeTruthy();
        if (words) expect(screen.getByText(words)).toBeTruthy();
        else expect(screen.queryByText(ANY_OF_IT)).toBeNull();
      },
    );
  });

  it("a competition entry, as it is asked for: the note that answers asking to enter carries the sentence after its own words, and so does the toast that answers enrolling from the agenda; an answer without it is those words alone", async () => {
    const ASKED = "Asked to enter 🎉 A grown-up needs to say yes before you take part in ZZ Maths Bee.";
    await eachAnswer(
      (note) => {
        mockRouter.params = { competitionId: ID };
        return mountStaff(<CompetitionDetail />, "STUDENT", { [`GET /api/v1/shared/competitions/${ID}`]: () => json({ ...detail, entry: null }), [`POST /api/v1/shared/competitions/${ID}/enter`]: () => json({ entryId: "en1", awaitingConsent: true, ...withNote(note) }) });
      },
      async (words) => {
        await fireEvent.press(await screen.findByRole("button", { name: "Enter this" }));
        expect(await screen.findByText(words ? `${ASKED} ${words}` : ASKED)).toBeTruthy();
      },
    );
    const COMPETITION = "czz0000000000000000comp1";
    const TOAST = "A grown-up needs to say yes before you take part in ZZ Inter-house quiz.";
    const agenda = {
      children: [],
      student: { studentMembershipId: "czz0000000000000000child1", name: "ZZ Asha", schoolName: "ZZ School" },
      fromKey: "2026-10-01",
      toKey: "2026-10-14",
      days: 14,
      timeZone: "Asia/Kolkata",
      rows: [{ id: "calendar:c1", kind: "COMPETITION", dateKey: "2026-10-06", at: null, endDateKey: null, title: "ZZ Inter-house quiz", detail: null, amountPaise: null, href: `/competitions/${COMPETITION}`, competition: { competitionId: COMPETITION, enrol: "OPEN", entryId: null } }],
    };
    await eachAnswer(
      (note) =>
        mountStaff(
          <ToastProvider>
            <FamilyAgenda />
          </ToastProvider>,
          "STUDENT",
          { "GET /api/v1/family/agenda": () => json(agenda), [`POST /api/v1/shared/competitions/${COMPETITION}/enter`]: () => json({ entryId: "e1", awaitingConsent: true, ...withNote(note) }) },
        ),
      async (words) => {
        await fireEvent.press(await screen.findByRole("button", { name: "Enrol: ZZ Inter-house quiz" }));
        expect(await screen.findByText(words ? `${TOAST} ${words}` : TOAST)).toBeTruthy();
      },
    );
  });

  it("the alumni directory: the sentence is the line of the card for joining where a former pupil cannot join, as the answer carries it; an answer without it draws the card's own line", async () => {
    const answer = (note: Note | undefined) => ({ schoolName: "ZZ School", entries: [], me: { listed: false, city: null, occupation: null, contactPref: "OFFICE", mentor: false, ...withNote(note) }, canJoin: false });
    await eachAnswer(
      (note) => mountStaff(<AlumniDirectory />, "ALUMNUS", { "GET /api/v1/alumni/directory": () => json(answer(note)) }, { me: withModules("ALUMNUS", ["ALUMNI"]) }),
      async (words) => {
        expect(await screen.findByText("Nobody has joined the directory yet.")).toBeTruthy();
        if (words) {
          expect(screen.getByText(words)).toBeTruthy();
          expect(screen.queryByText("You can join the directory when you turn 18.")).toBeNull();
        } else {
          expect(screen.getByText("You can join the directory when you turn 18.")).toBeTruthy();
          expect(screen.queryByText(ANY_OF_IT)).toBeNull();
        }
      },
    );
  });

  it("a teacher's profile: after the sentence that nobody at the college can enter the date until Shalaghar has checked it, the sentence stands as the answer carries it; an answer without it draws that sentence alone", async () => {
    const NOT_UNTIL_CHECKED = "Nobody at this college, its office included, can enter or change your date of birth until Shalaghar has checked the college.";
    const answer = (note: Note | undefined) => ({
      schoolName: "ZZ Vidya College",
      title: null,
      classes: [],
      pupilsTaught: 0,
      sinceYear: 2026,
      subjects: [],
      user: { name: "ZZ Teacher", preferredName: null, bio: null, avatarKey: null, email: "t@zz.test", birthdate: null, birthdateEditable: false, birthdateLock: { reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false, ...(note ? { notOnRecord: note } : {}) } },
      reviews: { responseCount: 0, byQuestion: {}, overall: null },
      record: null,
      balance: { entitlement: null, used: 0, pending: 0, remaining: null, yearName: null },
    });
    await eachAnswer(
      (note) => mountStaff(<TeacherProfile />, "TEACHER", { "GET /api/v1/staff/profile": () => json(answer(note)) }),
      async (words) => {
        expect(await screen.findByText(words ? `${NOT_UNTIL_CHECKED} ${words}` : NOT_UNTIL_CHECKED)).toBeTruthy();
        expect(screen.queryByLabelText("Date of birth")).toBeNull();
      },
    );
  });
});
