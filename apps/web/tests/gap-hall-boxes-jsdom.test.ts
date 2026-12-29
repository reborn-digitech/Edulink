// @vitest-environment jsdom
/**
 * EXAM-22, the hall's sheet left open while another invigilator marks: a seat marked meanwhile is drawn with that mark,
 * so that the next save of this page does not send the old choice back over it; what was typed at another seat stays.
 * The hidden box of what the page showed (`was_`) follows the server at once, and a list's choice does not by itself.
 */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { ExamHall } from "@edulink/contracts";

type Root = { render(node: unknown): void; unmount(): void };
vi.mock("@/app/(app)/exam-cell/actions", () => ({ reopenHallAction: async () => ({ ok: true }), saveBooksAction: async () => ({ ok: true }), saveHallAction: async () => ({ ok: true }) }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast() {} }) }));

let React: typeof import("react");
let createRoot: (container: Element) => Root;
let HallSheet: (typeof import("@/components/exam-cell/hall-sheet"))["HallSheet"];
beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as typeof createRoot;
  HallSheet = (await import("@/components/exam-cell/hall-sheet")).HallSheet;
});
afterAll(() => void vi.unstubAllGlobals());

const seat = (n: number, present: boolean | null, markedAt: string | null): ExamHall["seats"][number] => ({ seatId: `s${n}`, seatNo: n, name: `ZZ ${n}`, ticket: null, present, answerBook: null, supplements: [], markedAt, sameBook: null });
const hall = (seats: ExamHall["seats"]): ExamHall => ({ examRoomId: "r", sessionId: "x", scheduleId: "p", roomName: "ZZ Hall", sessionName: "ZZ", courseCode: "ZZ1", courseName: "ZZ", at: "2026-12-01T05:00:00.000Z", durationMin: 180, timeZone: "Asia/Kolkata", state: "OPEN", canMark: true, canReopen: false, closedAt: null, closedBy: null, present: 0, absent: 0, unmarked: seats.length, noBook: 0, seats });

it("a seat marked by somebody else meanwhile is drawn with that mark, and what was typed at another seat stays", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const draw = (seats: ExamHall["seats"]) => React.act(async () => root.render(React.createElement(HallSheet, { t: ((key: string) => key) as never, locale: "en", hall: hall(seats), back: "/faculty/exams/halls/r" })));
  const choice = (n: number) => host.querySelector<HTMLSelectElement>(`select[name="mark_s${n}"]`)!;
  await draw([seat(1, null, null), seat(3, null, null)]);
  choice(3).value = "P";
  await draw([seat(1, false, "2026-12-01T06:00:00.000Z"), seat(3, null, null)]);
  expect(choice(1).value).toBe("A");
  expect(choice(3).value).toBe("P");
  await React.act(async () => root.unmount());
});
