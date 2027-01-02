/**
 * The web register (src/app/(app)/teacher/attendance/register.tsx), testing analysis of 13 November 2026:
 *
 *   TA-216 — "Mark all present" was posted 0.7 s after the press while its Undo stayed five seconds, so an Undo after
 *            the save restored the screen and left the class marked present on the server.
 *   TA-217 — a refused save (401, 403, 422) took its batch out of the waiting marks before posting and never put it
 *            back, so Retry sent nothing and the next accepted save read "Saved" with the refused marks never stored.
 *   TA-230 — a pressed mark button drew white on the dark theme's pale status colours.
 *   TA-233 — "{n} not marked" and "{n} student(s)" were English literals the i18n gate could not see.
 *
 * WHAT RUNS HERE IS THE REAL COMPONENT inside the real ToastProvider (whose Undo and expiry are what TA-216 is about),
 * drawn by this app's react-dom in jsdom (tests/ta-web-shell-ui-dom.ts). The network is a stand-in fetch; the outbox
 * and the live stream are stood in for, as jsdom has neither a store nor a stream. No dictionary is loaded, so `t` answers
 * with the key, which is what the buttons are found by.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { enqueue } from "@/lib/offline-queue";
import { sendUnsent } from "@/lib/unsent";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

const HERE = dirname(fileURLToPath(import.meta.url));
let minted = 0;
vi.mock("@/lib/offline-queue", () => ({
  enqueue: vi.fn(async () => "queued-id"),
  countQueued: vi.fn(async () => 0),
  newClientId: () => `zz-cid-${++minted}`,
}));
/** What the register does on a live event. */
let live: (event: object) => void = () => undefined;
vi.mock("@/lib/use-events", () => ({ useEvents: (on: typeof live) => void (live = on) }));

type Posted = { classId: string; dateKey: string; marks: { studentMembershipId: string; status: string; clientId: string; markedAt: string }[] };

let dom: Dom;
let Register: (typeof import("@/app/(app)/teacher/attendance/register"))["Register"];
let ToastProvider: (typeof import("@/components/ui/toast"))["ToastProvider"];
const answers: Response[] = [];
const network = vi.fn(async (input: unknown, init?: RequestInit) => {
  void input;
  void init;
  return answers.shift() ?? new Response(JSON.stringify({ applied: 0, rejected: [] }), { status: 200 });
});
const posts = () => network.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(String(init!.body)) as Posted);

const ROSTER = ["zz-a", "zz-b", "zz-c"].map((id, i) => ({ membershipId: id, name: `ZZ Pupil ${i + 1}`, fullName: `ZZ Pupil ${i + 1}`, avatarKey: null, status: null, note: null }));

beforeAll(async () => {
  dom = await setUpDom("http://localhost:3000/teacher/attendance?classId=zz-class");
  vi.stubGlobal("fetch", network);
  ({ Register } = await import("@/app/(app)/teacher/attendance/register"));
  ({ ToastProvider } = await import("@/components/ui/toast"));
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  // Its calls, and any answer that a case left unasked.
  network.mockReset();
  answers.length = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const { React } = dom;
  await dom.mount(
    React.createElement(ToastProvider, null, React.createElement(Register, { classId: "zz-class", className: "ZZ 6A", dateKey: "2026-11-14", dateLabel: "14 Nov", initialRoster: ROSTER })),
  );
});

