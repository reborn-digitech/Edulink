/**
 * EXTRA-X01 on the phone (the owner, 22 December 2026: "Only that student"): in a lecture's register the student whose
 * exam form is in shows the mark that stands and the day, the others are marked and saved without them, and a save the
 * server took all but one mark of says so, live and from the outbox.
 */
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { LectureScreen } from "@/screens/academics/lecture";
import { __setOutboxStore, listQueued, memoryOutbox } from "@/lib/outbox";
import { __setReplayFetch, __stopOutboxRunner, flushOutbox } from "@/lib/outbox-runner";
import { json, me, mountStaff, offline } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const LECTURE = id("zzlecture1");
const ASHA = id("zzasha");
const BELA = id("zzbela");
const DOOR = `/api/v1/academics/lectures/${LECTURE}`;
const faculty = { ...me("FACULTY"), modules: ["ACADEMICS"], institutionKind: "COLLEGE" };
const lecture = { lectureId: LECTURE, offeringId: id("zzoffering1"), dateKey: "2026-10-09", startMinute: 900, endMinute: 950, kind: "LECTURE", courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: null, roomName: null, registered: 2, marked: 0, substitute: false };
const sheet = (closed?: { sentOn: string | null }) => ({ lecture, threshold: 75, canMark: true, frozen: false, entries: [{ studentMembershipId: ASHA, name: "ZZ Asha", rollNumber: 1, status: null, percent: 73.7 }, { studentMembershipId: BELA, name: "ZZ Bela", rollNumber: 2, status: null, percent: 90, ...(closed ? { closed } : {}) }] });
const answer = (closedKept?: number) => ({ lectureId: LECTURE, present: 1, absent: 0, late: 0, replay: false, noticesSent: 0, ...(closedKept ? { closedKept } : {}) });
const EXCEPT = "The lecture is marked, except for students who had already sent their exam form: their attendance up to that day stays as it was.";

beforeEach(() => {
  __stopOutboxRunner();
  __setOutboxStore(memoryOutbox());
});
afterEach(() => {
  __stopOutboxRunner();
  __setReplayFetch(null);
  __setOutboxStore(null);
});

it("shows the one whose form is in as closed, and saves the others without them", async () => {
  const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET ${DOOR}`]: () => json(sheet({ sentOn: "2026-10-09" })), [`POST ${DOOR}/attendance`]: () => json(answer()) }, { me: faculty });
  expect(await screen.findByText("Not marked · Closed: exam form sent on 09/10/2026")).toBeTruthy();
  expect(screen.getAllByRole("radio", { name: "Present" })).toHaveLength(1);
  await userEvent.setup().press(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("The lecture is marked.")).toBeTruthy();
  const body = calls().find((c) => c.line.startsWith("POST"))?.body as { entries: unknown[] };
  expect(body.entries).toEqual([{ studentMembershipId: ASHA, status: "PRESENT" }]);
});

it("says so when a form arrived after the register was opened", async () => {
  await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET ${DOOR}`]: () => json(sheet()), [`POST ${DOOR}/attendance`]: () => json(answer(1)) }, { me: faculty });
  await userEvent.setup().press(await screen.findByRole("button", { name: "Save" }));
  expect(await screen.findByText(EXCEPT)).toBeTruthy();
  expect(screen.queryByText("The lecture is marked.")).toBeNull();
});

it("says so when the marks waited in the outbox and a form arrived meanwhile", async () => {
  let gets = 0;
  await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET ${DOOR}`]: () => json(sheet(gets++ ? { sentOn: "2026-10-09" } : undefined)), [`POST ${DOOR}/attendance`]: offline }, { me: faculty });
  await userEvent.setup().press(await screen.findByRole("button", { name: "Save" }));
  await waitFor(async () => expect(await listQueued(`lecture:${LECTURE}`)).toHaveLength(1));
  __setReplayFetch((async () => new Response(JSON.stringify(answer(1)), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch);
  await act(async () => {
    await flushOutbox();
  });
  expect(await screen.findByText(EXCEPT)).toBeTruthy();
  expect(await screen.findByText("Not marked · Closed: exam form sent on 09/10/2026")).toBeTruthy();
});
