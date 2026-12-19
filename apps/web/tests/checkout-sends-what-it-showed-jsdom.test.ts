// @vitest-environment jsdom
/**
 * The Plans page's buying form (BuyPass, src/app/account/plan/buy.tsx) sends back with Pay what the page showed as
 * included and not included (decision 0012, decision 9), and after any refusal of the checkout the page is read again.
 *
 * The form is drawn by this app's own react-dom into vitest's DOM. The checkout's door is stood in for by an answer
 * this file writes, which keeps each body the form sends; the router by a refresh this file counts, and the words are
 * their keys.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PassFeatures, PassOffer } from "@edulink/contracts";

type Root = { render(node: unknown): void; unmount(): void };

const ROUTER = vi.hoisted(() => ({ refreshed: 0 }));
vi.mock("@/lib/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/navigation")>()),
  useRouter: () => ({
    refresh() {
      ROUTER.refreshed += 1;
    },
    push() {},
    replace() {},
  }),
}));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => (key: string) => key, useLocale: () => "en" }));

const REFUSED = "What this plan includes has just changed.";
const bodies: { shown?: unknown }[] = [];

let React: typeof import("react");
let createRoot: (container: Element) => Root;
let BuyPass: (typeof import("@/app/account/plan/buy"))["BuyPass"];

beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  // This suite's esbuild compiles JSX to React.createElement, as tests/ta-date-field.test.ts says.
  vi.stubGlobal("React", React);
  vi.stubGlobal("fetch", async (...args: unknown[]) => {
    const init = args[1] as { body?: string } | undefined;
    bodies.push(JSON.parse(init?.body ?? "{}") as { shown?: unknown });
    return { ok: false, status: 422, json: async () => ({ error: REFUSED }) };
  });
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  BuyPass = (await import("@/app/account/plan/buy")).BuyPass;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** What the page showed of the plan at the holder's school: the assistant not included. */
const READING: PassFeatures = { included: ["QUESTION_BANK", "COMPETITIONS", "EXPERT_SESSIONS"], notIncluded: ["ASSISTANT"] };
const OFFER: PassOffer = {
  plan: "STUDENT",
  holder: { userId: "zz-holder", name: "ZZ Holder", studentMembershipId: null, self: true },
  holdsUntil: null,
  prices: [
    { period: "MONTH", amountPaise: 9_900, gstPaise: 1_782, totalPaise: 11_682 },
    { period: "YEAR", amountPaise: 99_900, gstPaise: 17_982, totalPaise: 117_882 },
  ],
  buy: "PAY",
  features: READING,
};

/** The form drawn into a host of its own, Pay pressed once; the host taken away after. */
async function payOnce(): Promise<void> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await React.act(async () => root.render(React.createElement(BuyPass, { offer: OFFER })));
    await React.act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="pass-pay"]')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
}

describe("the Plans page's buying form and what the page showed", () => {
  it("the checkout sends back with Pay what the page showed as included and not included", async () => {
    await payOnce();
    expect(JSON.stringify(bodies.at(-1)?.shown) === JSON.stringify(READING) ? "sent" : "none", "the body").toBe("sent");
  });

  it("on any refusal of the checkout, the refusal that what the plan includes has changed among them, the checkout draws the page again", async () => {
    ROUTER.refreshed = 0;
    await payOnce();
    expect(ROUTER.refreshed, "the page read again").toBe(1);
  });
});
