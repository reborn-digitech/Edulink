/**
 * A DECISION REFUSED BECAUSE ITS CORRECTION WAS CLOSED DRAWS THE RECORD'S PAGES AND THE LISTS AGAIN (src/app/(app)/admin/
 * records/actions.ts). A correction whose account's PEN has changed since the ask was made is closed at a yes and the yes
 * is refused (src/lib/pen-changes.ts); the action then has every page that offered a decision on it drawn again, so that
 * none goes on offering one. Any other refusal draws nothing again, as before. The decision itself is stood in for.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RuleRefusal } from "@/lib/rule-refusal";

const { decidePenChange, revalidatePath } = vi.hoisted(() => ({ decidePenChange: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/pen-changes", () => ({ decidePenChange, proposePenChange: vi.fn(), withdrawPenChange: vi.fn() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...((await importOriginal()) as object), requireApiUser: vi.fn(async () => ({ user: { id: "zz-head" }, role: "PRINCIPAL", schoolId: "zz-school" })) }));

const { decidePenChangeAction } = await import("@/app/(app)/admin/records/actions");

beforeEach(() => {
  decidePenChange.mockReset();
  revalidatePath.mockReset();
});

describe("a decision refused because its correction was closed draws the record's pages and the lists again", () => {
  it("the refusal is said, and every page that offered a decision on the correction is drawn again", async () => {
    decidePenChange.mockRejectedValue(new RuleRefusal("pupilRecord.penChangeStale", 409));
    expect(await decidePenChangeAction("zz-ask", { approve: true })).toEqual({ ok: false, errorKey: "pupilRecord.penChangeStale", errorVars: undefined });
    const drawn = revalidatePath.mock.calls.map((call) => call.join(" "));
    expect(drawn).toEqual(expect.arrayContaining(["/parent", "/parent/record", "/student/record", "/principal", "/admin/records", "/admin/records/[membershipId] page"]));
  });

  it("any other refusal is said and draws nothing again (a guard)", async () => {
    decidePenChange.mockRejectedValue(new RuleRefusal("pupilRecord.penTaken", 409));
    expect(await decidePenChangeAction("zz-ask", { approve: true })).toEqual({ ok: false, errorKey: "pupilRecord.penTaken", errorVars: undefined });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
