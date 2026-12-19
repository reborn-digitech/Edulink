"use server";

import { redirect } from "next/navigation";
import { getSession, setActiveContext } from "@/lib/session";

/**
 * THE SWITCH TO THE GUARDIAN'S ENTRY FROM THE PLANS PAGE (decision 0012's amendment to point 32, clause (c)): the place
 * a link named, held to an id's shape; the session moved to the guardian's entry where the account is an active
 * guardian (setActiveContext asks it, as the switcher's own action does), then the Plans page with that child marked;
 * the switcher where it is refused. The session moves only on the person's own press.
 */
export async function toGuardiansEntry(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const place = String(formData.get("child") ?? "");
  if (!/^c[a-z0-9]{20,}$/.test(place)) redirect("/switch");
  const ok = await setActiveContext(session.sessionId, session.user.id, { schoolId: null, role: "PARENT" });
  if (!ok) redirect("/switch");
  redirect(`/account/plan?plan=STUDENT&child=${encodeURIComponent(place)}`);
}
