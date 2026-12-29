import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import * as Sharing from "expo-sharing";
import type { ExamHall } from "@edulink/contracts";
import { ExamHallScreen } from "@/screens/exams/hall";
import { ExamDutiesScreen } from "@/screens/exams/duties";
import { screenFor } from "@/lib/links";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: { examRoomId: "hall1" } as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

/** EXAM-22 on the phone: an invigilator marks the hall, closes it and hands the packing slip on. */
const atCollege = { me: { ...me("FACULTY"), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "FACULTY" }], modules: ["ACADEMICS", "EXAMS"], institutionKind: "COLLEGE" } };
const DOOR = "/api/v1/exam-cell/rooms/hall1/attendance";
const seat = (seatNo: number, more: Partial<ExamHall["seats"][number]> = {}): ExamHall["seats"][number] => ({ seatId: `seat${seatNo}`, seatNo, name: `ZZ Student ${seatNo}`, ticket: `ZZT-${seatNo}`, present: null, answerBook: null, supplements: [], markedAt: null, sameBook: null, ...more });
const hall = (more: Partial<ExamHall> = {}): ExamHall => {
  const seats = more.seats ?? [seat(1), seat(3)];
  return { examRoomId: "hall1", sessionId: "ses1", scheduleId: "sch1", roomName: "ZZ Hall A", sessionName: "ZZ Winter 2026", courseCode: "PHY101", courseName: "ZZ Physics", at: "2026-12-01T05:00:00.000Z", durationMin: 180, timeZone: "Asia/Kolkata", state: "OPEN", canMark: true, canReopen: false, closedAt: null, closedBy: null, present: seats.filter((s) => s.present === true).length, absent: seats.filter((s) => s.present === false).length, unmarked: seats.filter((s) => s.present === null).length, noBook: 0, ...more, seats };
};
const CLOSED = { state: "CLOSED", canMark: false, closedAt: "2026-12-01T08:40:00.000Z", closedBy: "ZZ Neha", seats: [seat(1, { present: true, answerBook: "3001", supplements: ["S1"], markedAt: "2026-12-01T08:00:00.000Z" }), seat(3, { present: false, markedAt: "2026-12-01T08:00:00.000Z" })] } satisfies Partial<ExamHall>;

it("a duty opens its hall, and so does the notice", async () => {
  await mountStaff(<ExamDutiesScreen />, "FACULTY", { "GET /api/v1/exam-cell/duties": () => json({ invigilation: [{ id: "d1", sessionName: "ZZ Winter 2026", courseCode: "PHY101", at: "2026-12-01T05:00:00.000Z", roomName: "ZZ Hall A", status: "ASSIGNED", examRoomId: "hall1", hallClosed: false }], papers: [], bundles: [], remuneration: [] }) }, atCollege);
  await fireEvent.press(await screen.findByRole("button", { name: "Mark attendance · PHY101 · ZZ Hall A" }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/exam-hall", params: { examRoomId: "hall1" } });
  expect(screenFor("/faculty/exams/halls/hall1")).toEqual({ pathname: "/(app)/exam-hall", params: { examRoomId: "hall1" } });
});

it("marks a seat with its answer book, sends only what changed, asks before closing and shares the slip", async () => {
  const sent: unknown[] = [];
  let now = hall();
  await mountStaff(<ExamHallScreen />, "FACULTY", {
    [`GET ${DOOR}`]: () => json(now),
    [`POST ${DOOR}`]: ({ init }: { init: RequestInit }) => {
      const body = JSON.parse(String(init.body)) as { act: string };
      sent.push(body);
      if (body.act === "CLOSE") now = hall(CLOSED);
      return json({ ok: true, id: "hall1", count: 1 });
    },
    "GET /api/v1/exam-cell/rooms/hall1/sheet": () => new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), { status: 200, headers: { "content-type": "application/pdf" } }),
  }, atCollege);
  expect(await screen.findByText("Present: 0 · Absent: 0 · Not marked: 2")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Packing slip" })).toBeNull();
  // A number typed with nothing chosen: that student is present.
  await fireEvent.changeText(screen.getByLabelText("Answer book number of ZZ Student 1, seat 1"), "3001");
  await fireEvent.changeText(screen.getByLabelText("Supplement numbers of ZZ Student 1, seat 1"), "S1, S2");
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({ act: "SAVE", marks: [{ seatId: "seat1", present: true, answerBook: "3001", supplements: ["S1", "S2"], seen: null }] });
  expect(await screen.findByText("Seats saved: 1.")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Save and close the hall" }));
  expect(sent).toHaveLength(1);
  expect(screen.getByText("Close this hall? After that only the exam controller can correct it.")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Save and close the hall" }));
  expect(await screen.findByText("The hall is closed.")).toBeTruthy();
  expect(await screen.findByText("Present · 3001 · S1")).toBeTruthy();
  expect(screen.queryByLabelText("Answer book number of ZZ Student 1, seat 1")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Packing slip" }));
  await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
  // The slip names who sat and with which book: nothing of it stays on the phone once the sheet has closed (decision 0002, row 42).
  const cache = (globalThis as { __cacheFiles?: Map<string, unknown> }).__cacheFiles!;
  await waitFor(() => expect([...cache.keys()].filter((k) => k.includes("packing-slip"))).toEqual([]));
});

it("says why a save was refused and keeps what was typed; an empty hall and an early one say what to wait for", async () => {
  await mountStaff(<ExamHallScreen />, "FACULTY", { [`GET ${DOOR}`]: () => json(hall()), [`POST ${DOOR}`]: () => json({ error: "Seat 3: only a student who is present has an answer book.", code: "CONFLICT" }, 409) }, atCollege);
  await fireEvent.changeText(await screen.findByLabelText("Answer book number of ZZ Student 3, seat 3"), "9");
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Seat 3: only a student who is present has an answer book.")).toBeTruthy();
  expect(screen.getByLabelText("Answer book number of ZZ Student 3, seat 3").props.value).toBe("9");
});

it("a closed hall that the controller may correct says where it is opened again, as the phone has no button for it", async () => {
  await mountStaff(<ExamHallScreen />, "EXAM_CONTROLLER", { [`GET ${DOOR}`]: () => json(hall({ ...CLOSED, canMark: true } as Partial<ExamHall>)) }, { me: { ...atCollege.me, contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "EXAM_CONTROLLER" }] } });
  expect(await screen.findByText("You can still correct a seat here. The hall is opened again for its invigilators on the web.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Open the hall again" })).toBeNull();
});

it("an empty hall offers to look again, and one before its day offers no marking", async () => {
  await mountStaff(<ExamHallScreen />, "FACULTY", { [`GET ${DOOR}`]: () => json(hall({ seats: [] })) }, atCollege);
  expect(await screen.findByText("Nobody has a seat in this hall yet.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  await screen.unmount();
  await mountStaff(<ExamHallScreen />, "FACULTY", { [`GET ${DOOR}`]: () => json(hall({ state: "NOT_YET", canMark: false })) }, atCollege);
  expect(await screen.findByText("Attendance is marked from the day of the paper, once the session's sittings have begun.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});
