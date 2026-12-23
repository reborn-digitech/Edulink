import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { communityMentoringOptionsSchema, mentoringPageSchema, type RoleCode } from "@edulink/contracts";
import { ToastProvider } from "@/components";
import { HodHomeScreen } from "@/screens/academics/hod";
import { OfferingScreen } from "@/screens/academics/offering";
import { CorpsScreen, PracticalsScreen } from "@/screens/college/duty-desks";
import { MootCourtsScreen } from "@/screens/college/moot-courts";
import { ExamSessionScreen } from "@/screens/exams/session";
import { IqacHome } from "@/screens/iqac/home";
import { PredictorScreen } from "@/screens/iqac/predictor";
import { TpoHome } from "@/screens/placement/tpo";
import { Mentoring } from "@/screens/shared/mentoring";
import { MentoringSetup } from "@/screens/shared/mentoring-setup";
import { TABS } from "@/lib/nav";
import { translatorFor, type Dictionary } from "@edulink/i18n";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

/** What a reader saw on the phones of the teacher, the exam controller, the quality coordinator and the placement officer (December 2026). */
const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const atCollege = (role: RoleCode, extra: Record<string, unknown> = {}) => ({ ...me(role), modules: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"], institutionKind: "COLLEGE", streams: ["LAW", "SCIENCE"], ...extra });
const iso = "2026-10-04T05:00:00.000Z";

describe("the NSS and NCC desk", () => {
  const desk = (extra: Record<string, unknown> = {}) => ({
    corps: "NSS", year: 2026, canEdit: true, students: [], hoursPerYear: 120,
    enrolled: [
      { studentMembershipId: id("stu1"), name: "ZZ Asha", unit: "", enrolledOn: "2026-07-01", hours: 14 },
      { studentMembershipId: id("stu2"), name: "ZZ Bilal", unit: "", enrolledOn: "2026-07-02", hours: 10 },
    ],
    left: [{ studentMembershipId: id("stu9"), name: "ZZ Graduate", unit: "", enrolledOn: "2026-07-01", leftOn: "2026-12-10", hours: 0 }],
    activities: [{ id: id("act1"), title: "ZZ Tree planting", at: "2026-08-15", hours: 6, camp: false, participants: 2 }],
    summary: { enrolled: 2, activities: 1, camps: 0, participations: 2, students: 2, hours: 12, perStudent: [] },
    ...extra,
  });
  const officer = { me: atCollege("FACULTY", { duties: ["NSS_OFFICER"] }) };

  it("starts the form afresh after an activity is recorded, so the next is not a national day by itself (TEA-0)", async () => {
    const { calls } = await mountStaff(<CorpsScreen corps="NSS" />, "FACULTY", { "GET /api/v1/duties/nss": () => json(desk()), "POST /api/v1/duties/nss/activities": () => json({ id: id("act2") }) }, officer);
    const posts = () => calls().filter((c) => c.line === "POST /api/v1/duties/nss/activities").map((c) => c.body);
    const record = () => fireEvent.press(screen.getByRole("button", { name: "Record the activity" }));
    await fireEvent.changeText(await screen.findByLabelText("Activity"), "ZZ Republic Day");
    await fireEvent.press(screen.getByRole("switch", { name: "It was a camp" }));
    await fireEvent.press(screen.getByRole("switch", { name: /It was a national day/ }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "ZZ Bilal" }));
    await record();
    await waitFor(() => expect(screen.getByLabelText("Activity")).toHaveDisplayValue(""));
    await fireEvent.changeText(screen.getByLabelText("Activity"), "ZZ After he left");
    await record();
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[0]).toMatchObject({ camp: true, nationalDay: true, participantMembershipIds: [id("stu1")] });
    expect(posts()[1]).toMatchObject({ title: "ZZ After he left", camp: false, participantMembershipIds: [id("stu1"), id("stu2")] });
    expect(posts()[1]).not.toHaveProperty("nationalDay");
  });

  it("writes its days as the other screens do (TEA-5)", async () => {
    await mountStaff(<CorpsScreen corps="NSS" />, "FACULTY", { "GET /api/v1/duties/nss": () => json(desk()) }, officer);
    expect(await screen.findByText("01/07/2026 · Hours: 14")).toBeTruthy();
    expect(screen.getByText("left on 10/12/2026")).toBeTruthy();
    expect(screen.getByText("15/08/2026 · Hours each: 6 · Took part: 2")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "ZZ Graduate · left on 10/12/2026" })).toBeTruthy();
  });

  it("with nobody enrolled sends the reader to the web, where students are enrolled (TEA-7)", async () => {
    await mountStaff(<CorpsScreen corps="NSS" />, "FACULTY", { "GET /api/v1/duties/nss": () => json(desk({ enrolled: [], left: [] })) }, officer);
    expect(await screen.findByText("Students are enrolled on the web; they appear here.")).toBeTruthy();
  });
});

