/**
 * What a person hears back from a form (walk of the changed pages, 23 December 2026):
 *  - a form that goes away with its own success (its row is gone from the page drawn afresh) still says what was done;
 *  - the button pressed on a condonation travels with it, under the names its action reads. The hidden field was named
 *    "id", and React, which reads form.id to send the pressed button's value along, was handed that field in a browser, so
 *    Approve, Forward and Refuse all sent nothing. This DOM does not put a field in form.id's place: the rule that no such
 *    form is written again is in ui-source-rules.test.ts, and the clicks were tried in Chromium on a production build.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { Condonation } from "@edulink/contracts";
import { translator } from "@/lib/i18n/dictionary";
import type { FormState } from "@/lib/form-state";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

const said: Record<string, unknown>[] = [];
const sent: Record<string, unknown>[] = [];
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast }) }));
const toast = (input: Record<string, unknown>) => {
  said.push(input);
  return "zz";
};
vi.mock("@/app/(app)/admin/academics/actions", () => ({ decideCondonationAction: async (form: FormData) => void sent.push(Object.fromEntries(form)) }));

let dom: Dom;
beforeAll(async () => {
  dom = await setUpDom("http://localhost:3000/admin/academics/condonations");
});
afterAll(async () => {
  await dom.unmountAll();
  dom.window.close();
  vi.unstubAllGlobals();
  (globalThis as { React?: typeof React }).React = React;
});
beforeEach(() => {
  said.length = 0;
  sent.length = 0;
});

describe("a form that goes away with its own success", () => {
  /** A form in a row that the page no longer draws once `answer` is in, unless it `stays`. */
  async function row(answer: FormState, stays = false) {
    const { ActionForm } = await import("@/components/ui/action-form");
    const h = dom.React.createElement;
    function Page() {
      const [gone, setGone] = dom.React.useState(false);
      const action = async () => {
        // As a revalidated page does: the new page and the answer land in one draw.
        if (!stays) dom.React.startTransition(() => setGone(true));
        return answer;
      };
      return gone ? h("p", null, "ZZ nobody here") : h(ActionForm, { action, children: h("button", { type: "submit" }, "ZZ go") });
    }
    const { host } = await dom.mount(h(Page));
    await dom.act(async () => void host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
    return host;
  }

  it("says what was done, once", async () => {
    const host = await row({ ok: true, message: "ZZ the leaving is recorded", n: 1 });
    expect(host.textContent).toBe("ZZ nobody here");
    expect(said).toEqual([{ tone: "ok", title: "ZZ the leaving is recorded" }]);
  });

  it("says its note too, and keeps it until it is closed", async () => {
    await row({ ok: true, message: "ZZ applied", note: "ZZ 2,000 of it is a credit", n: 1 });
    expect(said).toEqual([{ tone: "warn", title: "ZZ applied", description: "ZZ 2,000 of it is a credit", duration: null }]);
    said.length = 0;
    await row({ ok: true, note: "ZZ nothing was written", n: 1 });
    expect(said).toEqual([{ tone: "warn", title: "ZZ nothing was written", description: undefined, duration: null }]);
  });

  it("a form that stays says it once, as before, and shows its note by the button", async () => {
    const host = await row({ ok: true, message: "ZZ applied", note: "ZZ a note", n: 1 }, true);
    expect(said).toEqual([{ tone: "ok", title: "ZZ applied" }]);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("ZZ a note");
    await dom.unmountAll();
    expect(said.length).toBe(1);
  });
});

describe("a condonation on the website", () => {
  it.each([
    ["HOD", "academics.approve", "APPROVE"],
    ["HOD", "academics.forward", "FORWARD"],
    ["HOD", "academics.refuse", "REFUSE"],
    ["PRINCIPAL", "academics.approve", "APPROVE"],
  ] as const)("the %s's button %s sends its own answer", async (decider, key, decision) => {
    const { CondonationList } = await import("@/components/academics/condonation-list");
    const t = translator("en");
    const item = { id: "zz-ask", studentName: "ZZ Asha", termName: "ZZ Odd", courseCode: "ZZ101", ground: "MEDICAL", status: decider === "HOD" ? "ASKED" : "FORWARDED", percent: 68, floor: 65, council: null, note: "ZZ fever", documentFileId: null, decisionNote: null } as unknown as Condonation;
    const { host } = await dom.mount(dom.React.createElement(CondonationList, { t, items: [item], decider, back: "/hod/condonations" }));
    const button = [...host.querySelectorAll("button")].find((b) => b.textContent === t(key));
    expect(button, host.textContent ?? "").toBeTruthy();
    // This DOM's submit event names no button, as a browser's does: React reads it from the event.
    const event = new dom.window.Event("submit", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "submitter", { value: button });
    await dom.act(async () => void button!.closest("form")!.dispatchEvent(event));
    expect(sent).toEqual([{ condonationId: "zz-ask", back: "/hod/condonations", note: "", decision }]);
  });
});