afterEach(async () => {
  await dom.unmountAll();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const doc = () => dom.window.document;
const button = (text: string) => [...doc().querySelectorAll("button")].find((b) => b.textContent?.includes(text)) ?? null;
const row = (id: string) => doc().querySelector(`[data-testid="register-row"][data-membership-id="${id}"]`);
const pass = (ms: number) => dom.act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The next save's answer, given when the case says so. */
const later = () => {
  let give: (response: Response) => void = () => undefined;
  network.mockImplementationOnce(() => new Promise((resolve) => (give = resolve)));
  return (body: object, status: number) => dom.act(async () => give(new Response(JSON.stringify(body), { status })));
};

describe("TA-216: Mark all present waits for its Undo", () => {
  it("TA-216: Undo pressed 1.5 s after the press takes it back and nothing was ever posted", async () => {
    await dom.click(button("teacher.markAllPresent"));
    expect(row("zz-a")?.getAttribute("data-status")).toBe("PRESENT");
    await pass(1500);
    expect(posts(), "the class was posted present while its Undo was still on the screen").toEqual([]);
    await dom.click(button("ui.undo"));
    expect(row("zz-a")?.getAttribute("data-status")).toBe("");
    await pass(20_000);
    expect(posts()).toEqual([]);
  });

  it("TA-216: once the toast goes without Undo the whole class is posted present, once", async () => {
    await dom.click(button("teacher.markAllPresent"));
    await pass(11_000);
    const sent = posts();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.marks.map((m) => [m.studentMembershipId, m.status])).toEqual([
      ["zz-a", "PRESENT"],
      ["zz-b", "PRESENT"],
      ["zz-c", "PRESENT"],
    ]);
  });

  it("TA-216: a pupil marked by hand while the Undo is up keeps the hand mark, and Undo leaves it alone", async () => {
    await dom.click(button("teacher.markAllPresent"));
    await dom.click(row("zz-b")!.querySelector('[data-testid="register-mark-ABSENT"]'));
    await pass(800);
    expect(posts().flatMap((p) => p.marks.map((m) => [m.studentMembershipId, m.status]))).toEqual([["zz-b", "ABSENT"]]);
    await dom.click(button("ui.undo"));
    expect(row("zz-a")?.getAttribute("data-status")).toBe("");
    expect(row("zz-b")?.getAttribute("data-status")).toBe("ABSENT");
    await pass(20_000);
    expect(posts()).toHaveLength(1);
  });

  it("TA-216: the page being hidden sends the held marks at once", async () => {
    await dom.click(button("teacher.markAllPresent"));
    await dom.act(() => {
      dom.window.dispatchEvent(new dom.window.Event("pagehide"));
    });
    await pass(10);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.marks).toHaveLength(3);
  });
});

