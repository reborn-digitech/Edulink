import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { ExamSessionScreen } from "@/screens/exams/session";
import { ExamAfterScreen } from "@/screens/exams/after";
import { ExamCellHome } from "@/screens/exams/controller-home";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const atCollege = (role: RoleCode, modules: string[] = ["ACADEMICS", "EXAMS"]) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules, institutionKind: "COLLEGE" });
const iso = "2026-10-04T05:00:00.000Z";
const form = (id: string, over: Record<string, unknown> = {}) => ({ id, studentMembershipId: `m-${id}`, name: `ZZ Student ${id}`, code: `ZZ-${id}`, status: "SUBMITTED", eligible: true, noDues: true, courses: [{ courseId: "c1", code: "ZZ101", name: "ZZ Physics", kind: "REGULAR" }, { courseId: "c2", code: "ZZ090", name: "ZZ Maths", kind: "BACKLOG" }], feePaise: 50_000, lateFeePaise: 0, feeDemandId: null, demandStatus: null, submittedAt: iso, lockedAt: null, refusalReason: null, waiverReason: null, hallTicket: null, ...over });
const run = (id: string, number: number, status: string) => ({ id, number, status, computedAt: iso, publishedAt: status === "PUBLISHED" ? iso : null, reason: null, students: 40, passed: 36, atkt: 2, failed: 2, passRatePercent: 90 });
const session = (over: Record<string, unknown> = {}) => ({ id: "x1", name: "ZZ Winter 2026", kind: "REGULAR", termId: "t1", termName: "ZZ Odd semester", status: "FORMS", formOpensAt: iso, formClosesAt: iso, feePerCoursePaise: 10_000, feePerBacklogPaise: 20_000, photocopyFeePaise: 0, revalFeePaise: 0, lateFeeSlabs: [], feeHeadId: null, autonomous: false, canWrite: true, published: false, courses: [], forms: [form("f1"), form("f2", { status: "APPROVED", hallTicket: { id: "h1", number: "ZZHT001" } }), form("f3", { status: "DRAFT" })], schedule: [], malpractice: [], remuneration: [], staff: [], runs: [], graces: [], notes: [], marks: [], ...over });

