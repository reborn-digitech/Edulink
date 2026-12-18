// @vitest-environment jsdom
/**
 * The console's lookup by phone number (PhoneLookup, src/app/root/features/plans.tsx): the person's passes are drawn
 * under the entitlements, in words, with no button and no link; after a revoke the lookup shown is read again, for the
 * number it was asked for whatever the box then holds, so that the plan revoked is drawn revoked and offers no Revoke;
 * a lookup that finds nobody draws its sentence and no row.
 *
 * The lookup is drawn by this app's own react-dom into vitest's DOM, as tests/grant-lines-form-keeps-jsdom.test.ts
 * draws the grant form. Its server actions are stood in for by answers this file writes, its router and its toast by
 * functions that do nothing, the confirm by a yes, and its words are their keys.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

type Root = { render(node: unknown): void; unmount(): void };

const action = vi.hoisted(() => ({ looked: [] as string[], revoked: [] as string[], answers: [] as unknown[] }));
vi.mock("@/app/root/features/actions", () => ({
  grantLinesAction: async () => ({ ok: false, error: "" }),
  lookupPersonAction: async (asked: string) => {
    action.looked.push(asked);
    return action.answers.shift();
  },
  previewPlanAction: async () => ({ ok: false, error: "" }),
  revokeEntitlementAction: async (id: string) => {
    action.revoked.push(id);
    return { ok: true, message: "plans.revoked" };
  },
  setPlanAction: async () => ({ ok: false, error: "" }),
}));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/ui/toast")>()), useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => (key: string) => key }));

let React: typeof import("react");
let createRoot: (container: Element) => Root;
let PhoneLookup: (typeof import("@/app/root/features/plans"))["PhoneLookup"];

beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  // This suite's esbuild compiles JSX to React.createElement, as tests/ta-date-field.test.ts says.
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  PhoneLookup = (await import("@/app/root/features/plans")).PhoneLookup;
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NUMBER = "98765 43210";
/** One entitlement as the action words it, open (with Revoke) or revoked. */
const held = (open: boolean) => ({ id: "held", feature: "feature", plan: "plan", window: "window", note: null, state: open ? "state live" : "state revoked", live: open, open });
/** One pass as the action words it. */
const pass = (id: string) => ({ id, status: "PAID", title: `title ${id}`, holder: `holder ${id}`, state: `state ${id}`, line: `line ${id}` });
const found = (entitlements: unknown[], passes: unknown[]) => ({ ok: true, person: { name: "name", email: null }, nobody: null, entitlements, passes });
const revoke = (host: HTMLElement) => host.querySelector('[data-testid="revoke-held"]');

/** Writes a number into the lookup's box, as typing does. */
async function typed(host: HTMLElement, text: string) {
  const box = host.querySelector("input")!;
  const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await React.act(async () => {
    write.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The lookup drawn, NUMBER typed and looked up, then the case's own work; the tree unmounted afterwards. */
async function drawn(work: (host: HTMLElement) => Promise<void>) {
  action.looked.length = 0;
  action.revoked.length = 0;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await React.act(async () => root.render(React.createElement(PhoneLookup)));
    await typed(host, NUMBER);
    await React.act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await work(host);
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
    action.answers.length = 0;
  }
}

describe("the console's lookup by phone number", () => {
  it("after a revoke the lookup is read again for the number shown, and the plan revoked is drawn revoked with no Revoke", async () => {
    action.answers.push(found([held(true)], []), found([held(false)], []));
    await drawn(async (host) => {
      expect(revoke(host) ? "offered" : "gone", "Revoke before the revoke").toBe("offered");
      await typed(host, "12345");
      await React.act(async () => (revoke(host) as HTMLButtonElement).click());
      await React.act(async () => {});
      expect(revoke(host) ? "offered" : "gone", "Revoke after the revoke").toBe("gone");
      expect(action.looked.join(" / "), "the lookups").toBe(`${NUMBER} / ${NUMBER}`);
      expect(action.revoked).toEqual(["held"]);
      expect(host.textContent).toContain("state revoked");
      expect(host.textContent).not.toContain("state live");
    });
  });

  it("the person's passes are drawn under the entitlements, in words, with no button and no link", async () => {
    action.answers.push(found([held(true)], [pass("first"), pass("second")]));
    await drawn(async (host) => {
      const rows = [...host.querySelectorAll('[data-testid="phone-lookup-pass"]')];
      expect(rows.length === 2 ? "drawn" : rows.length === 0 ? "absent" : `${rows.length} rows`, "the passes").toBe("drawn");
      expect(rows.map((row) => row.getAttribute("data-status"))).toEqual(["PAID", "PAID"]);
      rows.forEach((row, i) => {
        for (const word of ["title", "holder", "state", "line"]) expect(row.textContent).toContain(`${word} ${["first", "second"][i]}`);
      });
      expect(host.querySelector('[data-testid="phone-lookup-passes"]')!.querySelectorAll("button, a").length).toBe(0);
      expect(revoke(host)!.compareDocumentPosition(rows[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
  });

  it("a lookup that finds nobody draws its sentence and no row", async () => {
    action.answers.push({ ok: true, person: null, nobody: "nobody here", entitlements: [], passes: [] });
    await drawn(async (host) => {
      expect(host.textContent!.includes("nobody here") ? "drawn" : "not drawn", "the sentence").toBe("drawn");
      expect(host.querySelectorAll("li").length).toBe(0);
      expect(host.querySelector('[data-testid="phone-lookup-passes"]')).toBeNull();
    });
  });
});