describe("the practical record's answer (TEA-3)", () => {
  const offering = { offeringId: id("off1"), courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: null, facultyName: "ZZ Neha", practicalHours: 2, mine: true };
  const saved = { id: id("rec1"), studentMembershipId: id("stu1"), studentName: "ZZ Asha", experimentNo: 1, title: "ZZ Ohm's law", performedOn: "2026-09-30", marks: 14, signed: false, signedByName: null, signedAt: null };
  const sheet = { offerings: [offering], offeringId: id("off1"), students: [{ studentMembershipId: id("stu1"), name: "ZZ Asha", rollNumber: 1, batchName: null }], records: [saved], canWrite: true, canSign: true };
  const UNCHANGED = "Nothing was changed: the marks are as they were saved.";
  async function press(answer: unknown) {
    await mountStaff(<ToastProvider><PracticalsScreen /></ToastProvider>, "FACULTY", { "GET /api/v1/stream-records/practicals": () => json(sheet), "POST /api/v1/stream-records/practicals": () => json(answer) }, { me: atCollege("FACULTY") });
    await fireEvent.changeText(await screen.findByLabelText("Experiment number"), "1");
    await fireEvent.press(screen.getByRole("button", { name: "Record the experiment" }));
  }
  it("says that nothing was changed, and does not send the teacher to open the page again", async () => {
    await press({ count: 0 });
    expect(await screen.findByText(UNCHANGED)).toBeTruthy();
  });
  it("where a colleague changed a mark meanwhile, gives that reason and no second one", async () => {
    await press({ count: 0, kept: [{ studentMembershipId: id("stu1"), name: "ZZ Asha", marks: 17, performedOn: "2026-09-30" }] });
    expect(await screen.findByText(/^Left as they are now, because someone else changed them/)).toBeTruthy();
    expect(screen.queryByText(/^Nothing was changed/)).toBeNull();
  });
});

