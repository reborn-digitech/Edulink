import "server-only";
import type { FieldMap } from "./form-state";
import { RuleRefusal } from "./rule-refusal";

/** The office's form for a course's table of marks (components/academics/marks-plan-fields.tsx), read back. */

/**
 * The key of each part. Marks are stored by it, so a stored part keeps its own whatever its code becomes; a new one takes
 * its short code's letters, or P1, P2 ... where the code has none a key may hold (a code in Devanagari).
 */
export function partKeys(parts: readonly { key: string; short: string }[]): string[] {
  const taken = new Set(parts.map((p) => p.key).filter(Boolean));
  return parts.map((p) => {
    if (p.key) return p.key;
    const own = p.short.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^[^A-Z]+|_+$/g, "").slice(0, 12);
    const base = own || "P";
    let key = own || "P1";
    for (let n = own ? 2 : 1; taken.has(key); n += 1) key = `${base}${n}`;
    taken.add(key);
    return key;
  });
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const numberOrNull = (raw: string) => (raw === "" ? null : Number(raw));

/** The posted table for the contract to check, or null where the course goes by its scheme. The two refusals here are the ones the contract can say only in code words. */
export function planFromForm(form: FormData): unknown {
  if (text(form, "planHow") !== "OWN") return null;
  const count = (prefix: string) => {
    let n = 0;
    while (form.has(`${prefix}${n}name`)) n += 1;
    return Array.from({ length: n }, (_, i) => `${prefix}${i}`);
  };
  const typed = count("part").map((p) => ({ key: text(form, `${p}key`), short: text(form, `${p}short`), name: text(form, `${p}name`), kind: text(form, `${p}kind`), head: text(form, `${p}head`) || null, givenBy: text(form, `${p}givenBy`), max: Number(text(form, `${p}max`)), minPercent: numberOrNull(text(form, `${p}minPercent`)) }));
  const keys = partKeys(typed);
  const parts = typed.map((p, i) => ({ ...p, key: keys[i]! }));
  const heads = count("head").map((h) => ({ key: text(form, `${h}key`), name: text(form, `${h}name`), minPercent: numberOrNull(text(form, `${h}minPercent`)) }));
  heads.forEach((h, i) => {
    if (!parts.some((p) => p.head === h.key)) throw new RuleRefusal("academics.refusePlanHeadEmpty", 422, { name: h.name }, `head${i}name`);
  });
  if (parts.reduce((sum, p) => sum + p.max, 0) > 1000) throw new RuleRefusal("academics.refusePlanSum", 422, undefined, "marksPlan");
  return { parts, heads, minPercent: numberOrNull(text(form, "planMinPercent")), resit: text(form, "planResit") };
}

/** Which box a refusal of the contract is about; one about the whole table stands by the button. */
export const PLAN_FIELDS: FieldMap = {
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["name", "short", "kind", "head", "givenBy", "max", "minPercent"].map((f) => [`marksPlan.parts.${i}.${f}`, `part${i}${f}`])).flat()),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => ["name", "minPercent"].map((f) => [`marksPlan.heads.${i}.${f}`, `head${i}${f}`])).flat()),
  "marksPlan.resit": "planResit",
  "marksPlan.minPercent": "planMinPercent",
  marksPlan: "",
};