describe("one exam session on the controller's phone (the parity batch, 10 Oct 2026)", () => {
  beforeEach(() => {
    mockRouter.push.mockClear();
    mockRouter.params = { sessionId: "x1" };
  });

  it("counts the forms and the hall tickets, approves a submitted form with the fee waived and a reason, and refuses another", async () => {
    const { calls } = await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/sessions/x1": () => json(session({ forms: [form("f1"), form("f4", { name: "ZZ Student f4", noDues: false }), form("f2", { status: "APPROVED", hallTicket: { id: "h1", number: "ZZHT001" } })] })),
      "POST /api/v1/exam-cell/forms/f1/decide": () => json({ ok: true, id: "f1", count: null }),
      "POST /api/v1/exam-cell/forms/f4/decide": () => json({ ok: true, id: "f4", count: null }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("Forms waiting (2)")).toBeTruthy();
    expect(screen.getByText("Hall tickets")).toBeTruthy();
    expect(screen.getAllByText(/ZZ101, ZZ090 \(backlog\)/).length).toBe(2);
    expect(screen.getByText(/No-dues not complete/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Approve: ZZ Student f1" }));
    await fireEvent.press(screen.getByRole("switch", { name: "Waive the fee" }));
    const approve = screen.getByRole("button", { name: "Approve" });
    expect(approve.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Reason"), "ZZ scholarship holder");
    await fireEvent.press(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/forms/f1/decide")?.body).toEqual({ approve: true, waiveFee: true, reason: "ZZ scholarship holder" }));
    expect(await screen.findByText("Form approved.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Refuse: ZZ Student f4" }));
    await fireEvent.changeText(screen.getByLabelText("Reason"), "ZZ library dues");
    await fireEvent.press(screen.getByRole("button", { name: "Refuse" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/forms/f4/decide")?.body).toEqual({ approve: false, reason: "ZZ library dues" }));
  });

  it("sends back a form approved without a subject short of attendance, with a reason, and only while it is not locked and forms are taken", async () => {
    const without = { status: "APPROVED", paperMarks: [{ courseId: "c9", code: "ZZ109", name: "ZZ Drawing", mark: "BARRED" }] };
    const forms = [form("f5", { name: "ZZ Student f5", ...without }), form("f6", { name: "ZZ Student f6", ...without, lockedAt: iso }), form("f7", { name: "ZZ Student f7", status: "APPROVED" })];
    const { calls } = await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/sessions/x1": () => json(session({ forms })),
      "POST /api/v1/exam-cell/forms/f5/decide": () => json({ ok: true, id: "f5", count: null }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("Approved without a subject short of attendance (1)")).toBeTruthy();
    expect(screen.queryByText("ZZ Student f6")).toBeNull();
    expect(screen.queryByText("ZZ Student f7")).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve: ZZ Student f5" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Send back to the student: ZZ Student f5" }));
    const send = screen.getByRole("button", { name: "Send back to the student" });
    expect(send.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Reason"), "ZZ shortage condoned");
    await fireEvent.press(screen.getByRole("button", { name: "Send back to the student" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/forms/f5/decide")?.body).toEqual({ approve: false, reason: "ZZ shortage condoned" }));
  });

  it("offers no sending back once the session no longer takes forms", async () => {
    const forms = [form("f5", { name: "ZZ Student f5", status: "APPROVED", paperMarks: [{ courseId: "c9", code: "ZZ109", name: "ZZ Drawing", mark: "BARRED" }] })];
    await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell/sessions/x1": () => json(session({ status: "CONDUCT", forms })) }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("No submitted form waits for a decision.")).toBeTruthy();
    expect(screen.queryByText(/Approved without a subject/)).toBeNull();
  });

  it("moves the session on after one ask, with the next status alone", async () => {
    const { calls } = await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/sessions/x1": () => json(session({ forms: [] })),
      "POST /api/v1/exam-cell/sessions/x1/status": () => json({ ok: true, id: "x1", count: null }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    await fireEvent.press(await screen.findByRole("button", { name: "Lock forms and start sittings" }));
    expect(screen.getByText("Lock forms and start sittings? A session only moves forward.")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Lock forms and start sittings" })[0]!);
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/sessions/x1/status")?.body).toEqual({ status: "CONDUCT" }));
    expect(await screen.findByText("The session has moved on.")).toBeTruthy();
  });

  it("publishes a first draft run, and says a correcting run waits for the principal", async () => {
    const { calls } = await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/sessions/x1": () => json(session({ status: "ASSESSMENT", forms: [], runs: [run("r1", 1, "DRAFT")] })),
      "POST /api/v1/exam-cell/sessions/x1/results/publish": () => json({ ok: true, id: "r1", count: 40 }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    await fireEvent.press(await screen.findByRole("button", { name: "Publish: Run 1" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/sessions/x1/results/publish")?.body).toEqual({ runId: "r1" }));
    expect(await screen.findByText("Results published; the students are told.")).toBeTruthy();
    await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell/sessions/x1": () => json(session({ status: "PUBLISHED", published: true, forms: [], runs: [run("r1", 1, "PUBLISHED"), run("r2", 2, "DRAFT")] })) }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("Run 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish: Run 2" })).toBeNull();
    expect(screen.getByText("This run corrects a published result: the principal publishes it.")).toBeTruthy();
  });

  describe("marks by examination part", () => {
    const by = (who: string, milli: number | null) => ({ milli, absent: false, by: who });
    const partRow = (key: string, over: Record<string, unknown> = {}) => ({ key, entry1: null, entry2: null, milli: null, absent: false, matched: false, graceMilli: 0, carried: null, ...over });
    const student = (n: number, parts: unknown[] | null) => ({ studentMembershipId: `m${n}`, name: `ZZ Student ${n}`, code: `ZZ-${n}`, ticket: null, internalMilli: 20_000, internalLocked: true, entry1: null, entry2: null, externalMilli: null, absent: false, matched: false, graceMilli: 0, version: 0, source: null, ...(parts ? { parts } : {}) });
    const sheet = { courseId: "c1", code: "ZZ101", name: "ZZ Physics", externalMaxMilli: 95_000, internalMaxMilli: 30_000, published: false, canEnter: true, mismatches: 1, parts: [{ key: "TH", name: "ZZ Theory", short: "TH", kind: "WRITTEN", head: null, maxMilli: 70_000, minPercent: 40 }, { key: "PR", name: "ZZ Practical", short: "PR", kind: "PRACTICAL", head: null, maxMilli: 25_000, minPercent: 40 }], rows: [student(1, [partRow("TH", { entry1: by("ZZ Asha", null) }), partRow("PR", { entry1: by("ZZ Asha", 20_000), entry2: by("ZZ Ravi", 21_000) })]), student(2, [partRow("TH", { milli: 30_000, matched: true, graceMilli: 2_000, carried: { milli: 30_000, sessionName: "ZZ May" } }), partRow("PR")])] };
    const count = (over: Record<string, unknown>) => ({ courseId: "c1", code: "ZZ101", expected: 3, matched: 0, mismatched: 1, pending: 2, ...over });

    it("types the parts one by one, AB for absent; a carried mark shows its session and has no box", async () => {
      const { calls } = await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", {
        "GET /api/v1/exam-cell/sessions/x1": () => json(session({ status: "CONDUCT", forms: [], marks: [count({ parts: 2 }), count({ courseId: "c2", code: "ZZ102", expected: 0, mismatched: 0, pending: 0, parts: 0 })] })),
        "GET /api/v1/exam-cell/sessions/x1/marks": () => json(sheet),
        "POST /api/v1/exam-cell/sessions/x1/marks": () => json({ matched: 1, mismatched: 1, pending: 1 }),
      }, { me: atCollege("EXAM_CONTROLLER") });
      expect(await screen.findByText("0 of 3 agreed, counted by part, 1 disagree")).toBeTruthy();
      expect(screen.getByText("All marks of this course come from the college. The exam cell types nothing here.")).toBeTruthy();
      await fireEvent.press(screen.getByText("ZZ101"));
      expect(await screen.findByText("ZZ Theory, out of 70: 30, carried from ZZ May +2")).toBeTruthy();
      expect(screen.getByText("ZZ Practical, out of 25: Entries differ · 20 (ZZ Asha) · 21 (ZZ Ravi)")).toBeTruthy();
      expect(screen.queryByLabelText("Your entry for ZZ Student 2, ZZ Theory")).toBeNull();
      expect(screen.getByRole("button", { name: "Save my entry" }).props.accessibilityState?.disabled).toBe(true);
      await fireEvent.changeText(screen.getByLabelText("Your entry for ZZ Student 1, ZZ Theory"), "45.5");
      await fireEvent.changeText(screen.getByLabelText("Your entry for ZZ Student 2, ZZ Practical"), "ab");
      await fireEvent.press(screen.getByRole("button", { name: "Save my entry" }));
      await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/sessions/x1/marks")?.body).toEqual({ courseId: "c1", entries: [{ studentMembershipId: "m1", partKey: "TH", marks: 45.5, absent: false }, { studentMembershipId: "m2", partKey: "PR", marks: null, absent: true }] }));
      expect(await screen.findByText("Saved: 1 agree, 1 differ, 1 wait for a second entry.")).toBeTruthy();
    });

    it("a session without such a course shows no marks here, as before", async () => {
      await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell/sessions/x1": () => json(session({ status: "CONDUCT", forms: [], marks: [count({})] })) }, { me: atCollege("EXAM_CONTROLLER") });
      expect(await screen.findByText("No submitted form waits for a decision.")).toBeTruthy();
      expect(screen.queryByText("Marks by course")).toBeNull();
    });
  });

  it("the home opens a session and the after-results screen", async () => {
    await mountStaff(<ExamCellHome />, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell": () => json({ autonomous: false, canWrite: true, canApproveGrace: false, signatureSet: true, terms: [], feeHeads: [], sessions: [{ id: "x1", name: "ZZ Winter 2026", kind: "REGULAR", termId: "t1", termName: "ZZ Odd", status: "FORMS", formOpensAt: null, formClosesAt: null, forms: 3, submitted: 1, approved: 1, publishedAt: null }], graceWaiting: [] }) }, { me: atCollege("EXAM_CONTROLLER") });
    await fireEvent.press(await screen.findByText("ZZ Winter 2026"));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/exam-session", params: { sessionId: "x1" } });
    await fireEvent.press(screen.getByRole("button", { name: "After results" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/exam-after");
  });
});

const reval = (id: string, over: Record<string, unknown> = {}) => ({ id, sessionId: "x1", sessionName: "ZZ Winter 2026", courseId: "c1", courseCode: "ZZ101", studentMembershipId: "m1", studentName: "ZZ Riya", kind: "REVAL", feePaise: 50_000, demandStatus: "PAID", status: "ASKED", outcome: null, oldExternalMilli: 42_000, newExternalMilli: null, askedAt: iso, decidedAt: null, correction: null, ...over });

describe("after results on the controller's phone", () => {
  it("decides a revaluation with the new mark, and lists the open backlogs with their last day", async () => {
    const { calls } = await mountStaff(<ExamAfterScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/after": () => json({ autonomous: false, canWrite: true, revaluations: [reval("v1"), reval("v2", { kind: "PHOTOCOPY", status: "DECIDED", outcome: "PROVIDED" })], backlogs: [{ id: "b1", studentMembershipId: "m2", studentName: "ZZ Aman", courseId: "c2", courseCode: "ZZ090", courseName: "ZZ Maths", status: "OPEN", attempts: 2, firstFailedAt: iso, lastDay: "2033-10-04", clearedAt: null }], documents: [], credits: [], abcConnected: false, students: [], convocations: [] }),
      "POST /api/v1/exam-cell/revaluations/v1/decide": () => json({ ok: true, id: "v1", count: null }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("Waiting for a decision (1)")).toBeTruthy();
    expect(screen.getByText("Decided (1)")).toBeTruthy();
    expect(screen.getByText(/Attempts: 2 · may be sat until /)).toBeTruthy();
    // The fee's state in words, not the code it is kept by (MRK-11).
    expect(screen.getAllByText(/ Paid/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/PAID/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Decide: ZZ Riya" }));
    expect(screen.queryByRole("radio", { name: "Photocopy given" })).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Marks changed" }));
    await fireEvent.changeText(screen.getByLabelText("Marks"), "48");
    await fireEvent.press(screen.getByRole("button", { name: "Decide" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/revaluations/v1/decide")?.body).toEqual({ outcome: "CHANGED", marks: 48 }));
    expect(await screen.findByText("Decided.")).toBeTruthy();
  });

  it("asks a new mark for each written paper of a course with its own table, and says what a decided one changed", async () => {
    const paper = (partKey: string, name: string, milli: number, newMilli: number | null = null) => ({ partKey, name, maxMilli: 50_000, milli, newMilli });
    const { calls } = await mountStaff(<ExamAfterScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/after": () => json({ autonomous: false, canWrite: true, revaluations: [reval("v1", { papers: [paper("P1", "ZZ First paper", 22_000), paper("P2", "ZZ Second paper", 30_000)] }), reval("v3", { status: "DECIDED", outcome: "CHANGED", newExternalMilli: 47_000, papers: [paper("P1", "ZZ First paper", 26_000, 31_000)] })], backlogs: [], documents: [], credits: [], abcConnected: false, students: [], convocations: [] }),
      "POST /api/v1/exam-cell/revaluations/v1/decide": () => json({ ok: true, id: "v1", count: null }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText(/Marks changed · ZZ First paper: 26 → 31/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Decide: ZZ Riya" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Marks changed" }));
    expect(screen.queryByLabelText("Marks")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Decide" }));
    expect(await screen.findByText("Type the new mark beside the paper that was looked at again.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("New mark in ZZ First paper (now 22 of 50)"), "51");
    await fireEvent.press(screen.getByRole("button", { name: "Decide" }));
    expect(await screen.findByText("Check the marks.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("New mark in ZZ First paper (now 22 of 50)"), "25.5");
    await fireEvent.press(screen.getByRole("button", { name: "Decide" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/exam-cell/revaluations/v1/decide")?.body).toEqual({ outcome: "CHANGED", papers: [{ partKey: "P1", marks: 25.5 }] }));
  });

  it("says how many decided requests there are when the list carries only the newest of them", async () => {
    await mountStaff(<ExamAfterScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/after": () => json({ autonomous: false, canWrite: true, revaluations: [reval("v2", { status: "DECIDED", outcome: "UNCHANGED" })], decidedTotal: 360, backlogs: [], documents: [], credits: [], creditsTotal: 310, abcConnected: false, students: [], convocations: [] }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("Decided (360)")).toBeTruthy();
    expect(screen.getByText("Decided requests: the newest 1 of 360 are listed. Every request still open is listed too.")).toBeTruthy();
  });

  it("says how the last day is counted where a programme has its own most years, and which paper has nothing to sit", async () => {
    await mountStaff(<ExamAfterScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/after": () => json({ autonomous: false, canWrite: true, revaluations: [], backlogsByProgramme: true, backlogs: [{ id: "b1", studentMembershipId: "m2", studentName: "ZZ Aman", courseId: "c2", courseCode: "ZZ090", courseName: "ZZ Maths", status: "OPEN", attempts: 1, firstFailedAt: iso, lastDay: "2035-08-17", clearedAt: null, waitsForMarks: true }], documents: [], credits: [], abcConnected: false, students: [], convocations: [] }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText(/counted from the day of admission/)).toBeTruthy();
    expect(screen.queryByText(/for seven years from the first failure\./)).toBeNull();
    expect(screen.getByText(/no paper to sit, waits for new marks from the college/)).toBeTruthy();
  });

  it("says how many old papers there are when not all are listed (FORMS-4)", async () => {
    const row = (n: number) => ({ id: `b${n}`, studentMembershipId: "m2", studentName: `ZZ Aman ${n}`, courseId: "c2", courseCode: "ZZ090", courseName: "ZZ Maths", status: "OPEN", attempts: 2, firstFailedAt: iso, lastDay: "2033-10-04", clearedAt: null });
    await mountStaff(<ExamAfterScreen />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell/after": () => json({ autonomous: false, canWrite: true, revaluations: [], backlogs: Array.from({ length: 300 }, (_, n) => row(n)), backlogsTotal: 301, documents: [], credits: [], abcConnected: false, students: [], convocations: [] }),
    }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("30 of 301 are listed, those still open first.")).toBeTruthy();
  });
});
