/**
 * What two answers gain with decision 0013's rule 1, each optional so that an answer from a server without it still parses:
 * an intake row's note on its PEN (`penNoteKey`, beside the class's note in `warnKey`), and whether the active school has
 * been checked (`schoolChecked` in /api/v1/me).
 */
import { describe, expect, it } from "vitest";
import { intakeResultSchema } from "./v1/admin";
import { meSchema } from "./v1/auth";

const outcome = intakeResultSchema.shape.outcomes.element;
const checked = meSchema.pick({ schoolChecked: true });

describe("an intake row's note on its PEN", () => {
  it("an admitted row may carry the PEN's note beside the class's", () => {
    expect(outcome.parse({ line: 2, name: "ZZ Row", status: "admitted", warnKey: "intake.classWasPromoted", penNoteKey: "intake.penNotChecked" })).toMatchObject({ warnKey: "intake.classWasPromoted", penNoteKey: "intake.penNotChecked" });
  });

  it("a row from a server that sends no PEN note still parses, with none", () => {
    expect(outcome.parse({ line: 2, name: "ZZ Row", status: "admitted", warnKey: "intake.penTaken" }).penNoteKey).toBeUndefined();
  });
});

describe("whether the active school has been checked", () => {
  it("is true, false, or null with no school on the session", () => {
    expect(checked.parse({ schoolChecked: false }).schoolChecked).toBe(false);
    expect(checked.parse({ schoolChecked: true }).schoolChecked).toBe(true);
    expect(checked.parse({ schoolChecked: null }).schoolChecked).toBeNull();
  });

  it("an answer from a server that does not say still parses, saying nothing", () => {
    expect(checked.parse({}).schoolChecked).toBeUndefined();
  });
});
