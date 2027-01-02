import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addUnsent, untilAnswered } from "@/lib/unsent";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

/**
 * "A new version of Shalaghar is ready", and its Refresh (src/components/app-runtime.tsx). A browser keeps the old service
 * worker in charge for as long as any page of the app is open, and a page being loaded again counts as open, so a Refresh
 * that only loads the page again brings nothing in. The real AppRuntime, toasts and useEvents, drawn in jsdom; the browser's
 * worker, its live streams, its network and its reload are stood in for. tests/service-worker.test.ts holds that the worker
 * takes over on the message sent here.
 */

/** What Refresh did, in order. */
const done = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/offline-queue", () => ({
  setOutboxOwner: async () => ({ changed: false, dropped: 0 }),
  flushQueue: async () => ({ sent: 0, failed: 0, remaining: 0 }),
  onQueueEvent: () => () => undefined,
}));
vi.mock("@/lib/navigation", () => ({ RouterNudge: () => null, useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));
vi.mock("@/lib/sw-helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sw-helpers")>()),
  reloadApp: () => void done.push(LOADED),
}));

type Worker = EventTarget & { state: string; postMessage: (message: unknown) => void };
type Registration = EventTarget & { installing: Worker | null; waiting: Worker | null };

let dom: Dom;
let browser: { onLine: boolean; userAgent: string; serviceWorker?: unknown };
let container: EventTarget & { controller: object | null };
let registration: Registration;
let draw: () => Promise<void>;
let say: ReturnType<(typeof import("@/components/ui/toast"))["useToast"]>["toast"];
let hold: ReturnType<(typeof import("@/app/root/subscriptions/pending-writes"))["usePendingWrites"]>;
/** How the server answers the page: a status, not at all (0), or no way to it (null), as where a device only says that it is online. */
let health: number | null;
/** What the page holds, each as its sending is answered; what has been sent is held no more. */
let holds: (() => Promise<boolean>)[];

const event = (type: string) => new dom.window.Event(type);
/** A worker the browser is putting in: its state moves on, as the browser says it. */
const worker = (state: string): Worker => Object.assign(new dom.window.EventTarget(), { state, postMessage: (message: unknown) => void done.push(`the waiting worker told ${JSON.stringify(message)}`) });
const moves = (target: Worker, state: string) =>
  dom.act(() => {
    target.state = state;
    if (state === "installed") Object.assign(registration, { installing: null, waiting: target });
    target.dispatchEvent(event("statechange"));
  });
/** A new version found while a page is open. */
const found = (target: Worker) =>
  dom.act(() => {
    registration.installing = target;
    registration.dispatchEvent(event("updatefound"));
  });
const takesOver = () =>
  dom.act(() => {
    registration.waiting = null;
    container.dispatchEvent(event("controllerchange"));
  });
const pass = (ms: number) => dom.act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The notice's Refresh: undefined while no notice stands. */
const refresh = () => [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent === "ui.refresh");
const press = async () => {
  await dom.click(refresh());
  await pass(0);
};
const goes = (onLine: boolean) =>
  dom.act(() => {
    browser.onLine = onLine;
    dom.window.dispatchEvent(event(onLine ? "online" : "offline"));
  });
const ASKED = "the server asked whether it answers";
const SENT = "what the page holds sent";
/** What the page holds sent and taken; the server is asked again after it, as the network may have gone meanwhile. */
const TAKEN = [ASKED, SENT, ASKED];
const said = (words: string) => (dom.window.document.querySelector('[role="region"]')!.textContent ?? "").includes(words);
const OPENED = "a live stream opened";
const CLOSED = "a live stream closed";
const READ = "what it missed read again";
const TOLD = 'the waiting worker told {"type":"SKIP_WAITING"}';
const LOADED = "the page loaded again";

