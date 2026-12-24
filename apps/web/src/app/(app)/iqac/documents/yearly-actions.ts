"use server";

import { AQAR_CONTRIBUTIONS, AQAR_LINK_ITEMS, AQAR_POLICY_HEADS, aqarPartASchema, aqarSaveSchema, type AqarPartA } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { RuleRefusal } from "@/lib/rule-refusal";
import { field as posted, rupeesField } from "@/lib/module-actions";
import { saveYearlyReport } from "@/lib/aqar-part-a";
import { answerForm } from "@/lib/form-action";
import { readJson } from "@/lib/json";
import type { FormState } from "@/lib/form-state";

/**
 * The yearly report's page (24 December 2026): a form for each part, which says in `part` which it is and in `was` how the
 * part stood when the page was drawn. Who may write what is decided in lib/aqar-part-a.ts, as for the /api/v1 door.
 */

/** A box as it is kept: a form posts a line's end as two characters, and what is kept has one. */
const field = (form: FormData, name: string) => posted(form, name).replace(/\r\n/g, "\n");

const fund = aqarPartASchema.shape.funds.unwrap().element.shape;
/** An amount as it is kept, refused at its own box in words that say what to type there. */
function rupees(form: FormData, name: string): number | null {
  let paise: number | null = NaN;
  try {
    paise = rupeesField(form, name);
  } catch (error) {
    if (!(error instanceof RuleRefusal)) throw error;
  }
  if (paise !== null && !fund.amountPaise.safeParse(paise).success) throw new RuleRefusal("iqac.aqarRefuseRupees", 422, undefined, name);
  return paise;
}
function awardYear(typed: string, name: string): number {
  if (!fund.year.safeParse(/^\d{4}$/.test(typed) ? Number(typed) : NaN).success) throw new RuleRefusal("iqac.aqarRefuseYear", 422, undefined, name);
  return Number(typed);
}

/** The lines of a list on the form, `name.0`, `name.1` and so on; a line left wholly empty is no line, and one half filled is refused at its empty box. */
function linesOf<K extends string>(form: FormData, names: readonly K[], needed: readonly K[]): { at: number; line: Record<K, string> }[] {
  const lines: { at: number; line: Record<K, string> }[] = [];
  for (let i = 0; form.has(`${names[0]}.${i}`); i++) {
    const line = Object.fromEntries(names.map((n) => [n, field(form, `${n}.${i}`)])) as Record<K, string>;
    if (names.every((n) => !line[n])) continue;
    const empty = needed.find((n) => !line[n]);
    if (empty) throw new RuleRefusal("iqac.aqarRefuseHalfLine", 422, undefined, `${empty}.${i}`);
    lines.push({ at: i, line });
  }
  return lines;
}

function partOf(form: FormData): AqarPartA {
  switch (field(form, "part")) {
    case "cell": {
      const received = field(form, "received");
      const links = Object.fromEntries(AQAR_LINK_ITEMS.flatMap((item) => {
        const value = field(form, `link.${item}`);
        if (value && !aqarPartASchema.shape.links.safeParse({ [item]: value }).success) throw new RuleRefusal("iqac.aqarRefuseLink", 422, undefined, `link.${item}`);
        return value ? [[item, value]] : [];
      }));
      const amountPaise = rupees(form, "cellAmount");
      // An amount beside "No", or with no answer, would otherwise be dropped without a word.
      if (amountPaise !== null && received !== "YES") throw new RuleRefusal("iqac.aqarRefuseAmount", 422, undefined, "received");
      const body = field(form, "approvedBody");
      const on = field(form, "approvedOn");
      if (Boolean(body) !== Boolean(on)) throw new RuleRefusal("iqac.aqarRefuseApproval", 422, undefined, body ? "approvedOn" : "approvedBody");
      return { links, establishedOn: field(form, "establishedOn") || null, cellFunds: received ? { received: received === "YES", amountPaise } : null, approvedBy: body ? { body, on } : null };
    }
    case "plan":
      return { plan: linesOf(form, ["action", "outcome"], ["action"]).map((l) => l.line) };
    case "contributions":
      return { contributions: Array.from({ length: AQAR_CONTRIBUTIONS }, (_, i) => field(form, `contribution.${i}`)).filter(Boolean) };
    case "funds":
      return {
        funds: linesOf(form, ["scheme", "agency", "year", "amount"], ["scheme", "agency", "year", "amount"]).map(({ at, line }) => ({ scheme: line.scheme, agency: line.agency, year: awardYear(line.year, `year.${at}`), amountPaise: rupees(form, `amount.${at}`)! })),
      };
    case "policy":
      return { policy: Object.fromEntries(AQAR_POLICY_HEADS.map((head) => [head, field(form, `policy.${head}`)])) };
    default:
      return {};
  }
}

/** One part of the report's first half, or the answers to its questions, of which only those the writer changed are saved. */
export async function saveYearlyReportAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    const year = Number(field(formData, "reportYear"));
    const partA = partOf(formData);
    const answers = [...formData.keys()]
      .filter((k) => k.startsWith("answer."))
      .map((k) => ({ code: k.slice("answer.".length), text: field(formData, k), was: field(formData, `was.${k.slice("answer.".length)}`) }))
      .filter((a) => a.text !== a.was);
    if (!Object.keys(partA).length && !answers.length) throw new RuleRefusal("iqac.aqarNoChange", 422);
    const input = aqarSaveSchema.safeParse({ year, ...(Object.keys(partA).length ? { partA, was: readJson<unknown>(field(formData, "wasPart"), {}) } : {}), ...(answers.length ? { answers } : {}) });
    if (!input.success) throw new RuleRefusal("common.checkTheForm", 422);
    await saveYearlyReport(await requireApiUser(), input.data);
    return "iqac.aqarSaved";
  }, { revalidate: ["/iqac/documents/yearly"] });
}