describe("before the app itself loads the page again (src/lib/unsent.ts)", () => {
  /** Undefined where the page holds nothing. */
  const send = async () => {
    const all: (boolean | undefined)[] = [];
    await dom.act(async () => void all.push(await sendUnsent()));
    return all[0];
  };
  const absent = () => dom.click(row("zz-a")!.querySelector('[data-testid="register-mark-ABSENT"]'));

  it("a mark not yet saved and a class held behind its Undo go at once, together, and their answer is waited for: refused, they wait to be sent again", async () => {
    expect(await send(), "nothing held").toBeUndefined();
    expect(posts()).toHaveLength(0);
    await absent();
    await dom.click(button("teacher.markAllPresent"));
    answers.push(new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 }));
    expect(await send(), "refused").toBe(false);
    expect(button("teacher.retry"), "and that is said").not.toBeNull();
    await pass(1_000);
    expect(posts(), "not sent again by itself").toHaveLength(1);
    expect(await send(), "sent again, and taken").toBe(true);
    expect(posts()[1]!.marks.map((m) => [m.studentMembershipId, m.status])).toEqual([
      ["zz-a", "ABSENT"],
      ["zz-b", "PRESENT"],
      ["zz-c", "PRESENT"],
    ]);
  });

  it("a save already on its way, or its Retry, is waited for, and nothing is sent twice", async () => {
    const heard = vi.fn();
    const ask = async () => {
      void sendUnsent()?.then(heard);
      await pass(5_000);
    };
    const refuse = later();
    await absent();
    await pass(800);
    await ask();
    expect(heard, "answered before the save was").not.toHaveBeenCalled();
    await refuse({ error: "Not allowed." }, 403);
    expect(heard.mock.calls).toEqual([[false]]);
    const take = later();
    await dom.click(button("teacher.retry"));
    await ask();
    expect(heard, "answered before the Retry was").toHaveBeenCalledTimes(1);
    await take({ applied: 1, rejected: [] }, 200);
    expect(heard.mock.calls).toEqual([[false], [true]]);
    expect(posts()).toHaveLength(2);
  });

  it.each([
    ["passed over for a later one", { applied: 0, skipped: 1, rejected: [] }],
    ["for a pupil no longer in the class", { applied: 0, rejected: ["zz-a"] }],
  ])("a mark %s was not taken, and that is said, once", async (_, result) => {
    await absent();
    answers.push(new Response(JSON.stringify(result), { status: 200 }));
    expect(await send()).toBe(false);
    expect(doc().querySelector('[role="region"]')!.textContent!.match(/teacher\.someNotSaved/g)).toHaveLength(1);
    expect(await send()).toBeUndefined();
    expect(posts()).toHaveLength(1);
  });

  it("marks that the server refuses each time hold the page until the word of it is closed; the register's next mark takes them along all the same", async () => {
    const refused = () => answers.push(new Response(JSON.stringify({ error: "That attendance data is not valid." }), { status: 422 }));
    await absent();
    for (let press = 0; press < 3; press++) {
      refused();
      expect(await send()).toBe(false);
    }
    await dom.click(doc().querySelector('[data-testid="toast"] [aria-label="ui.dismissNotification"]'));
    expect(await send(), "given up").toBeUndefined();
    await dom.click(row("zz-c")!.querySelector('[data-testid="register-mark-LATE"]'));
    expect(await send()).toBe(true);
    expect(posts()).toHaveLength(4);
    expect(posts()[3]!.marks.map((m) => m.studentMembershipId).sort()).toEqual(["zz-a", "zz-c"]);
  });

  it("each save outlives the page (keepalive), as the marks made last are sent while it goes; not one of more than 64 KB, which a browser refuses so", async () => {
    const leave = () => dom.act(() => void dom.window.dispatchEvent(new dom.window.Event("pagehide")));
    await absent();
    await pass(800);
    await absent();
    await leave();
    expect(network.mock.calls.map(([, init]) => init?.keepalive)).toEqual([true, true]);

    await dom.unmountAll();
    const { createElement } = dom.React;
    const all: [number, boolean | undefined][] = [];
    // Three notes of so many letters, each of three bytes.
    for (const letters of [7_000, 7_250]) {
      const noted = ROSTER.map((pupil) => ({ ...pupil, note: "आ".repeat(letters) }));
      await dom.mount(createElement(ToastProvider, null, createElement(Register, { classId: "zz-class", className: "ZZ 6A", dateKey: "2026-11-14", dateLabel: "14 Nov", initialRoster: noted })));
      await dom.click(button("teacher.markAllPresent"));
      await leave();
      const { body, keepalive } = network.mock.calls.at(-1)![1]!;
      all.push([Math.round(new Blob([body as string]).size / 1_000), keepalive]);
      await dom.unmountAll();
    }
    expect(posts()).toHaveLength(4);
    expect(all, "the size in thousands of bytes, and whether it is sent so").toEqual([
      [63, true],
      [66, false],
    ]);
  });

  const offline = () => vi.spyOn(dom.window.navigator, "onLine", "get").mockReturnValue(false);
  it.each<[string, () => unknown]>([
    ["finds no network", () => network.mockRejectedValueOnce(new TypeError("Failed to fetch"))],
    ["is made where the device says that it has none", offline],
    ["the server fails on", () => answers.push(new Response("oops", { status: 503 }))],
  ])("a mark that %s is kept by the outbox, which counts as taken; where the device cannot keep it either, that is said, and it waits to be sent again", async (_, fails) => {
    vi.mocked(enqueue).mockClear();
    fails();
    await absent();
    expect(await send()).toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await send(), "held no more").toBeUndefined();

    vi.mocked(enqueue).mockRejectedValueOnce(new Error("no room left on the device"));
    fails();
    await absent();
    expect(await send()).toBe(false);
    expect(button("teacher.retry")).not.toBeNull();
    offline().mockRestore();
    expect(doc().querySelector('[data-testid="register-sync"]')?.getAttribute("data-state")).toBe("error");
    expect(await send(), "sent again, and taken").toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(2);
    // As it was made, under a key of its own: with the first one's, a server that had stored it would answer that it passed it over.
    const [again] = posts().at(-1)!.marks;
    const [first] = (JSON.parse(vi.mocked(enqueue).mock.calls.at(-1)![0].body) as Posted).marks;
    expect(again).toEqual({ ...first, clientId: expect.not.stringMatching(`^${first!.clientId}$`) });
    expect([again!.studentMembershipId, again!.status]).toEqual(["zz-a", "ABSENT"]);
  });

  it("a class held behind its Undo goes though its register has been closed for another page of the app, where the toast still stands", async () => {
    await dom.unmountAll();
    const { createElement } = dom.React;
    const { root } = await dom.mount(
      createElement(ToastProvider, null, createElement(Register, { classId: "zz-class", className: "ZZ 6A", dateKey: "2026-11-14", dateLabel: "14 Nov", initialRoster: ROSTER })),
    );
    await dom.click(button("teacher.markAllPresent"));
    await dom.act(() => root.render(createElement(ToastProvider, null)));
    expect([row("zz-a"), button("ui.undo") !== null]).toEqual([null, true]);
    const refusals = () => (doc().querySelector('[role="region"]')!.textContent!.match(/teacher\.didNotSave/g) ?? []).length;
    for (const times of [1, 2]) {
      answers.push(new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 }));
      expect(await send(), "refused").toBe(false);
      expect([posts().length, refusals()]).toEqual([times, 1]);
    }
    expect(await send(), "sent again, and taken").toBe(true);
    expect(posts().map((post) => post.marks.length)).toEqual([3, 3, 3]);
    expect(refusals()).toBe(0);
    await pass(20_000);
    expect(await send()).toBeUndefined();
    expect(posts()).toHaveLength(3);
  });

  it("marks refused after their register was closed are known for as long as the word of it stands: closed, nothing is held", async () => {
    const { createElement } = dom.React;
    await dom.unmountAll();
    const { root } = await dom.mount(
      createElement(ToastProvider, null, createElement(Register, { classId: "zz-class", className: "ZZ 6A", dateKey: "2026-11-14", dateLabel: "14 Nov", initialRoster: ROSTER })),
    );
    const refuse = later();
    await absent();
    await pass(800);
    await dom.act(() => root.render(createElement(ToastProvider, null)));
    await refuse({ error: "Not allowed." }, 403);
    answers.push(new Response(JSON.stringify({ error: "Not allowed." }), { status: 403 }));
    expect(await send(), "refused again").toBe(false);
    await dom.click(doc().querySelector('[data-testid="toast"] [aria-label="ui.dismissNotification"]'));
    expect(await send()).toBeUndefined();
    expect(posts()).toHaveLength(2);
  });
});

