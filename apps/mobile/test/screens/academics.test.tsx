import { screen, userEvent, waitFor } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { FacultyHomeScreen } from "@/screens/academics/faculty";
import { LectureScreen } from "@/screens/academics/lecture";
import { OfferingScreen } from "@/screens/academics/offering";
import { MentoringScreen } from "@/screens/academics/mentoring";
import { HodHomeScreen } from "@/screens/academics/hod";
import { StudentAcademicsScreen } from "@/screens/academics/student";
import { RegistrationScreen } from "@/screens/academics/registration";
import { FamilyAcademicsScreen } from "@/screens/academics/family";
import { LectureSubstitutionsScreen } from "@/screens/academics/substitutions";
import { clock, projectionText, standingText } from "@/screens/academics/words";
import { __setOutboxStore, listQueued, memoryOutbox } from "@/lib/outbox";
import { json, me, mountStaff, offline } from "./staff-harness";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const LECTURE = id("zzlecture1");
const OFFERING = id("zzoffering1");
const TERM = id("zzterm1");
const S1 = id("zzstudent1");
const S2 = id("zzstudent2");
const COMP = id("zzcomponent1");
const GROUP = id("zzgroup1");
const COND = id("zzcondonation1");
const meAs = (role: RoleCode, modules: string[] = ["ACADEMICS"]) => ({ ...me(role), modules, institutionKind: "COLLEGE" });
const term = { id: TERM, name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };
const settings = { loadMinHours: 4, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 };
const lectureRow = { lectureId: LECTURE, offeringId: OFFERING, dateKey: "2026-10-05", startMinute: 540, endMinute: 590, kind: "LECTURE", courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: "ZZ FY A", roomName: "ZZ Room 101", registered: 2, marked: 0, substitute: false };
const offeringRow = { offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: "ZZ FY A", registered: 2, planned: 12, taught: 6, behind: false, components: 2, moderated: 2, released: 1, locked: false, defaulters: 1 };
const attendance = (extra: Record<string, unknown> = {}) => ({ offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", held: 20, attended: 13, percent: 65, threshold: 75, remaining: 10, canMiss: -2, condoned: false, eligible: false, ...extra });
const registration = (extra: Record<string, unknown> = {}) => ({
  studentMembershipId: S1,
  name: "ZZ Ishaan",
  programme: { code: "BSCPHY", name: "ZZ BSc Physics", schemeName: "ZZ NEP 2024", semester: 1, yearOfStudy: 1, divisionName: "ZZ FY A", rollNumber: 1, prn: "ZZV2026001" },
  term,
  open: true,
  lateUntil: null,
  minCredits: 14,
  maxCredits: 26,
  chosenCredits: 4,
  offerings: [
    { offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", kind: "CORE", credits: 4, facultyName: "ZZ Neha", divisionName: "ZZ FY A", seatsLeft: null, chosen: true, required: true },
    { offeringId: id("zzoffering3"), courseCode: "PHY103", courseName: "ZZ Electronics", kind: "ELECTIVE", credits: 3, facultyName: "ZZ Medha", divisionName: null, seatsLeft: 27, chosen: false, required: false },
  ],
  exitPoints: [],
  creditsEarned: 0,
  ...extra,
});
const condonation = (status = "ASKED") => ({ id: COND, studentMembershipId: S2, studentName: "ZZ Omkar", termId: TERM, termName: "ZZ Odd term", offeringId: OFFERING, courseCode: "PHY101", ground: "MEDICAL", note: "ZZ Dengue", hasDocument: false, documentFileId: null, status, percent: 65, floor: 65, createdAt: "2026-10-01T05:00:00.000Z", decidedAt: null, decisionNote: null });

beforeEach(() => mockPush.mockClear());

describe("the academics helpers", () => {
  it("say the time, the projection and the standing", () => {
    const t = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ""}`;
    expect(clock(540, 590)).toBe("09:00–09:50");
    expect(projectionText(t as never, { canMiss: 3, remaining: 8, held: 12 })).toContain("projectionMiss");
    expect(projectionText(t as never, { canMiss: 0, remaining: 8, held: 12 })).toContain("projectionNoMore");
    expect(projectionText(t as never, { canMiss: -2, remaining: 8, held: 12 })).toContain("projectionShort");
    // Excused already: nobody is told to ask for it.
    expect(projectionText(t as never, { canMiss: -2, remaining: 8, held: 12 }, true)).toContain("projectionExcused");
    expect(projectionText(t as never, { canMiss: 0, remaining: 0, held: 12 })).toContain("projectionNoneLeft");
    expect(projectionText(t as never, { canMiss: 0, remaining: 0, held: 0 })).toContain("projectionNone");
    expect(standingText(t as never, { condoned: true, eligible: true, threshold: 75, percent: 60 })).toBe("academics.condoned");
    expect(standingText(t as never, { condoned: false, eligible: true, threshold: 75, percent: null })).toBe("academics.notYet");
  });
});

describe("a faculty member's day on the phone (4 Oct 2026)", () => {
  it("shows today's lectures and my courses, and opens a lecture to mark", async () => {
    await mountStaff(<FacultyHomeScreen />, "FACULTY", { "GET /api/v1/academics/faculty-home": () => json({ name: "ZZ Neha", departmentName: "ZZ Physics", term, today: { dateKey: "2026-10-05", closed: false, lectures: [lectureRow] }, offerings: [offeringRow], hours: 10, settings, mentoringGroups: 1, toModerate: [{ componentId: COMP, offeringId: OFFERING, courseCode: "CHE101", name: "ZZ Unit test", facultyName: "ZZ Samir" }] }) }, { me: meAs("FACULTY") });
    expect(await screen.findByText("09:00–09:50 · PHY101")).toBeTruthy();
    expect(screen.getByText("PHY101 · ZZ Mechanics")).toBeTruthy();
    expect(screen.getByText("CHE101 · ZZ Unit test")).toBeTruthy();
    // One group reads singular, as the web's mentoringLinkText (it read "Mentoring (1 groups)", A3-journeys-40).
    expect(screen.getByRole("button", { name: "Mentoring (1 group)" })).toBeTruthy();
    await userEvent.setup().press(screen.getByRole("button", { name: "Mark the lecture" }));
    expect(mockPush).toHaveBeenCalledWith(`/(app)/lecture?id=${LECTURE}`);
    await userEvent.setup().press(screen.getByText("PHY101 · ZZ Mechanics"));
    expect(mockPush).toHaveBeenCalledWith(`/(app)/offering?id=${OFFERING}`);
  });

  // The last is an older server's answer: the hours alone.
  it.each([
    [{ state: "UNDER", norm: 16, short: 2, otherDuties: false }, "Weekly load: 14 h a week · 2 h short of 16"],
    [{ state: "WITHIN", norm: 14, short: 0, otherDuties: true }, "Weekly load: 14 h a week · Within · Other duties"],
    [{ state: "UNDER", norm: null }, "Weekly load: 14 h a week · Under"],
    [undefined, "Weekly load: 14 h a week"],
  ])("says how my weekly hours stand, and of other duties only that there are some: %j", async (load, words) => {
    await mountStaff(<FacultyHomeScreen />, "FACULTY", { "GET /api/v1/academics/faculty-home": () => json({ name: "ZZ Neha", departmentName: "ZZ Physics", term, today: { dateKey: "2026-10-05", closed: false, lectures: [] }, offerings: [], hours: 14, load, settings, mentoringGroups: 0, toModerate: [] }) }, { me: meAs("FACULTY") });
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("says the module is off when the college has it off", async () => {
    await mountStaff(<FacultyHomeScreen />, "FACULTY", {}, { me: meAs("FACULTY", []) });
    expect(await screen.findByText(/is not switched on$/)).toBeTruthy();
  });
});

describe("marking a lecture", () => {
  beforeEach(() => __setOutboxStore(memoryOutbox()));
  afterEach(() => __setOutboxStore(null));
  const sheet = { lecture: lectureRow, threshold: 75, canMark: true, entries: [{ studentMembershipId: S1, name: "ZZ Ishaan", rollNumber: 1, status: null, percent: 90 }, { studentMembershipId: S2, name: "ZZ Omkar", rollNumber: 2, status: null, percent: 65 }] };

  it("sends the marks with a device client id", async () => {
    const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json(sheet), [`POST /api/v1/academics/lectures/${LECTURE}/attendance`]: () => json({ lectureId: LECTURE, present: 1, absent: 1, late: 0, replay: false, noticesSent: 0 }) }, { me: meAs("FACULTY") });
    expect(await screen.findByText("Register: 2 students")).toBeTruthy();
    const user = userEvent.setup();
    await user.press(screen.getAllByRole("radio", { name: "Absent" })[1]!);
    await user.press(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The lecture is marked.")).toBeTruthy();
    const body = calls().find((c) => c.line.startsWith("POST"))?.body as { clientId: string; entries: { status: string }[] };
    expect(body.clientId.length).toBeGreaterThan(6);
    expect(body.entries.map((e) => e.status)).toEqual(["PRESENT", "ABSENT"]);
  });

  it("keeps the marks in the outbox with no signal", async () => {
    await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json(sheet), [`POST /api/v1/academics/lectures/${LECTURE}/attendance`]: offline }, { me: meAs("FACULTY") });
    await userEvent.setup().press(await screen.findByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await listQueued(`lecture:${LECTURE}`)).length).toBe(1));
  });

  it("says up front, with no Save, that a lecture is closed when every student in it has sent an exam form (A3-journeys-7)", async () => {
    await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json({ ...sheet, canMark: false, frozen: true }) }, { me: meAs("FACULTY") });
    expect(await screen.findByText("Every student here has already sent their exam form. Attendance up to and including the day a form was sent stays as it is; later lectures can still be marked.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  // The topic, and a class that was not held (29 December 2026).
  const known = { ...sheet, cancelled: false, canCancel: true, canWriteTopic: true };
  const marked = { lectureId: LECTURE, present: 2, absent: 0, late: 0, replay: false, noticesSent: 0 };

  it("sends the topic and the kind with the marks, and shows both topics when somebody else's stays", async () => {
    const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json(known), [`POST /api/v1/academics/lectures/${LECTURE}/attendance`]: () => json({ ...marked, topicKept: "Rotation" }) }, { me: meAs("FACULTY") });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Topic taught"), "Friction");
    await user.press(screen.getByRole("radio", { name: "Seminar" }));
    expect(screen.queryByRole("radio", { name: "Lab" })).toBeNull();
    await user.press(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/it stays as they wrote it: "Rotation"\. You wrote: "Friction"/)).toBeTruthy();
    expect((calls().find((c) => c.line.startsWith("POST"))?.body as { taught: unknown }).taught).toEqual({ topic: "Friction", classKind: "SEMINAR", was: { topic: null, classKind: "LECTURE" } });
  });

  it("asks an older server for nothing it does not know, and leaves an unchanged topic out", async () => {
    const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json(sheet), [`POST /api/v1/academics/lectures/${LECTURE}/attendance`]: () => json(marked) }, { me: meAs("FACULTY") });
    await userEvent.setup().press(await screen.findByRole("button", { name: "Save" }));
    expect(screen.queryByLabelText("Topic taught")).toBeNull();
    await screen.findByText("The lecture is marked.");
    expect(calls().find((c) => c.line.startsWith("POST"))?.body).not.toHaveProperty("taught");
  });

  it("records a class as not held with its reason", async () => {
    const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json(known), [`POST /api/v1/academics/lectures/${LECTURE}/cancel`]: () => json({ changed: true }) }, { me: meAs("FACULTY") });
    const user = userEvent.setup();
    await user.press(await screen.findByRole("button", { name: "Record as not held" }));
    expect(calls().some((c) => c.line.startsWith("POST"))).toBe(false);
    await user.type(screen.getByLabelText("Why it is not held"), "Sports day");
    await user.press(screen.getByRole("button", { name: "Record as not held" }));
    expect(await screen.findByText("The class is recorded as not held and counts for nobody.")).toBeTruthy();
    expect(calls().find((c) => c.line.startsWith("POST"))?.body).toEqual({ reason: "Sports day" });
  });

  it("shows a class not held with its reason and no register, and puts it back", async () => {
    const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json({ ...known, cancelled: true, canMark: false, canWriteTopic: false, lecture: { ...lectureRow, cancelReason: "Sports day" } }), [`POST /api/v1/academics/lectures/${LECTURE}/restore`]: () => json({ changed: true }) }, { me: meAs("FACULTY") });
    expect(await screen.findByText("Reason: Sports day")).toBeTruthy();
    expect(screen.queryByText("Register: 2 students")).toBeNull();
    await userEvent.setup().press(screen.getByRole("button", { name: "Put the class back" }));
    expect(await screen.findByText("The class is on the register again.")).toBeTruthy();
    expect(calls().some((c) => c.line === `POST /api/v1/academics/lectures/${LECTURE}/restore`)).toBe(true);
  });
});

describe("a course I teach", () => {
  const file = { offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", facultyName: "ZZ Neha", outcomes: [{ code: "CO1", text: "ZZ Apply laws" }], plan: [{ week: 1, topic: "ZZ Units", coCodes: ["CO1"], taughtOn: "2026-07-20" }], taught: 1, expected: 3, behind: true, termElapsedPercent: 60, items: [{ id: id("zzitem1"), kind: "LINK", title: "ZZ Notes", url: "https://example.org/zz", fileId: null, coCodes: ["CO1"], createdAt: "2026-08-01T05:00:00.000Z" }], review: null, attainment: { targetPercent: 60, cos: [{ code: "CO1", text: "ZZ Apply laws", assessed: 3, reached: 2, direct: 2, indirect: null, level: 2 }], pos: [] }, canEdit: true, canReview: false };
  const internal = { offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", internalMax: 40, weightTotal: 40, components: [{ id: COMP, name: "ZZ Unit test", kind: "UNIT_TEST", maxMarks: 20, weight: 20, coCodes: ["CO1"], enteredCount: 2, moderated: false, moderatedByName: null, released: false }], students: [{ studentMembershipId: S1, name: "ZZ Ishaan", rollNumber: 1, marks: { [COMP]: 18 }, total: 18 }, { studentMembershipId: S2, name: "ZZ Omkar", rollNumber: 2, marks: {}, total: null }], locked: null, canEnter: true, canModerate: true, canRelease: false, canLock: false };

  it("reads the course file: the plan, its resources and the attainment", async () => {
    await mountStaff(<OfferingScreen offeringId={OFFERING} />, "FACULTY", { [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json(file) }, { me: meAs("FACULTY") });
    expect(await screen.findByText("Week 1 · ZZ Units")).toBeTruthy();
    expect(screen.getByText("ZZ Notes")).toBeTruthy();
    expect(screen.getByText("Two or more weeks behind the term")).toBeTruthy();
  });

  it("enters a component's marks and countersigns", async () => {
    const { calls } = await mountStaff(
      <OfferingScreen offeringId={OFFERING} initialTab="marks" />,
      "FACULTY",
      {
        [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json(file),
        [`GET /api/v1/academics/offerings/${OFFERING}/internal`]: () => json(internal),
        [`POST /api/v1/academics/offerings/${OFFERING}/internal/marks`]: () => json({ saved: 1, skipped: [] }),
        [`POST /api/v1/academics/internal/components/${COMP}/moderate`]: () => json({ changed: true }),
      },
      { me: meAs("FACULTY") },
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("2 ZZ Omkar"), "12.5");
    await user.press(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Marks saved.")).toBeTruthy();
    expect(calls().find((c) => c.line.endsWith("/internal/marks"))?.body).toEqual({ componentId: COMP, entries: [{ studentMembershipId: S2, marks: 12.5 }] });
    await user.press(screen.getByRole("button", { name: "Countersign" }));
    expect(await screen.findByText("Countersigned.")).toBeTruthy();
  });

  it("shows what each test counts towards and how much of each part is placed, where the course has its own table of marks", async () => {
    const parts = [{ key: "TW", name: "Term work", short: "TW", kind: "TERM_WORK", max: 25, placed: 20 }, { key: "CP", name: "Class practical", short: "CP", kind: "PRACTICAL", max: 25, placed: 0 }];
    const other = { ...internal.components[0]!, id: id("zzcomp2"), name: "ZZ Viva", partKey: null };
    const routes = (sheet: object) => ({ [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json(file), [`GET /api/v1/academics/offerings/${OFFERING}/internal`]: () => json(sheet) });
    await mountStaff(<OfferingScreen offeringId={OFFERING} initialTab="marks" />, "HOD", routes({ ...internal, internalMax: 50, components: [{ ...internal.components[0]!, partKey: "TW" }, other], parts }), { me: meAs("HOD") });
    expect(await screen.findByText(/weight 20 · counts towards Term work · Not countersigned/)).toBeTruthy();
    expect(screen.getByText(/weight 20 · Not placed yet · Not countersigned/)).toBeTruthy();
    expect(screen.getByText("20 of 25 placed")).toBeTruthy();
    expect(screen.getByText("0 of 25 placed")).toBeTruthy();
  });

  it("asks for no test in a course marked in the examination alone", async () => {
    const routes = { [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json(file), [`GET /api/v1/academics/offerings/${OFFERING}/internal`]: () => json({ ...internal, internalMax: 0, components: [], parts: [], canEnter: false, canLock: false }) };
    await mountStaff(<OfferingScreen offeringId={OFFERING} initialTab="marks" />, "HOD", routes, { me: meAs("HOD") });
    expect(await screen.findByText(/All the marks of this course are given in the examination/)).toBeTruthy();
    expect(screen.queryByText("No parts yet")).toBeNull();
  });

  it("says that an outcome nobody sat a test for is not assessed", async () => {
    const cos = [{ ...file.attainment.cos[0]!, assessed: 0, reached: 0, direct: null, level: null }];
    await mountStaff(<OfferingScreen offeringId={OFFERING} />, "FACULTY", { [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json({ ...file, attainment: { ...file.attainment, cos } }) }, { me: meAs("FACULTY") });
    expect(await screen.findByText("Internal marks Not assessed · Level —")).toBeTruthy();
    expect(screen.getByText(/A student absent from a test is left out/)).toBeTruthy();
  });
});

describe("mentoring", () => {
  it("writes a note on a mentee with a flag", async () => {
    const { calls } = await mountStaff(
      <MentoringScreen />,
      "FACULTY",
      {
        "GET /api/v1/academics/mentoring": () => json({ groups: [{ id: GROUP, name: "ZZ FY mentees", termId: TERM, facultyMembershipId: id("zzfaculty1"), facultyName: "ZZ Neha", members: [{ studentMembershipId: S2, name: "ZZ Omkar", flag: "SLOW" }], notes: [] }], canOrganise: false }),
        "POST /api/v1/academics/mentoring/notes": () => json({ id: id("zznote1") }),
      },
      { me: meAs("FACULTY") },
    );
    const user = userEvent.setup();
    expect(await screen.findByText("ZZ FY mentees")).toBeTruthy();
    await user.press(screen.getByRole("radio", { name: "Referred to counselling" }));
    await user.type(screen.getByLabelText("A note"), "ZZ Met after class");
    await user.press(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByText("Note saved.")).toBeTruthy();
    expect(calls().find((c) => c.line.startsWith("POST"))?.body).toEqual({ groupId: GROUP, studentMembershipId: S2, note: "ZZ Met after class", flag: "COUNSELLING" });
  });
});

describe("the HOD's department", () => {
  it("lists the department's courses and decides a condonation", async () => {
    const { calls } = await mountStaff(
      <HodHomeScreen />,
      "HOD",
      {
        "GET /api/v1/academics/hod-home": () => json({ department: { id: id("zzdept1"), code: "PHY", name: "ZZ Physics" }, term, load: [], ratio: [], offerings: [{ ...offeringRow, facultyName: "ZZ Neha" }], defaulters: 1, condonationsWaiting: 1, mentoringGroups: 1, mentees: 3, resultsAvailable: false, projects: [] }),
        "GET /api/v1/academics/condonations": () => json({ items: [condonation()], canDecide: true }),
        [`POST /api/v1/academics/condonations/${COND}/decide`]: () => json(condonation("HOD_APPROVED")),
      },
      { me: meAs("HOD") },
    );
    expect(await screen.findByText("ZZ Physics")).toBeTruthy();
    expect(await screen.findByText("ZZ Dengue")).toBeTruthy();
    await userEvent.setup().press(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Decision recorded.")).toBeTruthy();
    expect(calls().find((c) => c.line.endsWith("/decide"))?.body).toEqual({ decision: "APPROVE", note: "" });
  });

  it("shows the teachers' hours by rank and the teachers short of the approved seats", async () => {
    const load = [{ membershipId: id("zzt1"), name: "ZZ Asha", departmentId: id("zzdept1"), hours: 14, state: "UNDER", norm: 16, short: 2, otherDuties: false }, { membershipId: id("zzt2"), name: "ZZ Ravi", departmentId: id("zzdept1"), hours: 14, state: "WITHIN" }];
    const row = { departmentId: id("zzdept1"), name: "ZZ Computer", students: 120, faculty: 8, perFaculty: 15, norm: 20 };
    const ratio = [{ ...row, withinNorm: false, short: 4, seats: 240, needed: 12, quarterFewer: false }, { ...row, departmentId: id("zzdept2"), withinNorm: false, short: 1, seats: 240, needed: 9, quarterFewer: true }, { ...row, departmentId: id("zzdept3"), withinNorm: true }, { ...row, departmentId: id("zzdept4"), faculty: 11, withinNorm: false, short: 1, seats: 240, needed: 12, quarterFewer: false, visiting: { all: 2, counted: 1, percent: 15 } }];
    await mountStaff(<HodHomeScreen />, "HOD", { "GET /api/v1/academics/hod-home": () => json({ department: { id: id("zzdept1"), code: "CE", name: "ZZ Computer" }, term, load, ratio, offerings: [], defaulters: 0, condonationsWaiting: 0, mentoringGroups: 0, mentees: 0, resultsAvailable: false, projects: [] }), "GET /api/v1/academics/condonations": () => json({ items: [], canDecide: true }) }, { me: meAs("HOD") });
    expect(await screen.findByText("Load and the ratio")).toBeTruthy();
    expect(screen.getByText("14 h a week · 2 h short of 16")).toBeTruthy();
    expect(screen.getByText("14 h a week · Within")).toBeTruthy();
    expect(screen.getByText("Approved seats 240 · students 120 · teachers needed 12, counted 8 · 4 short")).toBeTruthy();
    expect(screen.getByText("Students: 120 · Faculty: 8 · Students to each: 15 · Within 1:20")).toBeTruthy();
    // Ten full-time and two visiting: one of the two counts, as on AICTE's sheet.
    expect(screen.getByText("Approved seats 240 · students 120 · teachers needed 12, counted 11 · 1 short. Visiting teachers: 1 of 2 counted. They may fill at most 15 % of the teachers AICTE asks.")).toBeTruthy();
    // Why 9 and not 12 for the same seats, as the web's list says it.
    expect(screen.getByText(/^A quarter fewer teachers are asked/)).toBeTruthy();
    // REP-28: a term with no course says so, where the card was a title over nothing.
    expect(screen.getByText("Nothing offered yet")).toBeTruthy();
  });
});

describe("a student's academics", () => {
  const mine = { registration: registration(), today: [], week: { termId: TERM, termName: "ZZ Odd term", weekdays: [1, 2, 3, 4, 5, 6], periods: [], cells: [] }, attendance: [attendance()], condonations: [], marks: [{ offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", components: [{ name: "ZZ Unit test", kind: "UNIT_TEST", maxMarks: 20, weight: 20, marks: 11 }] }], mentor: { groupName: "ZZ FY mentees", facultyName: "ZZ Neha" } };

  it("shows attendance with the projection and asks for condonation", async () => {
    const { calls } = await mountStaff(<StudentAcademicsScreen />, "STUDENT", { "GET /api/v1/academics/mine": () => json(mine), "POST /api/v1/academics/condonations": () => json(condonation()) }, { me: meAs("STUDENT") });
    expect(await screen.findByText("PHY101 · 65%")).toBeTruthy();
    expect(screen.getByText(/2 short even attending every one left/)).toBeTruthy();
    expect(screen.getByText("ZZ Unit test")).toBeTruthy();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("What happened"), "ZZ Dengue in August");
    await user.press(screen.getByRole("button", { name: "Ask for condonation" }));
    expect(await screen.findByText("Your request is with your head of department.")).toBeTruthy();
    expect(calls().find((c) => c.line.startsWith("POST"))?.body).toEqual({ termId: TERM, offeringId: null, ground: "MEDICAL", note: "ZZ Dengue in August", documentFileId: null });
  });

  it("says what a released test counts towards", async () => {
    const marks = [{ ...mine.marks[0]!, components: [{ ...mine.marks[0]!.components[0]!, part: "Class practical" }] }];
    await mountStaff(<StudentAcademicsScreen />, "STUDENT", { "GET /api/v1/academics/mine": () => json({ ...mine, marks }) }, { me: meAs("STUDENT") });
    expect(await screen.findByText("Unit test · counts towards Class practical · 11 / 20")).toBeTruthy();
  });

  it("registers on an elective within the window", async () => {
    const { calls } = await mountStaff(<RegistrationScreen />, "STUDENT", { "GET /api/v1/academics/registration": () => json(registration()), "POST /api/v1/academics/registration": () => json(registration({ chosenCredits: 7 })) }, { me: meAs("STUDENT") });
    const user = userEvent.setup();
    await user.press(await screen.findByRole("switch", { name: "PHY103 · ZZ Electronics" }));
    await user.press(screen.getByRole("button", { name: "Save my registration" }));
    expect(await screen.findByText("Registration saved.")).toBeTruthy();
    expect(calls().find((c) => c.line.startsWith("POST"))?.body).toEqual({ termId: TERM, offeringIds: [id("zzoffering3")] });
    expect(screen.queryByText("Classes to attend again")).toBeNull();
  });

  it("offers a class to attend again under its own heading, never chosen beforehand and outside the term's credits", async () => {
    const again = { ...registration().offerings[0]!, offeringId: id("zzoffering4"), courseCode: "PHY001", courseName: "ZZ Heat", divisionName: "ZZ FY B", chosen: false, required: false, again: true, semester: 1 };
    const attendAgain = [{ courseId: id("zzcourse4"), courseCode: "PHY001", courseName: "ZZ Heat", barredTerm: "ZZ Odd 2025", percent: 60, threshold: 75, lastDay: "2033-01-20", thisTerm: "TAUGHT" }];
    const { calls } = await mountStaff(<RegistrationScreen />, "STUDENT", { "GET /api/v1/academics/registration": () => json(registration({ offerings: [...registration().offerings, again], attendAgain })), "POST /api/v1/academics/registration": () => json(registration()) }, { me: meAs("STUDENT") });
    const user = userEvent.setup();
    expect(await screen.findByText("PHY001 ZZ Heat: 60% in ZZ Odd 2025, 75% needed")).toBeTruthy();
    expect(screen.getAllByText("Classes to attend again")).toHaveLength(2);
    expect(screen.getByText("Core · Semester 1 · ZZ FY B · 4 credits")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "PHY001 · ZZ Heat" }).props.accessibilityState?.checked).toBe(false);
    await user.press(screen.getByRole("switch", { name: "PHY001 · ZZ Heat" }));
    expect(screen.getByText("4 credits chosen; 14 to 26 allowed · 4 more for classes attended again")).toBeTruthy();
    await user.press(screen.getByRole("button", { name: "Save my registration" }));
    expect(await screen.findByText("Registration saved.")).toBeTruthy();
    expect(calls().find((c) => c.line.startsWith("POST"))?.body).toEqual({ termId: TERM, offeringIds: [id("zzoffering4")] });
  });
});

describe("the anti-ragging undertakings of the year (29 Dec 2026)", () => {
  const year = (extra: Record<string, unknown> = {}) => ({ year: 2026, studentOn: "2026-07-12", parentOn: null, how: "PORTAL", portalRef: "ZZ-AR-1", livesWhere: "HOSTEL", lodgingOn: null, missing: ["PARENT", "LODGING"], fromAdmission: false, fromHostel: true, ...extra });
  it("shows a guardian what is recorded, what is missing and how to give it, and asks for the child on the screen", async () => {
    const { calls } = await mountStaff(
      <FamilyAcademicsScreen />,
      "PARENT",
      {
        "GET /api/v1/academics/family": () => json({ children: [{ studentMembershipId: S2, name: "ZZ Ananya" }], childId: S2, allowed: true, attendance: [] }),
        "GET /api/v1/college/undertakings/mine": () => json({ allowed: true, thisYear: 2026, years: [year(), year({ year: 2025, parentOn: "2025-07-12", lodgingOn: "2025-07-20", missing: [] })] }),
      },
      { me: { ...meAs("PARENT"), active: { schoolId: null, role: "PARENT", membershipId: null }, contexts: [{ schoolId: null, schoolName: null, role: "PARENT" }] } },
    );
    expect(await screen.findByText(/^2026-27\. What the college/)).toBeTruthy();
    expect(screen.getByText("given on 12/07/2026")).toBeTruthy();
    expect(screen.getAllByText("not recorded")).toHaveLength(2);
    expect(screen.getByText(/together with your child/)).toBeTruthy();
    expect(screen.getByText("2025-26: Complete")).toBeTruthy();
    expect(calls().map((c) => c.line)).toContain(`GET /api/v1/college/undertakings/mine?studentMembershipId=${S2}`);
  });

  it("says why this year's is not asked of a student who only waits for the last semester's results", async () => {
    await mountStaff(
      <FamilyAcademicsScreen />,
      "PARENT",
      {
        "GET /api/v1/academics/family": () => json({ children: [{ studentMembershipId: S2, name: "ZZ Ananya" }], childId: S2, allowed: true, attendance: [] }),
        "GET /api/v1/college/undertakings/mine": () => json({ allowed: true, thisYear: 2026, years: [year({ studentOn: null, livesWhere: null, missing: [], awaitsResults: true })] }),
      },
      { me: { ...meAs("PARENT"), active: { schoolId: null, role: "PARENT", membershipId: null }, contexts: [{ schoolId: null, schoolName: null, role: "PARENT" }] } },
    );
    expect(await screen.findByText(/only its results are awaited/)).toBeTruthy();
    expect(screen.queryByText("not recorded")).toBeNull();
    expect(screen.queryByText(/together with your child/)).toBeNull();
  });
});

describe("a guardian's view", () => {
  const PARENT = { ...meAs("PARENT"), active: { schoolId: null, role: "PARENT", membershipId: null }, contexts: [{ schoolId: null, schoolName: null, role: "PARENT" }] };
  it("says when an adult has not shared attendance, and shows it when they have", async () => {
    let allowed = false;
    await mountStaff(<FamilyAcademicsScreen />, "PARENT", { "GET /api/v1/academics/family": () => json({ children: [{ studentMembershipId: S2, name: "ZZ Ananya" }], childId: S2, allowed, attendance: allowed ? [attendance({ percent: 85, attended: 17, eligible: true, canMiss: 1 })] : [] }) }, { me: PARENT });
    expect(await screen.findByText("Not shared with you")).toBeTruthy();
    allowed = true;
    await userEvent.setup().press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("PHY101 · 85%")).toBeTruthy();
  });
});

describe("an HOD's lecture substitutions on the phone (5 Oct 2026)", () => {
  const F1 = id("zzfaculty1");
  const F2 = id("zzfaculty2");
  const board = (over: Record<string, unknown> = {}) => ({
    dateKey: "2026-10-05",
    lectures: [{ lectureId: LECTURE, courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: "ZZ FY A", startMinute: 540, endMinute: 590, facultyName: "ZZ Away Teacher", reason: "ON_LEAVE", substituteMembershipId: null, substituteName: null, ...over }],
    candidates: [{ membershipId: F1, name: "ZZ Free One", departmentId: null }, { membershipId: F2, name: "ZZ Free Two", departmentId: null }],
  });

  it("names who stands in for a lecture, and clears it", async () => {
    const user = userEvent.setup();
    let assigned: string | null = null;
    const { calls } = await mountStaff(<LectureSubstitutionsScreen />, "HOD", {
      "GET /api/v1/academics/substitutions": () => json(board(assigned ? { substituteMembershipId: assigned, substituteName: "ZZ Free Two" } : {})),
      "POST /api/v1/academics/substitutions": ({ init }) => {
        assigned = (JSON.parse(String(init.body)) as { substituteMembershipId: string | null }).substituteMembershipId;
        return json({ changed: true });
      },
    }, { me: meAs("HOD") });
    expect(await screen.findByText("PHY101 · ZZ Mechanics")).toBeTruthy();
    expect(screen.getByText("Who stands in: Nobody yet")).toBeTruthy();
    expect(screen.getByText("On leave")).toBeTruthy();
    await user.press(screen.getByRole("radio", { name: "ZZ Free Two" }));
    await user.press(screen.getByRole("button", { name: "Save: PHY101 · ZZ Mechanics" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/academics/substitutions")?.body).toEqual({ lectureId: LECTURE, substituteMembershipId: F2 }));
    expect(await screen.findByText("Who stands in: ZZ Free Two")).toBeTruthy();
    await user.press(screen.getByRole("button", { name: "Clear: PHY101 · ZZ Mechanics" }));
    await waitFor(() => expect(calls().filter((c) => c.line === "POST /api/v1/academics/substitutions").at(-1)?.body).toEqual({ lectureId: LECTURE, substituteMembershipId: null }));
  });

  it("says nobody is to be covered, and moves a day at a time", async () => {
    const user = userEvent.setup();
    const { calls } = await mountStaff(<LectureSubstitutionsScreen />, "HOD", { "GET /api/v1/academics/substitutions": () => json({ dateKey: "2026-10-05", lectures: [], candidates: [] }) }, { me: meAs("HOD") });
    expect(await screen.findByText("Nobody to cover")).toBeTruthy();
    await user.press(screen.getByRole("button", { name: "Next day" }));
    await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/academics/substitutions?date=2026-10-06")).toBe(true));
  });
});
