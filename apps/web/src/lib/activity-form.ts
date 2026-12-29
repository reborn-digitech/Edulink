import "server-only";
import { parseRupees } from "@edulink/i18n";
import type { FieldMap } from "./form-state";
import { RuleRefusal } from "./rule-refusal";

/** What an activity's form says besides the activity's own fields, as the doors take it (components/iqac/activity-form.tsx draws the fields; the register's form and the NSS and NCC units' both post them). */
export function moreOf(form: FormData): { endsOn: string | null; detail: Record<string, unknown> } {
  const str = (name: string) => String(form.get(name) ?? "").trim();
  const number = (name: string) => (str(name) === "" ? null : Number(str(name)));
  const budgetPaise = str("budget") === "" ? null : parseRupees(str("budget"));
  if (str("budget") !== "" && budgetPaise === null) throw new RuleRefusal("iqac.activityDetail.refuseBudget", 422, undefined, "budget");
  const chosen = (name: string) => form.getAll(name).map(String).filter(Boolean);
  return {
    endsOn: str("endsOn") || null,
    detail: { organiser: str("organiser"), held: str("held") || null, place: str("place"), partner: str("partner"), sponsor: str("sponsor"), budgetPaise, men: number("men"), women: number("women"), outcome: str("outcome"), themes: chosen("themeOf"), goals: chosen("goal").map(Number) },
  };
}

/** The staff of the register's form: everybody named already whose part is not "off", and those chosen now, with the part chosen for them. */
export function staffOfForm(form: FormData): { ids: string[]; parts: Record<string, string> } {
  const named = form.getAll("named").map(String).filter((id) => form.get(`part:${id}`) !== "OFF");
  const added = form.getAll("staff").map(String).filter((id) => id && !named.includes(id));
  const parts = [...named.map((id) => [id, String(form.get(`part:${id}`) ?? "")]), ...added.map((id) => [id, String(form.get("part") ?? "")])].filter(([, part]) => part);
  return { ids: [...named, ...added], parts: Object.fromEntries(parts) };
}

/** Which box of the form a refusal is about. */
export const ACTIVITY_BOXES: FieldMap = { participantMembershipIds: "staff", fileId: "file", "detail.budgetPaise": "budget", ...Object.fromEntries(["organiser", "held", "place", "partner", "sponsor", "men", "women", "outcome"].map((k) => [`detail.${k}`, k])) };
