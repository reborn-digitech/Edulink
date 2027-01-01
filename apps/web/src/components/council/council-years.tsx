import { UsersThreeIcon } from "@phosphor-icons/react/ssr";
import { COUNCIL_CHOSEN, COUNCIL_SEATS, type CouncilRecord, type CouncilYear } from "@edulink/contracts";
import { removeCouncilAction, saveCouncilAction } from "@/app/(app)/bulletin/council/actions";
import { day, keyed } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { seatBeside } from "@/lib/council-seat";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";

type Said = { t: Translate; locale: Locale };
/** Empty posts beside those already written; saving gives as many again. */
const BLANK = 3;

/** A college's councils (24 Dec 2026), the newest year first, for the office, which keeps them, and the principal; and the students on the other committees. */
export function CouncilYears({ record, canKeep, t, locale }: Said & { record: CouncilRecord; canKeep: boolean }) {
  const tt = keyed(t);
  const s = { t, locale };
  return (
    <>
      <Card>
        <CardHeader icon={<UsersThreeIcon weight="duotone" className="size-5" />} title={t("councilNotices.yearsTitle")} description={t("councilNotices.yearsBody")} />
        <CardBody className="space-y-4 text-sm">
          {record.years.length === 0 ? <p className="text-fg-muted">{t("councilNotices.noYears")}</p> : null}
          {record.years.map((y) => (
            <section key={y.id} className="space-y-2 border-b border-border pb-4 last:border-0 last:pb-0">
              <h3 className="font-semibold text-fg">
                {y.name} · {spanOf(y, s)} {y.current ? <Badge tone="ok">{t("councilNotices.sitsToday")}</Badge> : null}
              </h3>
              {!y.termFrom && canKeep ? <p className="text-fg-muted">{t("councilNotices.noYearHint")}</p> : null}
              <ul className="list-disc space-y-1 pl-5">
                {y.members.map((m, i) => (
                  <li key={i}>
                    {[m.name, m.role, seatBeside(t, m), m.left ? t("councilNotices.memberLeft") : "", m.membershipId ? "" : t("councilNotices.noAccount")].filter(Boolean).join(" · ")}
                  </li>
                ))}
              </ul>
              {y.emptySeats ? (
                <p role="note" className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2">
                  {t("councilNotices.emptySeats", { seats: y.emptySeats.map((x) => tt("councilNotices.seat." + x)).join("; ") })}
                </p>
              ) : null}
              {y.election ? (
                <div>
                  <p>{t("councilNotices.chosenOn", { how: tt("councilNotices.how." + y.election.how), date: day(y.election.heldOn, locale) })}</p>
                  <ul className="list-disc space-y-1 pl-5">
                    {y.election.posts.map((p, i) => (
                      <li key={i}>
                        {p.post}: {p.candidates.map((x) => [x.name, x.votes === null ? "" : t("councilNotices.votes", { n: x.votes }), x.elected ? t("councilNotices.elected") : ""].filter(Boolean).join(", ")).join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {canKeep ? (
                <details>
                  <summary className="cursor-pointer text-accent-strong">{t("councilNotices.changeYear")}</summary>
                  <div className="space-y-3 pt-3">
                    {/* Keyed on what is stored: the boxes and the version start again from it after a save. */}
                    <CouncilForm key={y.version} y={y} s={s} />
                    <ActionForm action={removeCouncilAction}>
                      <input type="hidden" name="councilId" value={y.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("councilNotices.removeAsk", { name: `${y.name}, ${spanOf(y, s)}` })}>
                        {t("councilNotices.removeYear")}
                      </ConfirmSubmit>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </section>
          ))}
          {canKeep ? (
            <details>
              <summary className="cursor-pointer text-accent-strong">{t("councilNotices.newYear")}</summary>
              <div className="space-y-3 pt-3">
                <p className="text-fg-muted">{t("councilNotices.newYearBody")}</p>
                <CouncilForm key={record.years.length} s={s} name={record.years[0]?.name ?? t("councilNotices.defaultName")} />
              </div>
            </details>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<UsersThreeIcon weight="duotone" className="size-5" />} title={t("councilNotices.otherBodies")} description={t("councilNotices.otherBodiesBody")} />
        <CardBody>
          {record.otherBodies.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("councilNotices.noOtherBodies")}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {record.otherBodies.map((b, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="font-medium text-fg">{b.name}</span>
                  <span className="text-fg-muted">{[b.committee, b.from ? t("councilNotices.since", { date: day(b.from, locale) }) : "", b.to ? t("councilNotices.until", { date: day(b.to, locale) }) : ""].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}

const spanOf = (y: Pick<CouncilYear, "termFrom" | "termTo">, { t, locale }: Said) => (y.termFrom && y.termTo ? t("councilNotices.yearSpan", { from: day(y.termFrom, locale), to: day(y.termTo, locale) }) : t("councilNotices.noYear"));
/** A person as the box takes them back: the student code, or the name after a star. */
const lineOf = (p: { code: string | null; name: string }, rest: string | number | null) => [p.code ?? `* ${p.name}`, ...(rest === null || rest === "" ? [] : [rest])].join(", ");

function CouncilForm({ y, name, s: { t } }: { y?: CouncilYear; name?: string; s: Said }) {
  const tt = keyed(t);
  const posts = [...(y?.election?.posts ?? []), ...Array.from({ length: BLANK }, () => null)];
  const seated = (seat: string | null) => (y?.members ?? []).filter((m) => m.seat === seat).map((m) => lineOf(m, m.role)).join("\n");
  return (
    <ActionForm action={saveCouncilAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="seats" value="1" />
      {y ? <input type="hidden" name="councilId" value={y.id} /> : null}
      {y ? <input type="hidden" name="version" value={y.version} /> : null}
      <TextField label={t("councilNotices.fieldName")} name="name" required minLength={3} maxLength={120} defaultValue={y?.name ?? name} className="sm:col-span-2" />
      <DateField label={t("councilNotices.termFrom")} name="termFrom" required defaultValue={y?.termFrom ?? undefined} />
      <DateField label={t("councilNotices.termTo")} name="termTo" required defaultValue={y?.termTo ?? undefined} />
      <p className="text-fg-muted sm:col-span-2">{t("councilNotices.seatsHint")}</p>
      {[...COUNCIL_SEATS, null].map((seat) => (
        <TextAreaField key={seat ?? "NONE"} label={tt("councilNotices.seat." + (seat ?? "NONE"))} hint={seat === "BY_LOT" ? t("councilNotices.byLotHint") : undefined} name={`seat_${seat ?? "NONE"}`} rows={seat === "CLASS" ? 6 : 2} defaultValue={seated(seat)} />
      ))}
      <p className="border-t border-border pt-3 font-medium sm:col-span-2">{t("councilNotices.chosenTitle")}</p>
      <DateField label={t("councilNotices.chosenDay")} name="heldOn" defaultValue={y?.election?.heldOn} />
      <SelectField label={t("councilNotices.chosenHow")} name="how" defaultValue={y?.election?.how ?? "VOTE"}>
        {COUNCIL_CHOSEN.map((h) => (
          <option key={h} value={h}>
            {tt("councilNotices.how." + h)}
          </option>
        ))}
      </SelectField>
      <p className="text-fg-muted sm:col-span-2">{t("councilNotices.postsHint")}</p>
      <input type="hidden" name="postRows" value={posts.length} />
      {posts.map((p, i) => (
        <fieldset key={i} className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
          <TextField label={t("councilNotices.post")} name={`post${i}`} maxLength={120} defaultValue={p?.post} />
          {([["elected", true], ["others", false]] as const).map(([box, elected]) => (
            <TextAreaField key={box} label={t(elected ? "councilNotices.electedField" : "councilNotices.othersField")} name={`${box}${i}`} rows={2} defaultValue={p?.candidates.filter((x) => x.elected === elected).map((x) => lineOf(x, x.votes)).join("\n")} />
          ))}
        </fieldset>
      ))}
      <div className="sm:col-span-2">
        <Button type="submit" size="sm">
          {t("councilNotices.saveCouncil")}
        </Button>
      </div>
    </ActionForm>
  );
}
