/**
 * The body of a grant to people named one a line, and its answer (packages/contracts/src/v1/person-plans.ts): a grant
 * sends back, for each line, the account its preview found (or null) and the preview's time; a preview sends neither;
 * the answer keeps each place's state.
 */
import { describe, expect, it } from "vitest";
import { operatorGrantLinesBodySchema, operatorGrantLinesSchema } from "./index";

const base = { lines: ["zz-grant-lines@test.invalid", "9876543210"], plan: "STUDENT", months: 1 };
const said = (body: unknown) => (operatorGrantLinesBodySchema.safeParse(body).success ? "taken" : "refused");

describe("the grant of a preview's lines", () => {
  it("a grant sends back its preview's accounts and time: refused without either, with another number of accounts, with a time after the clock, and on a preview; the answer keeps a place's state", () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    const later = new Date(Date.now() + 3_600_000).toISOString();
    expect(said({ ...base, accounts: ["an-account", null], previewedAt: at }), "the body").toBe("taken");
    expect(said(base)).toBe("refused");
    expect(said({ ...base, previewedAt: at })).toBe("refused");
    expect(said({ ...base, accounts: ["an-account", null] })).toBe("refused");
    expect(said({ ...base, accounts: ["an-account"], previewedAt: at })).toBe("refused");
    expect(said({ ...base, accounts: ["an-account", null], previewedAt: later })).toBe("refused");
    expect(said({ ...base, preview: true, accounts: ["an-account", null] })).toBe("refused");
    expect(said({ ...base, preview: true, previewedAt: at })).toBe("refused");
    expect(said({ ...base, preview: true })).toBe("taken");
    const answer = operatorGrantLinesSchema.parse({
      preview: true,
      granted: 0,
      previewedAt: at,
      lines: [{ n: 1, found: { userId: "an-account", name: "A", places: [{ role: "PARENT", school: "S", left: false, state: "WAITING" }] }, refused: null, granted: null }],
    });
    expect(answer.lines[0]!.found!.places[0]!.state).toBe("WAITING");
    expect(answer.previewedAt).toBe(at);
  });
});
