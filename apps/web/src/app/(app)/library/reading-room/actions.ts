"use server";

import { requireApiUser } from "@/lib/tenancy";
import { field, runAction } from "@/lib/module-actions";
import { scanReader } from "@/lib/reading-room";
import { RuleRefusal } from "@/lib/rule-refusal";
import { formatDateKey } from "@/lib/dates";

/** The reading-room desk's one write (risks batch 5A, 5 Oct 2026): sign a reader in or out by card, student code or the row's membership. */
export async function readingRoomScanAction(form: FormData): Promise<void> {
  // An earlier day's visit is closed on that day's page, and the answer is read there.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(field(form, "day")) ? field(form, "day") : "";
  await runAction(day ? `/library/reading-room?day=${day}` : "/library/reading-room", async () => {
    const action = field(form, "action") === "OUT" ? "OUT" : "IN";
    const membershipId = field(form, "membershipId");
    const outTime = field(form, "outTime");
    if (day && !/^([01]\d|2[0-3]):[0-5]\d$/.test(outTime)) throw new RuleRefusal("readingRoom.refuseOutTime", 422, undefined, "outTime");
    const r = await scanReader(await requireApiUser(), { action, ...(membershipId ? { membershipId } : { code: field(form, "code") }), ...(day ? { day, outTime } : {}) });
    if (action === "OUT") return "readingRoom.signedOut";
    if (r.changed && r.earlierOpenDay) return { key: "readingRoom.signedInEarlierOpen", vars: { day: formatDateKey(r.earlierOpenDay, { day: "2-digit", month: "2-digit", year: "numeric" }) } };
    return r.changed ? "readingRoom.signedIn" : "readingRoom.alreadyIn";
  });
}