describe("TA-217: a refused save waits to be sent again", () => {
  it("TA-217: Retry after a 401 sends the refused marks", async () => {
    answers.push(new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 }));
    await dom.click(row("zz-a")!.querySelector('[data-testid="register-mark-PRESENT"]'));
    await dom.click(row("zz-b")!.querySelector('[data-testid="register-mark-ABSENT"]'));
    await pass(800);
    expect(posts()).toHaveLength(1);
    expect(doc().querySelector('[data-testid="register-sync"]')?.getAttribute("data-state")).toBe("error");
    await dom.click(button("teacher.retry"));
    await pass(10);
    const sent = posts();
    expect(sent, "Retry posted nothing").toHaveLength(2);
    expect(sent[1]!.marks.map((m) => [m.studentMembershipId, m.status])).toEqual([
      ["zz-a", "PRESENT"],
      ["zz-b", "ABSENT"],
    ]);
    const made = (post: Posted) => post.marks.map((m) => m.markedAt);
    expect(made(sent[1]!), "with the time each was made, not that of its refusal").toEqual(made(sent[0]!));
  });

  it("TA-217: the next mark after a refusal carries the refused ones with it, so Saved is true when it says so", async () => {
    answers.push(new Response(JSON.stringify({ error: "Not allowed." }), { status: 403 }));
    await dom.click(row("zz-a")!.querySelector('[data-testid="register-mark-PRESENT"]'));
    await pass(800);
    await dom.click(row("zz-c")!.querySelector('[data-testid="register-mark-LATE"]'));
    await pass(800);
    const sent = posts();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.marks.map((m) => m.studentMembershipId).sort()).toEqual(["zz-a", "zz-c"]);
    expect(doc().querySelector('[data-testid="register-sync"]')?.getAttribute("data-state")).toBe("saved");
    expect(button("teacher.retry"), "the word of the refusal gone with it").toBeNull();
  });

  it("a mark sent again is still this tab's own: its live event has the register read nothing, where another's has it read", async () => {
    answers.push(new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 }));
    await dom.click(row("zz-a")!.querySelector('[data-testid="register-mark-ABSENT"]'));
    await pass(800);
    await dom.click(button("teacher.retry"));
    await pass(10);
    const readsAfter = async (clientIds: string[]) => {
      await dom.act(async () => live({ type: "attendance.updated", classId: "zz-class", dateKey: "2026-11-14", clientIds }));
      return network.mock.calls.length - posts().length;
    };
    expect(await readsAfter(posts()[1]!.marks.map((m) => m.clientId))).toBe(0);
    expect(await readsAfter(["zz-of-another-tab"])).toBe(1);
  });

  it.each([
    ["still waits for its timer", 0],
    ["is on its way", 800],
  ])("a pupil marked again, whose first mark is refused after that, keeps the newer mark, which %s: the older never goes after it", async (_, ms) => {
    const refuse = later();
    for (const [status, wait] of [["ABSENT", 800], ["LATE", ms]] as const) {
      await dom.click(row("zz-a")!.querySelector(`[data-testid="register-mark-${status}"]`));
      await pass(wait);
    }
    await refuse({ error: "Not allowed." }, 403);
    await dom.click(button("teacher.retry"));
    await pass(800);
    expect(posts().flatMap((post) => post.marks.map((m) => m.status))).toEqual(["ABSENT", "LATE"]);
  });

  it("two saves on their way and both refused: that is said once, and its Retry sends the marks of both", async () => {
    const refuse = [later(), later()];
    for (const id of ["zz-a", "zz-c"]) {
      await dom.click(row(id)!.querySelector('[data-testid="register-mark-ABSENT"]'));
      await pass(800);
    }
    for (const answer of refuse) await answer({ error: "Not allowed." }, 403);
    expect(doc().querySelectorAll('[data-testid="toast"]')).toHaveLength(1);
    await dom.click(button("teacher.retry"));
    await pass(10);
    expect(posts()[2]!.marks.map((m) => m.studentMembershipId).sort()).toEqual(["zz-a", "zz-c"]);
    expect(doc().querySelectorAll('[data-testid="toast"]')).toHaveLength(0);
  });
});

