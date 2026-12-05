/**
 * A REFUSAL TO JOIN TWO ACCOUNTS IS SAID AT THE FIRST STEP (src/app/account/merge/form.tsx): the form's check answers
 * with the reader's words, every sentence of a refusal for facts that do not match among them, and the form says them
 * above its fields before anything is confirmed. A guard: the form draws the action's answer as it always has.
 *
 * In jsdom, loaded through the phone's jest-expo, as tests/intake-form-notes.test.ts loads it, where a sentence of the
 * dictionary is drawn as its key; the two actions and the router are stood in for.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { check, join } = vi.hoisted(() => ({ check: vi.fn(), join: vi.fn() }));
vi.mock("@/app/account/merge/actions", () => ({ check, join }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

type DomWindow = Window & typeof globalThis;
type Jsdom = { JSDOM: new (html: string, options?: { url?: string; pretendToBeVisual?: boolean }) => { window: DomWindow } };

function loadJsdom(): Jsdom {
  const here = dirname(fileURLToPath(import.meta.url));
  const mobile = createRequire(resolve(here, "../../mobile/package.json"));
  const jestExpo = createRequire(mobile.resolve("jest-expo/package.json"));
  const environment = createRequire(jestExpo.resolve("jest-environment-jsdom/package.json"));
  return environment("jsdom") as Jsdom;
}

type ReactModule = typeof import("react");
type Root = { render(node: unknown): void; unmount(): void };

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let MergeForm: (typeof import("@/app/account/merge/form"))["MergeForm"];
const mounted: { root: Root; host: HTMLElement }[] = [];

const WORDS = "ZZ These two accounts cannot be joined yet. ZZ The legal names differ. ZZ An office may be able to correct it.";

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/account/merge", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLButtonElement", "HTMLFormElement", "FormData", "Element", "Node", "Event", "SubmitEvent", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  MergeForm = (await import("@/app/account/merge/form")).MergeForm;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  check.mockReset();
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

describe("a refusal to join two accounts is said at the first step", () => {
  it("the check's refusal is said above the fields, whole, and nothing is offered to confirm", async () => {
    check.mockResolvedValue({ ok: false, error: WORDS });
    const host = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push({ root, host });
    await React.act(async () => root.render(React.createElement(MergeForm)));
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
    const [login, password] = [host.querySelector<HTMLInputElement>('input:not([type="password"])')!, host.querySelector<HTMLInputElement>('input[type="password"]')!];
    await React.act(async () => {
      setter.call(login, "zz.other.login");
      login.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      setter.call(password, "zz-a-password");
      password.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await React.act(async () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    await React.act(async () => {
      await Promise.all(check.mock.results.map((r) => Promise.resolve(r.value)));
    });
    expect(check).toHaveBeenCalledWith({ identifier: "zz.other.login", password: "zz-a-password" });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(WORDS);
    expect(host.textContent).not.toContain("merge.yesJoin");
  });
});
