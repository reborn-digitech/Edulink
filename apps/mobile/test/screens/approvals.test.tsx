/**
 * A college's approvals on the phone (the piece "pocket", December 2026): the register read by the office, the quality
 * coordinator and the principal, one letter of it, and the points that name the reader with a reply and a file. The
 * doors are answered here as apps/web/tests/gap-pocket.test.ts holds the real ones to answer.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { COLLEGE_KINDS, type RoleCode } from "@edulink/contracts";
import { ApprovalsScreen, LetterScreen } from "@/screens/college-office/approvals";
import { MyPointsScreen } from "@/screens/shared/my-points";
import NotificationsRoute from "@/app/(app)/notifications";
import { openFile } from "@/lib/open-file";
import { screenFor, webPageFor } from "@/lib/links";
import { HIDDEN_SCREENS, MENU, menuFor } from "@/lib/nav";
import { gated, json, me, mountStaff, offline, refused } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));
const mockPick = jest.fn();
jest.mock("@/lib/pick-file", () => {
  class PickError extends Error {}
  return { PickError, pickAndUpload: (...args: unknown[]) => mockPick(...args) };
});
jest.mock("@/lib/open-file", () => ({ openFile: jest.fn(async () => null) }));

const STAFF: RoleCode[] = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "DRIVER", "LIBRARIAN", "WARDEN"];
const atCollege = (role: RoleCode) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS"], institutionKind: COLLEGE_KINDS[0] });

const standing = (over: Record<string, unknown>) => ({ kind: "FIRE_SAFETY", body: "FIRE_SERVICE", standing: "IN_FORCE", letterId: "czzletter00000000000000001", title: "", endsOn: "2027-03-31", daysLeft: 98, appliedOn: null, usualDays: [], ...over });
const course = (over: Record<string, unknown>) => ({ programmeId: "p1", code: "ZZCE", name: "ZZ Civil", council: 60, state: null, university: 54, seats: 54, seatsFrom: "letter", missing: [], admitted: 50, over: false, ...over });
const register = (over: Record<string, unknown> = {}) => ({
  session: 2026,
  sessions: [2026, 2027],
  running: [
    standing({ kind: "LEASE", body: "OTHER", standing: "ENDED", letterId: "czzletter00000000000000002", title: "ZZ north block", endsOn: "2026-12-20", daysLeft: -3 }),
    standing({}),
    standing({ kind: "NAAC_GRADE", body: null, letterId: null, title: "A+", endsOn: "2028-01-01", daysLeft: 374 }),
  ],
  expected: [
    standing({ kind: "COUNCIL_YEARLY", body: "AICTE", letterId: "czzletter00000000000000003", endsOn: null, daysLeft: null, appliedOn: null, usualDays: ["2026-04-30"], yearlyDataOpen: true }),
    standing({ kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", standing: "NOT_ON_FILE", letterId: null, endsOn: null, daysLeft: null, usualDays: ["2026-05-31"] }),
    standing({ kind: "FIRE_MAINTENANCE", standing: "NOT_ON_FILE", letterId: null, endsOn: null, daysLeft: null, usualDays: ["2026-07-31", "2027-01-31"] }),
  ],
  courses: [
    course({ admitted: 56, over: true }),
    course({ programmeId: "p2", code: "ZZBA", name: "ZZ Arts", council: null, university: null, seats: 40, seatsFrom: "typed", missing: ["UNIVERSITY"], admitted: 12 }),
    course({ programmeId: "p3", code: "ZZBC", name: "ZZ Commerce", council: null, university: null, seats: 0, seatsFrom: "typed", admitted: 3 }),
  ],
  letters: [],
  typed: { aicte: "ZZ-1-2345", ugc: null },
  canWrite: true,
  ...over,
});
const point = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: "DEFICIENCY", text: `ZZ ${id} says the library is short of books`, receivedOn: "2026-12-01", dueOn: "2026-12-26", daysLeft: 3, ownerMembershipId: "m9", ownerName: "ZZ Lata", reply: "", replyFileId: null, sentOn: null, result: null, closedOn: null, attempt: 1,
  parent: { of: "APPROVAL", id: "czzletter00000000000000003", label: "AICTE · ZZ/letter/1", href: "/admin/approvals/x" }, ...over,
});
const mine = (id: string, over: Record<string, unknown> = {}) => {
  const { ownerMembershipId: _o, ownerName: _n, ...rest } = point(id);
  return { ...rest, parent: { ...rest.parent, href: null }, letter: { kind: "COUNCIL_YEARLY", body: "AICTE", title: "", letterNumber: "ZZ/letter/1", letterDate: "2026-11-30", fileId: "zz-letter.pdf" }, canReply: true, ...over };
};
const REGISTER = "GET /api/v1/approvals";
const POINTS = "GET /api/v1/approvals/points";
const MINE = "GET /api/v1/my-points";
const replyTo = (id: string) => `POST /api/v1/my-points/${id}/reply`;

beforeEach(() => {
  mockRouter.params = {};
  mockRouter.push.mockClear();
  mockPick.mockReset();
  (openFile as jest.Mock).mockClear();
});

describe("the approvals on the phone", () => {
  it("says what runs out, nearest first, an ended paper in words, and opens a letter", async () => {
    await mountStaff(<ApprovalsScreen />, "ADMIN", { [REGISTER]: () => json(register()) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("Lease: ZZ north block")).toBeTruthy();
    expect(screen.getByText("ended 20/12/2026")).toBeTruthy();
    expect(screen.getByText("3 days ago")).toBeTruthy();
    expect(screen.getByText("98 days left")).toBeTruthy();
    // NAAC's grade stands in the college profile: it has no letter to open.
    expect(screen.getByText("NAAC grade A+")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /NAAC grade/ })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Fire safety certificate, ends 31/03/2027, 98 days left" }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/approval", params: { approvalId: "czzletter00000000000000001" } });
    // It reads and does not write.
    expect(screen.queryByRole("button", { name: /Add a letter|Save|Withdraw/ })).toBeNull();
  });

  it("this session: what is on file with its usual day, and the seats as the door says them", async () => {
    await mountStaff(<ApprovalsScreen />, "PRINCIPAL", { [REGISTER]: () => json(register({ canWrite: false })) }, { me: atCollege("PRINCIPAL") });
    await fireEvent.press(await screen.findByRole("radio", { name: "Session" }));
    expect(await screen.findByText("Session 2026-27")).toBeTruthy();
    expect(screen.getByText("Council's yearly approval · Technical education council (AICTE)")).toBeTruthy();
    expect(screen.getByText(/AICTE wants the college's data every year/)).toBeTruthy();
    expect(screen.getByText("Usually by 31/05/2026")).toBeTruthy();
    expect(screen.getByText("Usually by 31/07/2026 and 31/01/2027")).toBeTruthy();
    expect(screen.getAllByText("Not on file").length).toBe(2);
    expect(screen.getByText(/Council 60 · University 54/)).toBeTruthy();
    expect(screen.getByText(/Seats 54, by letter · Admitted 56/)).toBeTruthy();
    expect(screen.getByText("2 more admitted than the letters allow")).toBeTruthy();
    expect(screen.getByText(/Seats 40, typed, no letter · Admitted 12/)).toBeTruthy();
    expect(screen.getByText("No seats on file for this course from: University")).toBeTruthy();
    expect(screen.getByText(/No number typed · Admitted 3/)).toBeTruthy();
    expect(screen.getByText("Technical education council (AICTE): typed reference, no letter: ZZ-1-2345")).toBeTruthy();
  });

  it("an older server's answer, without the newer fields, draws without their lines", async () => {
    const old = register();
    delete (old.expected[0] as Record<string, unknown>).yearlyDataOpen;
    await mountStaff(<ApprovalsScreen />, "IQAC", { [REGISTER]: () => json(old), [POINTS]: () => json({ items: [point("one")], canWrite: true }) }, { me: atCollege("IQAC") });
    await fireEvent.press(await screen.findByRole("radio", { name: "Session" }));
    expect(await screen.findByText("Session 2026-27")).toBeTruthy();
    expect(screen.queryByText(/data every year/)).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Open points" }));
    expect(await screen.findByText(/ZZ one says/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Show / })).toBeNull();
  });

  it("a kind this phone does not know yet shows its code, not a dictionary key", async () => {
    await mountStaff(<ApprovalsScreen />, "ADMIN", { [REGISTER]: () => json(register({ running: [standing({ kind: "ZZ_NEW" })] })) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("ZZ_NEW")).toBeTruthy();
  });

  it("the open points: who answers, how far the reply is, and the rest a page at a time", async () => {
    mockRouter.params = { show: "points" };
    const pages: Record<string, unknown> = {
      1: { items: [point("one", { reply: "ZZ two hundred were bought", replyFileId: "zz-bill.pdf" }), point("two", { ownerMembershipId: null, ownerName: null, dueOn: "2026-12-22", daysLeft: -1 })], canWrite: true, total: 3, page: 1, pageSize: 2 },
      2: { items: [point("three", { sentOn: "2026-12-20", reply: "ZZ done", kind: "SHOW_CAUSE", attempt: 2, dueOn: null, daysLeft: null, parent: { of: "VISIT", id: "v1", label: "ZZ NBA visit", href: null } })], canWrite: true, total: 3, page: 2, pageSize: 2 },
    };
    const { calls } = await mountStaff(<ApprovalsScreen />, "ADMIN", { [REGISTER]: () => json(register()), [POINTS]: ({ url }) => json(pages[url.searchParams.get("page") ?? "1"]) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText(/ZZ one says/)).toBeTruthy();
    expect(screen.getByText(/ZZ Lata answers/)).toBeTruthy();
    expect(screen.getByText("ZZ two hundred were bought")).toBeTruthy();
    expect(screen.getByText("Reply written, not sent")).toBeTruthy();
    expect(screen.getByText("1 day late")).toBeTruthy();
    expect(screen.getByText(/Nobody is named/)).toBeTruthy();
    expect(screen.getByText("No reply yet")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Show 1 more" }));
    expect(await screen.findByText(/ZZ three says/)).toBeTruthy();
    expect(screen.getByText("Sent 20/12/2026")).toBeTruthy();
    expect(screen.getByText("Attempt 2")).toBeTruthy();
    expect(screen.getByText(/No last day/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Show / })).toBeNull();
    expect(calls().filter((c) => c.line.includes("/points")).map((c) => c.line)).toEqual([`${POINTS}?page=1`, `${POINTS}?page=2`]);
    // A letter opens from its point; a visit has no screen here.
    expect(screen.getAllByRole("button", { name: "Open the letter: AICTE · ZZ/letter/1" }).length).toBe(2);
    expect(screen.queryByRole("button", { name: "Open the letter: ZZ NBA visit" })).toBeNull();
  });

  it("says when nothing runs out, when no point is open, and shows a refusal", async () => {
    await mountStaff(<ApprovalsScreen />, "ADMIN", { [REGISTER]: () => json(register({ running: [] })), [POINTS]: () => json({ items: [], canWrite: true, total: 0, page: 1, pageSize: 50 }) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("No paper on file has a last day.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Open points" }));
    expect(await screen.findByText("No open point")).toBeTruthy();
    await mountStaff(<ApprovalsScreen />, "ADMIN", { [REGISTER]: refused("ZZ not here", 404) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("ZZ not here")).toBeTruthy();
  });
});

const letter = (over: Record<string, unknown> = {}) => ({
  id: "czzletter00000000000000003", kind: "COUNCIL_YEARLY", body: "AICTE", purpose: "YEARLY", state: "GRANTED", title: "", applicationNumber: null, appliedOn: null, letterNumber: "ZZ/letter/1", letterDate: "2026-04-28", fromSession: 2026, toSession: 2028, validUntil: "2029-07-31", daysLeft: 951,
  fileId: "zz-letter.pdf", note: "", withdrawnReason: null, seats: [{ programmeId: "p1", code: "ZZCE", name: "ZZ Civil", seats: 60 }], openPoints: 1, ...over,
});

describe("one letter on the phone", () => {
  it("gives its facts, opens its paper, and lists its own open points", async () => {
    mockRouter.params = { approvalId: "czzletter00000000000000003" };
    const { calls } = await mountStaff(<LetterScreen />, "PRINCIPAL", { "GET /api/v1/approvals/czzletter00000000000000003": () => json(letter()), [POINTS]: () => json({ items: [point("one")], canWrite: false, total: 1, page: 1, pageSize: 50 }) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("ZZ/letter/1")).toBeTruthy();
    expect(screen.getByText("Granted")).toBeTruthy();
    expect(screen.getByText("Sessions 2026-27 to 2028-29")).toBeTruthy();
    expect(screen.getByText("ZZCE: 60")).toBeTruthy();
    expect(screen.getByText("31/07/2029 · 951 days left")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open the paper" }));
    expect(openFile).toHaveBeenCalledWith("zz-letter.pdf", expect.any(String));
    expect(await screen.findByText(/ZZ one says/)).toBeTruthy();
    expect(calls().map((c) => c.line)).toContain(`${POINTS}?page=1&approvalId=czzletter00000000000000003`);
    // The letter is already open.
    expect(screen.queryByRole("button", { name: /^Open the letter/ })).toBeNull();
  });

  it("a withdrawn entry with no paper says both; the points are not asked for where there are none", async () => {
    mockRouter.params = { approvalId: "czzletter00000000000000003" };
    const { calls } = await mountStaff(<LetterScreen />, "ADMIN", { "GET /api/v1/approvals/czzletter00000000000000003": () => json(letter({ state: "WITHDRAWN", withdrawnReason: "ZZ typed twice", fileId: null, openPoints: 0 })) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("ZZ typed twice")).toBeTruthy();
    expect(screen.getByText("Withdrawn")).toBeTruthy();
    expect(screen.getByText("No paper attached")).toBeTruthy();
    expect(calls().some((c) => c.line.includes("/points"))).toBe(false);
  });
});

describe("the points I answer", () => {
  it("a driver reads the words and the last day, opens the letter, and replies with a file of their own", async () => {
    let now = mine("one");
    const { calls } = await mountStaff(<MyPointsScreen />, "DRIVER", { [MINE]: () => json({ items: [now] }), [replyTo("one")]: () => json((now = mine("one", { reply: "ZZ the bus was passed in May", replyFileId: "zz-fresh.jpg" }))) }, { me: atCollege("DRIVER") });
    expect(await screen.findByText(/ZZ one says/)).toBeTruthy();
    expect(screen.getByText(/Last day 26\/12\/2026/)).toBeTruthy();
    expect(screen.getByText("3 days left")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open the letter: AICTE · ZZ/letter/1" }));
    expect(openFile).toHaveBeenCalledWith("zz-letter.pdf", expect.any(String));
    const save = () => screen.getByRole("button", { name: "Save my reply" });
    expect(save()).toBeDisabled();
    mockPick.mockResolvedValue({ fileId: "zz-fresh.jpg", mime: "image/jpeg", size: 9, name: "ZZ permit.jpg" });
    await fireEvent.press(screen.getByRole("button", { name: "Attach: Paper with your reply" }));
    // A picture or a PDF, through the phone's own picker, which asks for no permission.
    expect(mockPick).toHaveBeenCalledWith("document", expect.any(String));
    expect(await screen.findByText("ZZ permit.jpg")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Your reply"), "ZZ the bus was passed in May");
    await fireEvent.press(save());
    await waitFor(() => expect(calls().find((c) => c.line === replyTo("one"))?.body).toEqual({ reply: "ZZ the bus was passed in May", lastReply: "", replyFileId: "zz-fresh.jpg" }));
    expect(await screen.findByText("Reply saved. The office sends it.")).toBeTruthy();
    // The paper is on file now, and the next save leaves it there.
    expect(await screen.findByRole("button", { name: "Open the paper" })).toBeTruthy();
    expect(screen.queryByText("ZZ permit.jpg")).toBeNull();
    await fireEvent.press(save());
    await waitFor(() => expect(calls().filter((c) => c.line === replyTo("one"))[1]?.body).toEqual({ reply: "ZZ the bus was passed in May", lastReply: "ZZ the bus was passed in May" }));
  });

  it("the answer lost on the way: the same words and the same upload go again, and nothing is typed twice", async () => {
    let tries = 0;
    const { calls } = await mountStaff(<MyPointsScreen />, "WARDEN", { [MINE]: () => json({ items: [mine("one")] }), [replyTo("one")]: (r) => (tries++ === 0 ? offline(r) : json(mine("one", { reply: "ZZ two wardens", replyFileId: "zz-a.pdf" }))) }, { me: atCollege("WARDEN") });
    mockPick.mockResolvedValue({ fileId: "zz-a.pdf", mime: "application/pdf", size: 9, name: "ZZ a.pdf" });
    await fireEvent.press(await screen.findByRole("button", { name: "Attach: Paper with your reply" }));
    await screen.findByText("ZZ a.pdf");
    await fireEvent.changeText(screen.getByLabelText("Your reply"), "ZZ two wardens");
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    await waitFor(() => expect(tries).toBe(1));
    expect(screen.getByDisplayValue("ZZ two wardens")).toBeTruthy();
    expect(screen.getByText("ZZ a.pdf")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save my reply" })).toBeEnabled());
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    await screen.findByText("Reply saved. The office sends it.");
    const sent = calls().filter((c) => c.line === replyTo("one")).map((c) => c.body);
    expect(sent).toEqual([{ reply: "ZZ two wardens", lastReply: "", replyFileId: "zz-a.pdf" }, { reply: "ZZ two wardens", lastReply: "", replyFileId: "zz-a.pdf" }]);
    expect(mockPick).toHaveBeenCalledTimes(1);
  });

  it("pressed twice, one reply goes, and words typed while it is on its way stay", async () => {
    const hold = gated();
    const { calls } = await mountStaff(<MyPointsScreen />, "FACULTY", { [MINE]: () => json({ items: [mine("one")] }), [replyTo("one")]: hold.answer }, { me: atCollege("FACULTY") });
    await fireEvent.changeText(await screen.findByLabelText("Your reply"), "ZZ once");
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    await fireEvent.changeText(screen.getByLabelText("Your reply"), "ZZ once and more");
    await act(async () => hold.open(() => json(mine("one", { reply: "ZZ once" }))));
    await screen.findByText("Reply saved. The office sends it.");
    expect(calls().filter((c) => c.line === replyTo("one")).length).toBe(1);
    expect(screen.getByDisplayValue("ZZ once and more")).toBeTruthy();
    expect(screen.queryByText("This reply was changed elsewhere. These are the words on file now.")).toBeNull();
  });

  it("changed elsewhere since it was opened: the words on file are shown beside mine, and only then may mine take their place", async () => {
    let stored = "ZZ first words";
    const { calls } = await mountStaff(<MyPointsScreen />, "HOD", {
      [MINE]: () => json({ items: [mine("one", { reply: stored })] }),
      [replyTo("one")]: ({ init }) => {
        const body = JSON.parse(String(init.body)) as { reply: string; lastReply: string };
        if (body.lastReply !== stored) return json({ error: "ZZ changed meanwhile", code: "CONFLICT" }, 409);
        return json(mine("one", { reply: (stored = body.reply) }));
      },
    }, { me: atCollege("HOD") });
    await fireEvent.changeText(await screen.findByDisplayValue("ZZ first words"), "ZZ my longer words");
    stored = "ZZ words from the web";
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    expect(await screen.findByText("ZZ changed meanwhile")).toBeTruthy();
    expect(await screen.findByText("ZZ words from the web")).toBeTruthy();
    expect(screen.getByText("This reply was changed elsewhere. These are the words on file now.")).toBeTruthy();
    expect(screen.getByDisplayValue("ZZ my longer words")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    await screen.findByText("Reply saved. The office sends it.");
    expect(calls().filter((c) => c.line === replyTo("one")).map((c) => (c.body as { lastReply: string }).lastReply)).toEqual(["ZZ first words", "ZZ words from the web"]);
    expect(screen.queryByText("ZZ words from the web")).toBeNull();
  });

  it("the paper on file can be taken off, and a paper just chosen dropped before it is sent", async () => {
    const { calls } = await mountStaff(<MyPointsScreen />, "LIBRARIAN", { [MINE]: () => json({ items: [mine("one", { reply: "ZZ words", replyFileId: "zz-old.pdf" })] }), [replyTo("one")]: () => json(mine("one", { reply: "ZZ words" })) }, { me: atCollege("LIBRARIAN") });
    mockPick.mockResolvedValue({ fileId: "zz-b.pdf", mime: "application/pdf", size: 9, name: "ZZ b.pdf" });
    await fireEvent.press(await screen.findByRole("button", { name: "Attach: Paper with your reply" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Remove ZZ b.pdf" }));
    expect(screen.queryByText("ZZ b.pdf")).toBeNull();
    await fireEvent.press(screen.getByRole("switch", { name: "Take the paper off my reply" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    await waitFor(() => expect(calls().find((c) => c.line === replyTo("one"))?.body).toEqual({ reply: "ZZ words", lastReply: "ZZ words", replyFileId: null }));
  });

  it("the reply saved is said under the button pressed, not above the cards", async () => {
    await mountStaff(<MyPointsScreen />, "FACULTY", { [MINE]: () => json({ items: [mine("one"), mine("two")] }), [replyTo("two")]: () => json(mine("two", { reply: "ZZ last words" })) }, { me: atCollege("FACULTY") });
    await fireEvent.changeText((await screen.findAllByLabelText("Your reply"))[1]!, "ZZ last words");
    await fireEvent.press(screen.getAllByRole("button", { name: "Save my reply" })[1]!);
    await screen.findByText("Reply saved. The office sends it.");
    const drawn = screen.getAllByText(/^(Save my reply|Reply saved\. The office sends it\.)$/).map((e) => e.props.children);
    expect(drawn).toEqual(["Save my reply", "Save my reply", "Reply saved. The office sends it."]);
  });

  it("a notice opened from the bell shows the point, also on a screen visited before", async () => {
    let named = false;
    const bell = { items: [{ id: "n1", kind: "SYSTEM", title: "ZZ a point for you", body: "", url: "/staff/points", read: true, createdAt: "2026-12-23T09:00:00.000Z" }], nextCursor: null, unreadCount: 0, totalCount: 1 };
    // The tabs keep a visited screen mounted, so both stand here at once.
    await mountStaff(<><MyPointsScreen /><NotificationsRoute /></>, "DRIVER", { [MINE]: () => json({ items: named ? [mine("one")] : [] }), "GET /api/v1/shared/notifications": () => json(bell) }, { me: atCollege("DRIVER") });
    expect(await screen.findByText("Nothing for you to answer")).toBeTruthy();
    named = true;
    await fireEvent.press(await screen.findByRole("button", { name: /ZZ a point for you/ }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/my-points");
    expect(await screen.findByText(/ZZ one says/)).toBeTruthy();
  });

  it("a file the server refuses says why, and the reply waits", async () => {
    await mountStaff(<MyPointsScreen />, "TPO", { [MINE]: () => json({ items: [mine("one")] }) }, { me: atCollege("TPO") });
    mockPick.mockRejectedValue(new Error("ZZ that file is too big"));
    await fireEvent.press(await screen.findByRole("button", { name: "Attach: Paper with your reply" }));
    expect(await screen.findByText("ZZ that file is too big")).toBeTruthy();
  });

  it("a point taken from me while I wrote goes, and the refusal stays on the page", async () => {
    let gone = false;
    await mountStaff(<MyPointsScreen />, "ACCOUNTS", { [MINE]: () => json({ items: gone ? [] : [mine("one")] }), [replyTo("one")]: () => ((gone = true), json({ error: "ZZ no such entry", code: "NOT_FOUND" }, 404)) }, { me: atCollege("ACCOUNTS") });
    await fireEvent.changeText(await screen.findByLabelText("Your reply"), "ZZ late words");
    await fireEvent.press(screen.getByRole("button", { name: "Save my reply" }));
    expect(await screen.findByText("Nothing for you to answer")).toBeTruthy();
    expect(screen.getByText("ZZ no such entry")).toBeTruthy();
  });

  it("once the office has sent it the reply is read only; a letter not on file is said", async () => {
    await mountStaff(<MyPointsScreen />, "EXAM_CONTROLLER", { [MINE]: () => json({ items: [mine("one", { reply: "ZZ sent words", sentOn: "2026-12-20", canReply: false, letter: { ...mine("one").letter, fileId: null } })] }) }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("ZZ sent words")).toBeTruthy();
    expect(screen.getByText("The office sent this reply on 20/12/2026. It can no longer be changed.")).toBeTruthy();
    expect(screen.getByText("The letter itself is not on file. Ask the office for it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save my reply" })).toBeNull();
    expect(screen.queryByLabelText("Your reply")).toBeNull();
  });
});

describe("the dates in my name (29 December 2026)", () => {
  const DATES = "GET /api/v1/my-dates";
  const DONE = "POST /api/v1/my-dates/d1/done";
  const date = (over: Record<string, unknown> = {}) => ({ id: "d1", title: "ZZ fire drill report", body: "FIRE_SERVICE", dueOn: "2027-01-14", daysLeft: 7, note: "ZZ bring the register", doneOn: null, ...over });

  it("stand below the points, with their day, and a press marks one done and opens it again", async () => {
    let now = date();
    const { calls } = await mountStaff(<MyPointsScreen />, "WARDEN", { [MINE]: () => json({ items: [] }), [DATES]: () => json({ items: [now] }), [DONE]: ({ init }) => json({ items: [(now = date({ doneOn: (JSON.parse(String(init.body)) as { done: boolean }).done ? "2027-01-07" : null }))] }) }, { me: atCollege("WARDEN") });
    expect(await screen.findByText("Dates in my name")).toBeTruthy();
    expect(screen.getByText(/^By 14\/01\/2027 · /)).toBeTruthy();
    expect(screen.getByText("7 days left")).toBeTruthy();
    expect(screen.getByText("ZZ bring the register")).toBeTruthy();
    expect(screen.queryByText("Nothing for you to answer")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Mark done: ZZ fire drill report" }));
    expect(await screen.findByText("Done on 07/01/2027")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open again: ZZ fire drill report" }));
    expect(await screen.findByText("7 days left")).toBeTruthy();
    expect(calls().filter((c) => c.line === DONE).map((c) => c.body)).toEqual([{ done: true }, { done: false }]);
  });

  it("a refusal is said under the date, which stays as it was", async () => {
    await mountStaff(<MyPointsScreen />, "DRIVER", { [MINE]: () => json({ items: [] }), [DATES]: () => json({ items: [date()] }), [DONE]: refused("ZZ not now", 403) }, { me: atCollege("DRIVER") });
    await fireEvent.press(await screen.findByRole("button", { name: "Mark done: ZZ fire drill report" }));
    expect(await screen.findByText("ZZ not now")).toBeTruthy();
    expect(screen.getByText("7 days left")).toBeTruthy();
  });

  it("the register says whether the college may offer a degree with apprenticeship", async () => {
    await mountStaff(<ApprovalsScreen />, "ADMIN", { [REGISTER]: () => json(register({ apprenticeship: { may: true, text: "ZZ the college may offer them" } })) }, { me: atCollege("ADMIN") });
    expect(await screen.findByText("Degrees with apprenticeship")).toBeTruthy();
    expect(screen.getByText("ZZ the college may offer them")).toBeTruthy();
  });
});

describe("the goals and the audit findings in my name (29 December 2026)", () => {
  const ACTIONS = "GET /api/v1/my-actions";
  const REPORT = "POST /api/v1/my-actions/a1/report";
  const action = (over: Record<string, unknown> = {}) => ({ id: "a1", source: "AUDIT", of: "ZZ academic audit", title: "ZZ no course files", targets: null, dueOn: "2027-01-14", daysLeft: 7, action: "", fileId: null, closedOn: null, ...over });

  it("stand below the dates with the audit they come from, and what was done is sent against the words that were read", async () => {
    let now = action();
    const { calls } = await mountStaff(<MyPointsScreen />, "WARDEN", { [MINE]: () => json({ items: [] }), "GET /api/v1/my-dates": () => json({ items: [] }), [ACTIONS]: () => json({ items: [now, action({ id: "a2", source: "GOAL", of: null, title: "ZZ more placed", dueOn: null, daysLeft: null, action: "ZZ done", closedOn: "2027-01-02", targets: { unit: "%", start: { year: 2025, value: 42 }, years: [{ year: 2026, target: 50, reached: null }] } })] }), [REPORT]: ({ init }) => json({ items: [(now = action({ action: (JSON.parse(String(init.body)) as { action: string }).action }))] }) }, { me: atCollege("WARDEN") });
    expect(await screen.findByText("Goals and audit findings in my name")).toBeTruthy();
    expect(screen.getByText("Found by: ZZ academic audit · By 14/01/2027")).toBeTruthy();
    expect(screen.getByText("Closed on 02/01/2027")).toBeTruthy();
    expect(screen.getByText("2026-27: Target 50 %, what was reached is not recorded")).toBeTruthy();
    expect(screen.queryByText("Nothing for you to answer")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("What was done: ZZ no course files"), "ZZ files made");
    await fireEvent.press(screen.getByRole("button", { name: "Save what was done: ZZ no course files" }));
    expect(await screen.findByText("What was done is saved")).toBeTruthy();
    expect(calls().filter((c) => c.line === REPORT).map((c) => c.body)).toEqual([{ action: "ZZ files made", lastAction: "" }]);
  });

  it("a refusal is said at the box, and what was typed stays", async () => {
    await mountStaff(<MyPointsScreen />, "DRIVER", { [MINE]: () => json({ items: [] }), "GET /api/v1/my-dates": () => json({ items: [] }), [ACTIONS]: () => json({ items: [action()] }), [REPORT]: refused("ZZ closed by the desk", 409) }, { me: atCollege("DRIVER") });
    await fireEvent.changeText(await screen.findByLabelText("What was done: ZZ no course files"), "ZZ files made");
    await fireEvent.press(screen.getByRole("button", { name: "Save what was done: ZZ no course files" }));
    expect(await screen.findByText("ZZ closed by the desk")).toBeTruthy();
    expect(screen.getByLabelText("What was done: ZZ no course files").props.value).toBe("ZZ files made");
  });
});

describe("the way there", () => {
  it("every staff role has My points under Me at a college, none at a school; the register is the three desks' alone", () => {
    for (const role of Object.keys(MENU) as RoleCode[]) {
      const at = (modules: string[]) => menuFor(role, modules).flatMap((g) => g.items.map((i) => [g.group, i.screen]));
      const points = at(["ACADEMICS"]).filter(([, s]) => s === "/(app)/my-points");
      expect({ role, points }).toEqual({ role, points: STAFF.includes(role) ? [["me", "/(app)/my-points"]] : [] });
      const desk = at(["ACADEMICS"]).some(([, s]) => s === "/(app)/approvals");
      expect({ role, desk }).toEqual({ role, desk: ["ADMIN", "PRINCIPAL", "IQAC"].includes(role) });
      expect(at([]).some(([, s]) => s === "/(app)/my-points" || s === "/(app)/approvals")).toBe(false);
    }
    expect(HIDDEN_SCREENS).toEqual(expect.arrayContaining(["approvals", "approval", "my-points"]));
  });

  it("the notices' links open the screens, and what the phone does not do opens the web", () => {
    expect(screenFor("/staff/points")).toEqual({ pathname: "/(app)/my-points" });
    expect(screenFor("/admin/approvals")).toEqual({ pathname: "/(app)/approvals" });
    expect(screenFor("/admin/approvals/points")).toEqual({ pathname: "/(app)/approvals", params: { show: "points" } });
    expect(screenFor("/admin/approvals/points?approvalId=czz1")).toEqual({ pathname: "/(app)/approval", params: { approvalId: "czz1" } });
    expect(screenFor("/admin/approvals/czz1")).toEqual({ pathname: "/(app)/approval", params: { approvalId: "czz1" } });
    for (const web of ["/admin/approvals/new", "/admin/approvals/aicte", "/admin/approvals/points/czz1"]) expect(screenFor(web)).toBeNull();
    expect(webPageFor("/approvals", "/iqac")).toBe("/admin/approvals");
    expect(webPageFor("/my-points", "/driver")).toBe("/staff/points");
  });
});
