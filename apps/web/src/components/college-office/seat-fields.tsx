import Link from "next/link";
import { SEAT_KINDS, SEAT_SHARES, type SeatKind } from "@edulink/contracts";
import { categoriesOffered, categoryWords, seatWords, shareWords } from "@/lib/category-seat";
import type { Translate } from "@/lib/i18n/dictionary";
import { SelectField, TextField } from "@/components/ui/field";

/** The kinds of seat a college is offered: the seats reserved for Maharashtra's own groups are its colleges' alone. Null while the college's State is not in its address. */
export function seatKindsOffered(state: string | null): readonly SeatKind[] | null {
  const categories = categoriesOffered(state);
  if (!categories) return null;
  const all = categoriesOffered("Maharashtra")!;
  return SEAT_KINDS.filter((k) => !(all as readonly string[]).includes(k) || (categories as readonly string[]).includes(k));
}

/** Said where the category would be asked, while the college's address holds no State. */
export function StateFirst({ t, link }: { t: Translate; link: boolean }) {
  return (
    <p className="text-sm text-warn" data-testid="state-first">
      {t("collegeOffice.stateFirst")}{" "}
      {link ? (
        <Link className="text-accent-strong hover:underline" href="/admin/settings">
          {t("collegeOffice.openSettings")}
        </Link>
      ) : null}
    </p>
  );
}

/** The applicant's category and the seat, asked as two facts, with whom the seat was set aside for. */
export function CategorySeatFields({ t, state, now }: { t: Translate; state: string | null; now?: { socialCategory?: string | null; seatKind?: string | null; seatShare?: string | null } }) {
  return (
    <>
      <SelectField name="socialCategory" required defaultValue={now?.socialCategory ?? ""} label={t("collegeOffice.socialCategory")}>
        <option value="">{t("collegeOffice.choose")}</option>
        {(categoriesOffered(state) ?? []).map((c) => (
          <option key={c} value={c}>
            {categoryWords(t, c)}
          </option>
        ))}
      </SelectField>
      <SelectField name="seatKind" required defaultValue={now?.seatKind ?? ""} label={t("collegeOffice.seatKind")}>
        <option value="">{t("collegeOffice.choose")}</option>
        {(seatKindsOffered(state) ?? []).map((k) => (
          <option key={k} value={k}>
            {seatWords(t, k)}
          </option>
        ))}
      </SelectField>
      <SelectField name="seatShare" defaultValue={now?.seatShare ?? ""} label={t("collegeOffice.seatShare")} hint={t("collegeOffice.seatShareHint")}>
        <option value="">{t("collegeOffice.seatShareNone")}</option>
        {SEAT_SHARES.map((s) => (
          <option key={s} value={s}>
            {shareWords(t, s)}
          </option>
        ))}
      </SelectField>
    </>
  );
}

/** A round's seats: a number for each kind of seat, and inside it, folded away, the numbers set aside. */
export function SeatPlanFields({ t, state }: { t: Translate; state: string | null }) {
  const kinds = seatKindsOffered(state) ?? SEAT_KINDS;
  return (
    <fieldset className="space-y-3 sm:col-span-3">
      <legend className="mb-1 text-sm font-medium">{t("collegeOffice.seatMatrix")}</legend>
      <div className="grid gap-3 sm:grid-cols-4">
        {kinds.map((k) => (
          <TextField key={k} name={`seat_${k}`} type="number" min={0} max={5000} label={seatWords(t, k)} />
        ))}
      </div>
      <details>
        <summary className="cursor-pointer text-sm text-accent-strong">{t("collegeOffice.seatPlanShares")}</summary>
        <p className="my-2 text-sm text-fg-muted">{t("collegeOffice.seatPlanSharesHint")}</p>
        <div className="space-y-3">
          {kinds.map((k) => (
            <fieldset key={k} className="grid gap-3 border-t border-border pt-2 sm:grid-cols-5">
              <legend className="text-sm">{seatWords(t, k)}</legend>
              {SEAT_SHARES.map((s) => (
                <TextField key={s} name={`seat_${k}/${s}`} type="number" min={0} max={5000} label={shareWords(t, s)} />
              ))}
            </fieldset>
          ))}
        </div>
      </details>
    </fieldset>
  );
}
