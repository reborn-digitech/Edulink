import Link from "next/link";
import type { Route } from "next";
import type { AntiRaggingRegister } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateTimeField } from "@/components/ui/date-time-field";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { Hidden, Table } from "@/components/college-office/parts";
import type { FormState } from "@/lib/form-state";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { roundTimeIn } from "@/lib/squad-rounds";

export type RoundRow = AntiRaggingRegister["rounds"][number];
type Action = (previous: FormState, form: FormData) => Promise<FormState>;

/** Where a round was: the hostel, or the place, with its own name where it has one. */
export function roundWhere(r: Pick<RoundRow, "hostelName" | "place" | "placeName">, t: Translate): string {
  if (!r.place) return r.hostelName;
  const place = t(`duties.antiRagging.place.${r.place}` as TranslationKey);
  return r.placeName ? t("duties.antiRagging.placeNamed", { place, name: r.placeName }) : place;
}

/** The squad's rounds as the hostel's desk and the squad's own page list them; `fix` is the page's address for the correction of one. */
export function RoundTable({ rounds, fix, t, when }: { rounds: readonly RoundRow[]; fix: string | null; t: Translate; when: (iso: string) => string }) {
  const notes = rounds.some((r) => r.note);
  const mine = fix !== null && rounds.some((r) => r.version);
  const a = "duties.antiRagging";
  return (
    <Table head={[t(`${a}.colWhen`), t(`${a}.colPlace`), t(`${a}.colMembers`), t(`${a}.colFound`), ...(notes ? [t(`${a}.colNote`)] : []), ...(mine ? [{ srOnly: t(`${a}.correct`) }] : [])]} testId="squad-rounds">
      {rounds.map((r) => (
        <tr key={r.id}>
          <td className="py-2 pr-3">{when(r.at)}</td>
          <td className="py-2 pr-3">{roundWhere(r, t)}</td>
          <td className="py-2 pr-3">{r.members}</td>
          <td className="py-2 pr-3">{r.flagged ? <Badge tone="warn">{t(`${a}.flagged`)}</Badge> : t(`${a}.nothingFound`)}</td>
          {notes ? <td className="whitespace-pre-line break-words py-2 pr-3">{r.note}</td> : null}
          {mine ? (
            <td className="py-2 pr-3">
              {r.version ? (
                <Link href={`${fix}?fix=${r.id}#round` as Route} aria-label={[t(`${a}.correct`), when(r.at), roundWhere(r, t)].join(", ")} className="inline-flex min-h-11 items-center text-accent-strong underline">
                  {t(`${a}.correct`)}
                </Link>
              ) : null}
            </td>
          ) : null}
        </tr>
      ))}
    </Table>
  );
}

/** One round written or, with `was`, corrected; a round without a finding can also be taken off. */
export function RoundForm({ places, me, was, back, zone, save, remove, t }: { places: { hostels: { id: string; name: string }[]; places: string[] }; me: string; was?: RoundRow; back: string; zone: string; save: Action; remove: Action; t: Translate }) {
  const a = "duties.antiRagging";
  return (
    <div id="round" tabIndex={-1} className="space-y-3">
      <ActionForm action={save} key={was?.id ?? "new"} className="grid gap-3 sm:grid-cols-2">
        <Hidden fields={{ back, id: was?.id, version: was?.version }} />
        <SelectField name="place" required label={t(`${a}.colPlace`)} defaultValue={was ? (was.place ? `p:${was.place}` : `h:${was.hostelId ?? ""}`) : ""}>
          <option value="">{t("collegeOffice.choose")}</option>
          {places.hostels.map((h) => (
            <option key={h.id} value={`h:${h.id}`}>
              {h.name}
            </option>
          ))}
          {places.places.map((p) => (
            <option key={p} value={`p:${p}`}>
              {t(`${a}.place.${p}` as TranslationKey)}
            </option>
          ))}
        </SelectField>
        <TextField name="placeName" maxLength={120} label={t(`${a}.fieldPlaceName`)} hint={t(`${a}.hintPlaceName`)} defaultValue={was?.placeName ?? ""} />
        <DateTimeField name="at" required label={t(`${a}.colWhen`)} defaultTime="" defaultValue={was ? roundTimeIn(was.at, zone) : undefined} />
        <TextField name="members" required minLength={3} maxLength={300} label={t(`${a}.colMembers`)} defaultValue={was?.members ?? me} />
        <TextAreaField name="note" maxLength={1000} rows={3} label={t(`${a}.colNote`)} hint={t(`${a}.hintNote`)} defaultValue={was?.note ?? ""} />
        <CheckboxField name="flagged" label={t("collegeOffice.flagRound")} description={t(`${a}.hintFlag`)} defaultChecked={was?.flagged} />
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit">{t(was ? `${a}.saveCorrection` : `${a}.logTitle`)}</Button>
          {was ? (
            <Button asChild variant="ghost">
              <Link href={back as Route}>{t(`${a}.backToRounds`)}</Link>
            </Button>
          ) : null}
        </div>
      </ActionForm>
      {was && !was.flagged ? (
        <ActionForm action={remove}>
          <Hidden fields={{ back, id: was.id }} />
          <ConfirmSubmit variant="ghost" confirm={t(`${a}.removeRoundAsk`)}>
            {t(`${a}.removeRound`)}
          </ConfirmSubmit>
        </ActionForm>
      ) : null}
    </div>
  );
}