describe("an examination form (TEA-2)", () => {
  it("one that was approved is answered as sent back, one that waits as refused", async () => {
    mockRouter.params = { sessionId: "x1" };
    const form = (fid: string, status: string, paperMarks: unknown[] = []) => ({ id: fid, studentMembershipId: `m-${fid}`, name: `ZZ Student ${fid}`, code: `ZZ-${fid}`, status, eligible: true, noDues: true, courses: [{ courseId: "c1", code: "ZZ101", name: "ZZ Physics", kind: "REGULAR" }], feePaise: 0, lateFeePaise: 0, feeDemandId: null, demandStatus: null, submittedAt: iso, decidedAt: null, waiverReason: null, refusalReason: null, lockedAt: null, hallTicket: null, paperMarks });
    const session = { id: "x1", name: "ZZ Winter 2026", kind: "REGULAR", termId: "t1", termName: "ZZ Odd semester", status: "FORMS", formOpensAt: iso, formClosesAt: iso, feePerCoursePaise: 0, feePerBacklogPaise: 0, photocopyFeePaise: 0, revalFeePaise: 0, lateFeeSlabs: [], feeHeadId: null, autonomous: false, canWrite: true, published: false, courses: [], malpractice: [], remuneration: [], staff: [], graces: [], notes: [], marks: [], forms: [form("f1", "APPROVED", [{ courseId: "c9", code: "ZZ109", name: "ZZ Drawing", mark: "BARRED" }]), form("f2", "SUBMITTED")], schedule: [], runs: [] };
    await mountStaff(<ToastProvider><ExamSessionScreen /></ToastProvider>, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell/sessions/x1": () => json(session), "POST /api/v1/exam-cell/forms/f1/decide": () => json({ ok: true, id: "f1", count: null }), "POST /api/v1/exam-cell/forms/f2/decide": () => json({ ok: true, id: "f2", count: null }) }, { me: atCollege("EXAM_CONTROLLER") });
    for (const [button, name, answer] of [["Send back to the student", "ZZ Student f1", "The form is sent back to the student."], ["Refuse", "ZZ Student f2", "Form refused."]] as const) {
      await fireEvent.press(await screen.findByRole("button", { name: `${button}: ${name}` }));
      await fireEvent.changeText(screen.getByLabelText("Reason"), "ZZ shortage condoned");
      await fireEvent.press(screen.getByRole("button", { name: button }));
      expect((await screen.findAllByText(answer)).length).toBeGreaterThan(0);
      expect(screen.queryByText(button === "Refuse" ? "The form is sent back to the student." : "Form refused.")).toBeNull();
    }
  });
});

describe("the quality coordinator", () => {
  const cycle = { id: "cy1", framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2022-06-01", windowTo: "2027-05-31", status: "OPEN", cgpa: 1.03, grade: "D", computedAt: iso, metricCount: 64, scoredCount: 48, years: { counted: 5, of: 5 } };
  const nextBand = { grade: "C", min: 1.51, distance: 0.48 };

  it("reads the years counted on a line of their own under the grade (TEA-4)", async () => {
    const overview = { cycle, nextBand, cheapest: [], counts: { research: 0, activities: 0, committees: 0, openSurveys: 0, openGrievances: 0, overdueGrievances: 0, filings: 0, awaitingSignoff: 0 }, calendar: [], nirf: { partial: 0, coveredMarks: 0, parameters: [] }, disclosurePublishedAt: null };
    await mountStaff(<IqacHome />, "IQAC", { "GET /api/v1/iqac/overview": () => json(overview) }, { me: atCollege("IQAC") });
    expect(await screen.findByText("0.48 below C, which starts at 1.51.")).toBeTruthy();
    expect(screen.getByText("5 of 5 years counted")).toBeTruthy();
  });

  it("reads the predictor's years as days, not as the machine writes them (TEA-6)", async () => {
    await mountStaff(<PredictorScreen />, "IQAC", { "GET /api/v1/iqac/cycles": () => json({ items: [cycle], canEdit: true }), "GET /api/v1/iqac/cycles/cy1": () => json({ cycle, criteria: [], nextBand, cheapest: [], trend: [], entered: [], canEdit: true }) }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/^01\/06\/2022 – 31\/05\/2027 · 5 of 5 years counted/)).toBeTruthy();
  });

  it("has a label in the bar that fits a quarter of a phone in every language (TEA-12)", () => {
    for (const dictionary of [en, hi, mr] as Dictionary[]) expect(translatorFor(dictionary)(TABS.IQAC[0]!.labelKey).length).toBeLessThanOrEqual(12);
  });
});

describe("counts and days on the other desks", () => {
  it("the course plan writes the day a topic was taught as the other screens do (TEA-6)", async () => {
    const file = { offeringId: id("off1"), courseCode: "PHY101", courseName: "ZZ Mechanics", facultyName: "ZZ Neha", outcomes: [], plan: [{ week: 1, topic: "ZZ Units", coCodes: ["CO1"], taughtOn: "2026-10-05" }], taught: 1, expected: 1, behind: false, termElapsedPercent: 60, items: [], review: null, attainment: { targetPercent: 60, cos: [], pos: [] }, canEdit: true, canReview: false };
    await mountStaff(<OfferingScreen offeringId={id("off1")} />, "FACULTY", { [`GET /api/v1/academics/offerings/${id("off1")}/course-file`]: () => json(file) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("CO1 · taught 05/10/2026")).toBeTruthy();
  });

  it.each([[1, 3, "1 mentoring group, 3 students mentored."], [1, 1, "1 mentoring group, 1 student mentored."], [2, 1, "2 mentoring groups, 1 student mentored."], [2, 7, "2 mentoring groups, 7 students mentored."]])("a head with %i groups and %i students reads them counted rightly (TEA-11)", async (mentoringGroups, mentees, line) => {
    const term = { id: id("zzterm1"), name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };
    const home = { department: { id: id("zzdept1"), code: "PHY", name: "ZZ Physics" }, term, load: [], ratio: [], offerings: [], defaulters: 0, condonationsWaiting: 0, mentoringGroups, mentees, resultsAvailable: false, projects: [] };
    await mountStaff(<HodHomeScreen />, "HOD", { "GET /api/v1/academics/hod-home": () => json(home), "GET /api/v1/academics/condonations": () => json({ items: [], canDecide: true }) }, { me: atCollege("HOD") });
    expect(await screen.findByText(line)).toBeTruthy();
  });

  it("the placement officer is told where the season's batch is set: on the web (TEA-9)", async () => {
    const table = { batchYear: 2027, finalYear: 0, placed: 0, higherStudies: 0, entrepreneurs: 0, placementIndex: null, medianSalaryRupees: null, offers: 0, byCompany: [], byProgramme: [], byCategory: [], bands: [], bySector: [], offersPerStudent: null };
    await mountStaff(<TpoHome />, "TPO", { "GET /api/v1/placement/summary": () => json({ batchYear: 2027, table, drives: [], requirementsWaiting: 0, internshipsWaiting: 0, unverifiedCompanies: 0, canEdit: true }) }, { me: atCollege("TPO") });
    expect(await screen.findByText(/^No student's programme ends in 2027.*the season's batch is set on the web\.$/)).toBeTruthy();
  });

  it("the moot form does not speak of the phone to its reader, nor of an API (TEA-8)", async () => {
    await mountStaff(<MootCourtsScreen />, "FACULTY", { "GET /api/v1/stream-records/moot-courts": () => json({ offered: true, canEdit: true, items: [], students: [] }) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText(/^At least two teams.*tick each team's students\.$/)).toBeTruthy();
  });
});

describe("mentoring at a college", () => {
  const LIST = "GET /api/v1/shared/mentoring";
  const OPTIONS = "GET /api/v1/community/mentoring/options";
  const request = { threadId: id("req1"), studentName: "ZZ Kiran", studentMembershipId: "p4", expertName: "ZZ Guide", expertHeadline: "ZZ Robotics", expertVerified: true, purpose: "ZZ Help me build a robot arm", askedAt: iso };
  const none = mentoringPageSchema.parse({ threads: [], requests: [] });
  const options = (over: Record<string, unknown> = {}) => communityMentoringOptionsSchema.parse({ pairing: { experts: [], pupils: [] }, askable: [], openRequests: 0, maxOpenRequests: 3, ...over });
  /** Every text on the screen, for the words a college must not read. */
  const words = () => {
    const read = (node: unknown): string => {
      if (typeof node === "string") return node;
      if (Array.isArray(node)) return node.map(read).join(" ");
      const n = node as { props?: Record<string, unknown>; children?: unknown[] } | null;
      return n ? [n.props?.accessibilityLabel, n.props?.placeholder].filter((x) => typeof x === "string").join(" ") + ` ${read(n.children ?? [])}` : "";
    };
    return read(screen.toJSON()).replaceAll("ZZ School", "");
  };

  it("the office chooses a student, and reads of students throughout (TEA-10)", async () => {
    const pairing = { experts: [{ id: id("exp1"), name: "ZZ Mentor", headline: "ZZ Bridges", verified: true }], pupils: Array.from({ length: 13 }, (_, i) => ({ id: id(`stu${i}`), name: `ZZ Student ${i}` })) };
    await mountStaff(<MentoringSetup />, "ADMIN", { [OPTIONS]: () => json(options({ pairing, adultsDecide: true })), [LIST]: () => json({ ...none, requests: [request], adultsDecide: true }) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("Student")).toBeTruthy();
    expect(screen.getByPlaceholderText("Choose a student")).toBeTruthy();
    expect(screen.getByLabelText("Choose a student")).toBeTruthy();
    expect(screen.getByText("1 student asking for a mentor")).toBeTruthy();
    expect(words()).not.toMatch(/pupil/i);
  });

  it("with nobody to pair the office reads of students too, and a school still reads of pupils (TEA-10)", async () => {
    const mentor = { experts: [{ id: id("exp1"), name: "ZZ Mentor", headline: "ZZ Bridges", verified: true }], pupils: [] };
    const { unmount } = await mountStaff(<MentoringSetup />, "ADMIN", { [OPTIONS]: () => json(options({ pairing: mentor, adultsDecide: true })), [LIST]: () => json({ ...none, adultsDecide: true }) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("There is no student to pair yet.")).toBeTruthy();
    await unmount();
    await mountStaff(<MentoringSetup />, "ADMIN", { [OPTIONS]: () => json(options({ pairing: { ...mentor, pupils: [{ id: id("stu1"), name: "ZZ Asha" }] } })), [LIST]: () => json({ ...none, requests: [request] }) }, { me: { ...me("ADMIN"), institutionKind: "SCHOOL" } });
    expect(await screen.findByText("Pupil")).toBeTruthy();
    expect(screen.getByText("1 pupil asking for a mentor")).toBeTruthy();
  });

  it("a student under 18 reads of the college and their own guardians, on the list and where they ask (FAM-11)", async () => {
    const { unmount } = await mountStaff(<Mentoring />, "STUDENT", { [LIST]: () => json(none) }, { me: atCollege("STUDENT") });
    expect(await screen.findByText(/Your college and your guardians can read every conversation/)).toBeTruthy();
    expect(await screen.findByText(/^A teacher or admin sets up mentoring between a student and an expert/)).toBeTruthy();
    expect(words()).not.toMatch(/pupil|school/i);
    await unmount();
    const askable = [{ id: id("exp1"), name: "ZZ Mentor", headline: "ZZ Bridges", bio: "ZZ", specialisms: [], verified: true }];
    await mountStaff(<MentoringSetup />, "STUDENT", { [OPTIONS]: () => json(options({ askable })) }, { me: atCollege("STUDENT") });
    expect(await screen.findByText(/^Asking is not the same as being paired\. Your college looks at it first\. If they agree, your guardian has to say yes too\./)).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "ZZ Mentor, ZZ Bridges" }));
    expect(screen.getByRole("button", { name: "Ask your college" })).toBeTruthy();
    expect(words()).not.toMatch(/pupil|school/i);
  });

  it("a guardian whose children are all at a college reads a college's words, and one at a school a school's (FAM-11)", async () => {
    const { unmount } = await mountStaff(<Mentoring />, "PARENT", { [LIST]: () => json(none) }, { me: { ...me("PARENT"), childrenAtCollegesOnly: true } });
    expect(await screen.findByText(/between a student and an expert/)).toBeTruthy();
    await unmount();
    await mountStaff(<Mentoring />, "PARENT", { [LIST]: () => json(none) }, { me: { ...me("PARENT"), childrenAtCollegesOnly: false } });
    expect(await screen.findByText(/between a pupil and an expert/)).toBeTruthy();
    expect(screen.getByText(/can be read by the pupil’s guardians and by the school/)).toBeTruthy();
  });
});
