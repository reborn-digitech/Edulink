/**
 * The office's count before a notice is sent, on the page (TIDY-01, 23 December 2026): 40 guardians, 12 allowed, and the
 * page says that 28 are left out and why; a school's page says no such thing. The count itself, the retry and the API
 * door are held in tests/gap-messages.test.ts, the phone's screen in its own suite.
 *
 * In jsdom, loaded through the phone's jest-expo, as tests/account-merge-form-refusal.test.ts loads it.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { translator } from "@/lib/i18n/dictionary";

const { preview } = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock("@/app/(app)/admin/messaging/actions", () => ({ previewBroadcastAction: preview, createBroadcastAction: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));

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
let ComposeForm: (typeof import("@/app/(app)/admin/messaging/new/compose-form"))["ComposeForm"];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/admin/messaging/new", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLButtonElement", "HTMLFormElement", "FormData", "Element", "Node", "Event", "SubmitEvent", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  ComposeForm = (await import("@/app/(app)/admin/messaging/new/compose-form")).ComposeForm;
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

/** What the page reads after "Check reach", with the server's answer stood in for. */
async function checked(answer: Record<string, number>): Promise<string> {
  preview.mockResolvedValue({ ok: true, preview: { withPhone: 12, whatsapp: 12, sms: 0, unreachable: 0, estimatedSegments: 12, ...answer } });
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  await React.act(async () => root.render(React.createElement(ComposeForm, { school: "ZZ College", classes: [], grades: [] })));
  const type = (element: HTMLInputElement | HTMLTextAreaElement, proto: object, value: string) => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  await React.act(async () => {
    type(host.querySelector<HTMLInputElement>('input[maxlength="80"]')!, dom.window.HTMLInputElement.prototype, "ZZ meeting");
    type(host.querySelector("textarea")!, dom.window.HTMLTextAreaElement.prototype, "ZZ a meeting on Friday.");
  });
  await React.act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Check reach"))!.click());
  await React.act(async () => void (await Promise.all(preview.mock.results.map((r) => Promise.resolve(r.value)))));
  const text = host.textContent ?? "";
  await React.act(async () => root.unmount());
  host.remove();
  return text;
}

describe("TIDY-01: the count before a notice is sent, on the page", () => {
  it("says that 28 guardians are left out, and why; says nothing where none is, or at a school", async () => {
    const college = await checked({ recipients: 12, leftOut: 28 });
    expect(college).toContain("12 guardians");
    expect(college).toContain("28 left out: their student is an adult and has not let them be told.");
    for (const answer of [{ recipients: 40, leftOut: 0 }, { recipients: 40 }] as Record<string, number>[]) {
      const text = await checked(answer);
      expect(text).toContain("40 guardians");
      expect(text).not.toContain("left out");
    }
  });
});
