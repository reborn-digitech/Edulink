/**
 * THE CHECK'S CARD IS DRAWN ONLY FOR AN ANSWER THAT CARRIES THE MOVE'S COUNTS (decision 0013;
 * src/app/root/[schoolId]/verify-school.tsx). Approving a school answers with how many numbers kept on its records moved
 * and which were kept back; a check that found the school's mark already as asked answers with neither. For that answer
 * the card draws nothing, and for an answer whose count is a true zero it draws its zero.
 *
 * The real component, drawn by this app's own react-dom into a real DOM, as tests/ta-date-field.test.ts draws its own:
 * apps/web declares no DOM library, so jsdom is reached through the phone app's jest (jest-expo, jest-environment-jsdom).
 * The action, the router, the toast and the words are stood in for: the action answers what the case gives it, and each
 * sentence is drawn as its key, with its variables after it. No database is read.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { action } = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock("@/app/root/actions", () => ({ setSchoolVerifiedAction: (...args: unknown[]) => action(...args) }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/i18n", () => ({ useT: () => (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }));

type DomWindow = Window & typeof globalThis;
type Jsdom = { JSDOM: new (html: string, options?: { url?: string; pretendToBeVisual?: boolean }) => { window: DomWindow } };

/** jsdom, borrowed from the phone app's jest (see the header). Says what is missing rather than failing on a bare "Cannot find module". */
function loadJsdom(): Jsdom {
  const here = dirname(fileURLToPath(import.meta.url));
  try {
    const mobile = createRequire(resolve(here, "../../mobile/package.json"));
    const jestExpo = createRequire(mobile.resolve("jest-expo/package.json"));
    const environment = createRequire(jestExpo.resolve("jest-environment-jsdom/package.json"));
    return environment("jsdom") as Jsdom;
  } catch (error) {
    throw new Error(`this suite needs a DOM and found none: jsdom is not reachable through apps/mobile's jest (${error instanceof Error ? error.message.split("\n")[0] : String(error)}).`);
  }
}

type ReactModule = typeof import("react");
type Root = { render(node: unknown): void; unmount(): void };

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let VerifySchool: (typeof import("@/app/root/[schoolId]/verify-school"))["VerifySchool"];
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/root/s1", pretendToBeVisual: true });
  const win = dom.window;
  // What react-dom reads off the global scope when it loads and while it works.
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLIFrameElement", "Element", "Node", "Event", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The operator's plain confirm, answered yes.
  win.confirm = () => true;
  // After the globals: react-dom decides whether it has a DOM when it is first loaded.
  React = await import("react");
  // The suite's esbuild compiles JSX to React.createElement, and the kit's files import hooks by name only.
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  VerifySchool = (await import("@/app/root/[schoolId]/verify-school")).VerifySchool;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  action.mockReset();
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

/** The card of a school not yet approved, its button pressed and the action's answer drawn; the element it was drawn into. */
async function approved(answer: unknown): Promise<HTMLElement> {
  action.mockResolvedValue(answer);
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(React.createElement(VerifySchool, { schoolId: "s1", verified: false })));
  const button = host.querySelector("button");
  if (!button) throw new Error("the card drew no button");
  await React.act(async () => {
    button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  // The action answers on a later turn, and the card is set after it.
  await React.act(async () => {
    await new Promise((turn) => setTimeout(turn, 0));
  });
  return host;
}
const card = (host: HTMLElement) => host.querySelector('[data-testid="check-answer"]');

describe("the check's card is drawn only for an answer that carries the move's counts", () => {
  it("an approval answered with no counts, as a check that found the mark already as asked is answered, draws no card", async () => {
    const host = await approved({ ok: true });
    expect(action).toHaveBeenCalledWith("s1", true);
    expect(card(host)?.textContent ?? "no card").toBe("no card");
  });

  it("guard: an approval answered with a count of zero and nothing kept back draws its zero", async () => {
    const host = await approved({ ok: true, moved: 0, leftOut: [] });
    expect(card(host)?.textContent ?? "no card").toBe('root.pensMoved {"count":0}');
  });

  it("guard: an approval answered with numbers moved and one kept back draws both, the one by name, code and reason", async () => {
    const host = await approved({ ok: true, moved: 2, leftOut: [{ membershipId: "m1", name: "ZZ Asha", studentCode: "STU-ZZ01", left: true, reason: "LEFT" }] });
    const text = card(host)?.textContent ?? "no card";
    expect([text.includes('root.pensMoved {"count":2}'), text.includes("root.pensLeftOutOne"), text.includes('"name":"ZZ Asha"') && text.includes('"code":"STU-ZZ01"') && text.includes('"reason":"root.keptPenLeft"')]).toEqual([true, true, true]);
  });

  it("guard: an approval the action refuses draws its refusal and no card", async () => {
    const host = await approved({ ok: false, error: "ZZ refused" });
    expect([card(host) === null, host.querySelector('[role="alert"]')?.textContent]).toEqual([true, "ZZ refused"]);
  });
});