describe("TA-221: a register drawn for a day that has passed", () => {
  it("TA-221: today's register shown on a later day (a stored copy) stops marking and offers a reload", async () => {
    await dom.unmountAll();
    const { React } = dom;
    // Drawn as today's on 13 November; the device's clock (and the school's day) is 14 November.
    vi.setSystemTime(new Date("2026-11-14T04:00:00Z"));
    await dom.mount(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(Register, { classId: "zz-class", className: "ZZ 6A", dateKey: "2026-11-13", dateLabel: "13 Nov", initialRoster: ROSTER, forToday: true, timezone: "Asia/Kolkata" }),
      ),
    );
    expect(doc().querySelector('[data-testid="register-stale"]')?.textContent).toContain("teacher.registerStale");
    const markButton = row("zz-a")!.querySelector<HTMLButtonElement>('[data-testid="register-mark-PRESENT"]')!;
    expect(markButton.disabled).toBe(true);
    expect(button("teacher.markAllPresent")).toBeNull();
    await dom.click(markButton);
    await pass(800);
    expect(posts()).toEqual([]);
  });

  it("TA-221: the same register on its own day marks as usual", async () => {
    await dom.unmountAll();
    const { React } = dom;
    vi.setSystemTime(new Date("2026-11-13T04:00:00Z"));
    await dom.mount(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(Register, { classId: "zz-class", className: "ZZ 6A", dateKey: "2026-11-13", dateLabel: "13 Nov", initialRoster: ROSTER, forToday: true, timezone: "Asia/Kolkata" }),
      ),
    );
    expect(doc().querySelector('[data-testid="register-stale"]')).toBeNull();
    await dom.click(row("zz-a")!.querySelector('[data-testid="register-mark-PRESENT"]'));
    await pass(800);
    expect(posts()).toHaveLength(1);
  });

  it("TA-221: the page passes whether the register was drawn as today's, and the school's timezone", () => {
    const page = readFileSync(resolve(HERE, "../src/app/(app)/teacher/attendance/page.tsx"), "utf8");
    expect(page).toMatch(/forToday=\{dateKey === today\}/);
    expect(page).toMatch(/timezone=\{school\.timezone\}/);
  });
});

describe("TA-230 and TA-233: what the register draws", () => {
  it("TA-230: a pressed mark draws its letter in the status-fill foreground token, not a fixed white", async () => {
    await dom.click(row("zz-a")!.querySelector('[data-testid="register-mark-PRESENT"]'));
    const pressed = row("zz-a")!.querySelector<HTMLElement>('[data-testid="register-mark-PRESENT"]')!;
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    // jsdom's style object drops a var() colour, so the drawn white is checked absent and the source read for the token.
    expect(pressed.style.color).not.toBe("rgb(255, 255, 255)");
    const source = readFileSync(resolve(HERE, "../src/app/(app)/teacher/attendance/register.tsx"), "utf8");
    expect(source).toMatch(/backgroundColor: `var\(--att-\$\{meta\.token\}\)`,[\s\S]{0,200}color: "var\(--status-fg\)"/);
  });

  it("TA-233: the counts in the summary bar are dictionary keys, not English literals", async () => {
    const bar = doc().querySelector(".sticky")!;
    expect(bar.textContent).not.toMatch(/not marked|students?\b/);
    expect(bar.textContent).toContain("teacher.notMarkedCount");
    expect(bar.textContent).toContain("teacher.studentsCount");
    const source = readFileSync(resolve(HERE, "../src/app/(app)/teacher/attendance/register.tsx"), "utf8");
    expect(source).not.toMatch(/\}\s*not marked/);
    expect(source).not.toMatch(/student\{roster/);
  });
});