beforeAll(async () => {
  browser = { onLine: true, userAgent: "vitest (update notice)" };
  dom = await setUpDom("http://localhost:3000/teacher/attendance", { navigator: browser });
  const { ToastProvider, useToast } = await import("@/components/ui/toast");
  const { AppRuntime } = await import("@/components/app-runtime");
  const { useEvents } = await import("@/lib/use-events");
  const { usePendingWrites } = await import("@/app/root/subscriptions/pending-writes");
  /** A page that holds two live streams, and what it sends as it goes. */
  const Page = () => {
    const onResume = () => void done.push(READ);
    useEvents(() => undefined, { types: ["attendance.updated"], onResume });
    useEvents(() => undefined, { types: ["grade.updated"], onResume });
    dom.React.useEffect(
      () =>
        addUnsent(() => {
          const send = holds.shift();
          if (send) done.push(SENT);
          return send?.();
        }),
      [],
    );
    return null;
  };
  /** The operator's console, for what it holds and says. */
  const Console = () => {
    const held = usePendingWrites();
    const { toast } = useToast();
    dom.React.useEffect(() => {
      hold = held;
      say = toast;
    });
    return null;
  };
  const { createElement } = dom.React;
  draw = async () => void (await dom.mount(createElement(ToastProvider, null, createElement(AppRuntime, { owner: null }), createElement(Page), createElement(Console))));
});
afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  registration = Object.assign(new dom.window.EventTarget(), { installing: null, waiting: null });
  container = Object.assign(new dom.window.EventTarget(), { controller: {}, register: async () => registration, startMessages: () => undefined });
  Object.assign(browser, { onLine: true, serviceWorker: container });
  done.length = 0;
  health = 200;
  holds = [async () => true];
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    if (address === "/api/zz-door") return new Response("{}", { status: 409 });
    if (address === "/api/health" && init?.cache === "no-store") done.push(ASKED);
    if (health === null) throw new TypeError("Failed to fetch");
    return health === 0 ? new Promise<Response>(() => undefined) : new Response("{}", { status: health });
  });
  vi.stubGlobal("EventSource", undefined);
});
afterEach(async () => {
  await dom.unmountAll();
  vi.useRealTimers();
});

describe("the notice that a new version is ready", () => {
  it("a new version found while the page is open is said once it is installed; Refresh hears that the server answers, sends what the page holds, has the new version take over, and then loads the page again, once, saying meanwhile that it is under way", async () => {
    await draw();
    const next = worker("installing");
    await found(next);
    expect(refresh()).toBeUndefined();
    await moves(next, "installed");
    await press();
    expect(done).toEqual([...TAKEN, TOLD]);
    expect(refresh(), "pressed once").toBeUndefined();
    expect(said("ui.loading")).toBe(true);
    await takesOver();
    expect(done).toEqual([...TAKEN, TOLD, LOADED]);
    await pass(60_000);
    expect(done, "loaded again once").toHaveLength(5);
  });

  it("where that load is stopped, the page can be used as before; after fifteen seconds the notice stands again, and its Refresh loads the page again at once", async () => {
    registration.waiting = worker("installed");
    await draw();
    await press();
    await takesOver();
    expect(dom.window.document.body.inert, "closed to input").toBeFalsy();
    await pass(14_999);
    expect([refresh(), said("ui.loading")]).toEqual([undefined, true]);
    await pass(1);
    expect([refresh() !== undefined, said("ui.loading"), said("teacher.checkConnection")]).toEqual([true, false, false]);
    done.length = 0;
    await press();
    expect(done).toEqual([ASKED, LOADED]);
  });

  it("a page opened while a new version waits says so, and one opened while it is being installed says so once it is", async () => {
    registration.waiting = worker("installed");
    await draw();
    await pass(60_000);
    expect(refresh(), "and it stands until it is pressed or closed").toBeDefined();
    await dom.unmountAll();

    const next = worker("installing");
    Object.assign(registration, { installing: next, waiting: null });
    await draw();
    expect(refresh()).toBeUndefined();
    await moves(next, "installed");
    expect(refresh()).toBeDefined();
  });

  it("a first install is not a new version, neither before its worker takes the page nor after", async () => {
    container.controller = null;
    await draw();
    const first = worker("installing");
    await found(first);
    for (const state of ["installed", "activating", "activated"]) {
      if (state === "activated") {
        container.controller = first;
        await takesOver();
      }
      await moves(first, state);
      expect(refresh(), state).toBeUndefined();
    }
  });

  it("nothing is said without a network, whose pages are the old version's: the notice goes and comes with it", async () => {
    browser.onLine = false;
    registration.waiting = worker("installed");
    await draw();
    expect(refresh()).toBeUndefined();
    await goes(true);
    expect(refresh()).toBeDefined();
    await goes(false);
    expect(refresh()).toBeUndefined();
    await goes(true);
    expect(refresh()).toBeDefined();
    expect(done).toEqual([]);
  });

  it.each([
    ["nothing answers, though the device says it is online", null, 0],
    ["no answer comes within five seconds", 0, 5_000],
    ["the server answers that it is not well", 503, 0],
  ])("where %s, Refresh leaves the page as it is, with nothing sent, and says so; the notice stands again", async (_, status, ms) => {
    registration.waiting = worker("installed");
    await draw();
    health = status;
    await press();
    if (ms > 0) {
      await pass(ms - 1);
      expect([refresh(), said("ui.loading")]).toEqual([undefined, true]);
      await pass(1);
    }
    expect(done).toEqual([ASKED]);
    expect([said("teacher.checkConnection"), said("ui.loading")]).toEqual([true, false]);
    // An answer all the same, as from a version that has no such door.
    health = 404;
    await press();
    expect(done).toEqual([ASKED, ...TAKEN, TOLD]);
  });

  it("where the network goes while what the page holds is sent, which the device may then keep, Refresh leaves the page as it is and says so", async () => {
    registration.waiting = worker("installed");
    await draw();
    holds = [
      async () => {
        health = null;
        return true;
      },
    ];
    await press();
    expect(done).toEqual(TAKEN);
    expect([refresh() !== undefined, said("ui.loading"), said("teacher.checkConnection")]).toEqual([true, false, true]);
  });

  it("Refresh waits until what the page holds is taken; where that is refused, which the part of the page that held it says, or fails, or is not answered within fifteen seconds, which is said here, it does not load the page, and the notice stands again", async () => {
    registration.waiting = worker("installed");
    await draw();
    const stands = () => [refresh() !== undefined, said("ui.loading"), said("teacher.checkConnection")];
    holds = [async () => false];
    await press();
    expect(stands()).toEqual([true, false, false]);
    holds = [() => Promise.reject(new Error("a fault of its own"))];
    await press();
    expect(stands()).toEqual([true, false, true]);
    await pass(60_000);
    let answer: (all: boolean) => void = () => undefined;
    const unanswered = () => new Promise<boolean>((resolve) => (answer = resolve));
    holds = [unanswered];
    await press();
    await pass(14_999);
    expect(stands()).toEqual([false, true, false]);
    await pass(1);
    expect(stands()).toEqual([true, false, true]);
    await pass(60_000);
    expect(done).toEqual([ASKED, SENT, ASKED, SENT, ASKED, SENT]);
    holds = [unanswered];
    await press();
    await dom.act(async () => answer(true));
    expect(done).toEqual([ASKED, SENT, ASKED, SENT, ASKED, SENT, ...TAKEN, TOLD]);
  });

  it("what was already on its way at the press, and is refused while the server is asked, keeps the page too; what was refused before the press, or is taken, does not", async () => {
    registration.waiting = worker("installed");
    await draw();
    holds = [];
    let answer: (taken: boolean) => void = () => undefined;
    let well: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", () => new Promise((resolve) => (well = resolve)));
    for (const taken of [false, true]) {
      void untilAnswered(new Promise((resolve) => (answer = resolve)));
      await press();
      await dom.act(async () => answer(taken));
      await dom.act(async () => well(new Response("{}")));
      expect(done).toEqual(taken ? [TOLD] : []);
      expect([refresh() !== undefined, said("ui.loading"), said("teacher.checkConnection")]).toEqual([!taken, taken, false]);
    }
  });

  it("the page can be worked on while Refresh waits: what it takes in then is sent and waited for too, and one refusal of that keeps it", async () => {
    registration.waiting = worker("installed");
    await draw();
    let answer: (all: boolean) => Promise<void> = async () => undefined;
    const waited = () => new Promise<boolean>((resolve) => (answer = (all) => dom.act(async () => resolve(all))));
    for (const last of [false, true]) {
      done.length = 0;
      holds = [waited];
      await press();
      holds.push(waited);
      await answer(true);
      expect(done, "sent at the first answer, nothing told").toEqual([ASKED, SENT, ASKED, SENT]);
      expect(said("ui.loading")).toBe(true);
      await answer(last);
    }
    expect(done).toEqual([ASKED, SENT, ...TAKEN, TOLD]);
  });

  it("an operator's change still behind its Undo goes to its door at the press; refused, the page stays", async () => {
    registration.waiting = worker("installed");
    await draw();
    const refused = vi.fn();
    hold(vi.fn(), () => ({ url: "/api/zz-door", method: "PUT", body: {} }), { onSent: refused });
    await press();
    expect(refused.mock.calls).toEqual([["refused"]]);
    await pass(60_000);
    expect(done).toEqual([ASKED, SENT]);
    expect(refresh()).toBeDefined();
  });

  it("neither the notice nor a word of Refresh's own pushes another toast off, and with it the Undo it carries, though four stand", async () => {
    registration.waiting = worker("installed");
    await draw();
    const gone = vi.fn();
    const four = ["one", "two", "three", "four"];
    await dom.act(() => four.forEach((title) => say({ title, onUndo: () => undefined, onCommit: gone })));
    expect(refresh()).toBeDefined();
    health = 0;
    await press();
    expect([...four, "ui.loading"].filter(said)).toHaveLength(5);
    await pass(5_000);
    expect([...four, "ui.newVersion", "teacher.checkConnection"].filter(said)).toHaveLength(6);
    expect(gone).not.toHaveBeenCalled();
  });

  it("the notice can be closed; it is said again for another new version, and not because the network went and came back", async () => {
    registration.waiting = worker("installed");
    await draw();
    await dom.click(dom.window.document.querySelector('[data-testid="toast"] [aria-label="ui.dismissNotification"]'));
    expect(refresh()).toBeUndefined();
    await goes(false);
    await goes(true);
    expect(refresh()).toBeUndefined();
    const another = worker("installing");
    await found(another);
    await moves(another, "installed");
    expect(refresh()).toBeDefined();
    expect(done).toEqual([]);
  });

  it("Refresh closes every live stream the page holds before the new version is told, as one left open may keep the old worker at work; where the load is stopped, each opens again, and the page reads what it missed", async () => {
    vi.stubGlobal(
      "EventSource",
      class {
        constructor() {
          done.push(OPENED);
        }
        addEventListener() {}
        close() {
          done.push(CLOSED);
        }
      },
    );
    registration.waiting = worker("installed");
    await draw();
    await press();
    expect(done).toEqual([OPENED, OPENED, ...TAKEN, CLOSED, CLOSED, TOLD]);
    await takesOver();
    done.length = 0;
    await pass(15_000);
    expect(done).toEqual([OPENED, READ, OPENED, READ]);
  });

  it("a new version that cannot take over yet: the page is loaded again after three seconds all the same, and once", async () => {
    registration.waiting = worker("installed");
    await draw();
    await press();
    await pass(2_999);
    expect(done).toEqual([...TAKEN, TOLD]);
    await pass(1);
    expect(done).toEqual([...TAKEN, TOLD, LOADED]);
    await takesOver();
    expect(done).toHaveLength(5);
  });

  it("once another tab has brought the new version in: a page from before it keeps its notice, whose Refresh loads it again at once, and a page that came after it has nothing left to say", async () => {
    await draw();
    const next = worker("installing");
    await found(next);
    await moves(next, "installed");
    await takesOver();
    await press();
    expect(done).toEqual([...TAKEN, LOADED]);
    await dom.unmountAll();

    registration.waiting = worker("installed");
    await draw();
    expect(refresh()).toBeDefined();
    await takesOver();
    expect(refresh()).toBeUndefined();
  });

  it("a page opened while one new version waited keeps its notice where a later one, which replaced that, is brought in by another tab: the page is not the newest", async () => {
    const second = worker("installed");
    registration.waiting = second;
    await draw();
    const third = worker("installing");
    await found(third);
    await moves(second, "redundant");
    await moves(third, "installed");
    await takesOver();
    expect(refresh()).toBeDefined();
  });
});
