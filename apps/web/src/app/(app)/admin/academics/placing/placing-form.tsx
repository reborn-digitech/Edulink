"use client";

import { useRef, useState, useTransition } from "react";
import { SEAT_SHARES, type Placing, type PlacingResult, type PlacingRow } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { TD, TH } from "@/components/module-flash";
import { useToast } from "@/components/ui/toast";
import { categoryWords, isReservedSeat, seatWords, shareWords } from "@/lib/category-seat";
import { useLocale, useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { useRouter } from "@/lib/navigation";
import { readSpreadsheet, SPREADSHEET_ACCEPT } from "@/lib/spreadsheet-client";
import { placeStudentsAction, placingSheetAction, type PlacingActionResult } from "./actions";

const NOBODY = "NONE";
const EMPTY = { socialCategory: "", seatKind: "", seatShare: "", quota: "" };
type Answers = typeof EMPTY;

/** The list with a tick beside each student, the answers for those ticked, and the sheet. Nothing is saved before it has been shown. */
export function PlacingForm({ desk, canEdit, query }: { desk: Placing; canEdit: boolean; query: string }) {
  const t = useT();
  const [chosen, setChosen] = useState<string[]>([]);
  const here = desk.rows.map((r) => r.studentMembershipId);
  // A page turned or a list filtered again leaves nobody ticked who is no longer seen.
  const ticked = chosen.filter((id) => here.includes(id));
  const all = here.length > 0 && ticked.length === here.length;
  return (
    <div className="space-y-6">
      {desk.rows.length === 0 ? (
        <EmptyState className="border-0 bg-transparent py-4" title={t("collegeOffice.placingNone")} description={t("collegeOffice.placingNoneBody")} />
      ) : (
        <TableScroll>
          <table className="w-full text-sm" data-testid="placing-list">
            <thead>
              <tr className="border-b border-border">
                {canEdit ? (
                  <th scope="col" className={TH}>
                    <input type="checkbox" className="size-5" aria-label={t("collegeOffice.placingTickAll")} checked={all} onChange={() => setChosen(all ? [] : here)} />
                  </th>
                ) : null}
                <th scope="col" className={TH}>{t("collegeOffice.placingName")}</th>
                <th scope="col" className={TH}>{t("collegeOffice.placingProgramme")}</th>
                <th scope="col" className={TH}>{t("collegeOffice.feeGroup")}</th>
                <th scope="col" className={TH}>{t("collegeOffice.socialCategory")}</th>
                <th scope="col" className={TH}>{t("collegeOffice.seatKind")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {desk.rows.map((r) => (
                <tr key={r.studentMembershipId}>
                  {canEdit ? (
                    <td className={TD}>
                      <input type="checkbox" className="size-5" aria-label={t("collegeOffice.placingTick", { name: r.name })} checked={ticked.includes(r.studentMembershipId)} onChange={(e) => setChosen(e.target.checked ? [...ticked, r.studentMembershipId] : ticked.filter((id) => id !== r.studentMembershipId))} />
                    </td>
                  ) : null}
                  <ListCells row={r} />
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {canEdit ? (
        <>
          {ticked.length > 0 ? <Fill key={ticked.join()} desk={desk} chosen={ticked} done={() => setChosen([])} /> : <p className="text-sm text-fg-muted">{t("collegeOffice.placingFormBody")}</p>}
          <FromSheet query={query} />
        </>
      ) : (
        <p className="text-sm text-fg-muted">{t("collegeOffice.placingReadOnly")}</p>
      )}
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <span className="block text-xs text-fg-muted">{children}</span>;

function ListCells({ row: r }: { row: PlacingRow }) {
  const t = useT();
  return (
    <>
      <td className={TD}>
        <span className="font-medium text-fg">{r.name}</span> <span className="text-fg-muted">{r.studentCode ?? ""}</span>
        {r.left ? <Note>{t("collegeOffice.placingLeft")}</Note> : null}
      </td>
      <td className={TD}>
        {r.programmeCode ? `${r.programmeCode}, ${r.yearOfEntry ?? ""}` : "—"}
        {!r.enrolled ? <Note>{t(r.back ? "collegeOffice.placingBack" : r.hasSeat || r.left ? "collegeOffice.placingNotEnrolled" : "collegeOffice.placingNoSeatYet")}</Note> : null}
        {r.seatProgrammeCode ? <Note>{t("collegeOffice.placingSeatElsewhere", { programme: r.seatProgrammeCode })}</Note> : null}
      </td>
      <td className={TD}>{r.feeGroup ? t(`collegeOffice.cat${r.feeGroup}` as TranslationKey) : "—"}</td>
      <td className={TD}>
        {categoryWords(t, r.socialCategory)}
        {r.recordedAs ? <Note>{t("collegeOffice.placingRecordedAs", { word: r.recordedAs })}</Note> : null}
        {r.ewsYes ? <Note>{t("collegeOffice.placingEwsYes")}</Note> : null}
        {r.differs ? <Note>{t("collegeOffice.placingDiffers")}</Note> : null}
      </td>
      <td className={TD}>
        {seatWords(t, r.seatKind)}
        {r.seatShare ? <Note>{shareWords(t, r.seatShare)}</Note> : null}
      </td>
    </>
  );
}

/** Asks what would change, shows it, and saves the very answers that were shown. */
function useShownFirst(call: (preview: boolean) => Promise<PlacingActionResult>, done: () => void) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [shown, setShown] = useState<PlacingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (preview: boolean) =>
    start(async () => {
      setError(null);
      const r = await call(preview);
      if (!r.ok) {
        setError(t(r.errorKey, r.errorVars));
        return;
      }
      if (preview) return setShown(r.result);
      const { placed, changed, unchanged, refused } = r.result;
      toast({ tone: refused.length ? "warn" : "ok", title: t("collegeOffice.placingDone", { placed, changed, unchanged, refused: refused.length }) });
      // What was refused stays in sight, with its reasons.
      setShown(refused.length ? r.result : null);
      router.refresh();
      if (!refused.length) done();
    });
  return { pending, shown, error, run, forget: () => { setShown(null); setError(null); } };
}

function Fill({ desk, chosen, done }: { desk: Placing; chosen: string[]; done: () => void }) {
  const t = useT();
  const one = chosen.length === 1 ? desk.rows.find((r) => r.studentMembershipId === chosen[0]) : undefined;
  const offered = desk.categories ?? [];
  const [a, setA] = useState<Answers>(() => (one ? { socialCategory: offered.includes(one.socialCategory ?? "") ? one.socialCategory! : "", seatKind: desk.seatKinds.includes(one.seatKind ?? "") ? one.seatKind! : "", seatShare: one.seatKind ? (one.seatShare ?? NOBODY) : "", quota: one.quota === "CAP" || one.quota === "INSTITUTE" ? one.quota : "" } : EMPTY));
  const [feeGroupToo, setFeeGroupToo] = useState(false);
  // For one student it may be corrected as well, unless an admission round says it.
  const asksRound = (one ? !one.quotaOfRound : chosen.some((id) => !desk.rows.find((r) => r.studentMembershipId === id)?.enrolled)) && (a.seatKind === "OPEN" || isReservedSeat(a.seatKind));
  const shownFirst = useShownFirst(
    (preview) =>
      placeStudentsAction({
        preview,
        students: chosen.map((studentMembershipId) => ({
          studentMembershipId,
          ...(a.socialCategory ? { socialCategory: a.socialCategory } : {}),
          ...(a.seatKind ? { seatKind: a.seatKind } : {}),
          ...(a.seatShare ? { seatShare: a.seatShare === NOBODY ? null : a.seatShare } : {}),
          ...(asksRound && a.quota ? { quota: a.quota } : {}),
          ...(one?.feeGroupOpen && feeGroupToo ? { feeGroupToo: true } : {}),
        })),
      }),
    done,
  );
  const set = (name: keyof Answers) => (e: { target: { value: string } }) => {
    shownFirst.forget();
    setA((was) => ({ ...was, [name]: e.target.value }));
  };
  return (
    <section className="space-y-4 rounded-[var(--radius-md)] border border-border p-4" data-testid="placing-fill">
      <div>
        <h2 className="font-semibold text-fg">{one ? one.name : t("collegeOffice.placingFormTitle")}</h2>
        <p className="text-sm text-fg-muted">{one ? null : t("collegeOffice.placingChosen", { n: chosen.length })}</p>
      </div>
      {desk.categories === null ? <p className="text-sm font-medium text-fg">{t("collegeOffice.stateFirst")}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t("collegeOffice.socialCategory")} value={a.socialCategory} onChange={set("socialCategory")}>
          <option value="">{t("collegeOffice.placingLeaveAsIs")}</option>
          {offered.map((c) => <option key={c} value={c}>{categoryWords(t, c)}</option>)}
        </SelectField>
        <SelectField label={t("collegeOffice.seatKind")} value={a.seatKind} onChange={set("seatKind")}>
          <option value="">{t("collegeOffice.placingLeaveAsIs")}</option>
          {desk.seatKinds.map((k) => <option key={k} value={k}>{seatWords(t, k)}</option>)}
        </SelectField>
        <SelectField label={t("collegeOffice.seatShare")} hint={t("collegeOffice.seatShareHint")} value={a.seatShare} onChange={set("seatShare")}>
          <option value="">{t("collegeOffice.placingLeaveAsIs")}</option>
          <option value={NOBODY}>{t("collegeOffice.seatShareNone")}</option>
          {SEAT_SHARES.map((s) => <option key={s} value={s}>{shareWords(t, s)}</option>)}
        </SelectField>
        {asksRound ? (
          <SelectField label={t("collegeOffice.placingRound")} hint={t("collegeOffice.placingRoundHint")} required value={a.quota} onChange={set("quota")}>
            <option value="">{t("collegeOffice.choose")}</option>
            <option value="CAP">{t("collegeOffice.placingRoundCAP")}</option>
            <option value="INSTITUTE">{t("collegeOffice.placingRoundINSTITUTE")}</option>
          </SelectField>
        ) : null}
      </div>
      {one?.feeGroupOpen ? (
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5" checked={feeGroupToo} onChange={(e) => { shownFirst.forget(); setFeeGroupToo(e.target.checked); }} />
          <span>
            <span className="block font-medium text-fg">{t("collegeOffice.placingFeeGroupToo")}</span>
            <span className="text-fg-muted">{t("collegeOffice.placingFeeGroupTooHint")}</span>
          </span>
        </label>
      ) : null}
      <Shown {...shownFirst} ready={Boolean(a.socialCategory || a.seatKind || a.seatShare)} />
    </section>
  );
}

function FromSheet({ query }: { query: string }) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const shownFirst = useShownFirst((preview) => placingSheetAction({ text, preview }), () => setText(""));
  const take = (value: string) => {
    shownFirst.forget();
    setUnreadable(null);
    setText(value);
  };
  async function readFile(picked: File) {
    if (picked.size > 2 * 1024 * 1024) return setUnreadable(t("invites.fileTooBig"));
    const content = await readSpreadsheet(picked);
    if (content === null) return setUnreadable(t("invites.fileUnreadable"));
    take(content);
  }
  return (
    <section className="space-y-4 rounded-[var(--radius-md)] border border-border p-4" data-testid="placing-sheet">
      <div>
        <h2 className="font-semibold text-fg">{t("collegeOffice.placingSheetTitle")}</h2>
        <p className="text-sm text-fg-muted">{t("collegeOffice.placingSheetBody")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary"><a href={`/api/v1/academics/placing/sheet${query}`} download>{t("collegeOffice.placingSheetDownload")}</a></Button>
        <Button type="button" variant="secondary" onClick={() => file.current?.click()}>{t("collegeOffice.placingSheetFile")}</Button>
        <input ref={file} type="file" accept={SPREADSHEET_ACCEPT} className="sr-only" tabIndex={-1} aria-label={t("collegeOffice.placingSheetFile")} onChange={(e) => { const picked = e.target.files?.[0]; if (picked) void readFile(picked); e.target.value = ""; }} />
      </div>
      {unreadable ? <p role="alert" className="text-sm font-medium text-danger">{unreadable}</p> : null}
      <TextAreaField label={t("collegeOffice.placingSheetText")} rows={6} value={text} onChange={(e) => take(e.target.value)} />
      <Shown {...shownFirst} ready={text.trim() !== ""} />
    </section>
  );
}

const SEEN = 50;
function Shown({ pending, shown, error, run, ready }: ReturnType<typeof useShownFirst> & { ready: boolean }) {
  const t = useT();
  const locale = useLocale();
  const writes = shown?.preview === true && shown.placed + shown.changed > 0;
  return (
    <div className="space-y-3" aria-live="polite">
      {error ? <p role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
      {shown ? (
        <div className="space-y-2" data-testid="placing-shown">
          <h3 className="font-medium text-fg">{t(shown.preview ? "collegeOffice.placingPreviewTitle" : "collegeOffice.placingSavedTitle")}</h3>
          <p className="text-sm">{t(shown.preview ? "collegeOffice.placingPreviewCounts" : "collegeOffice.placingDone", { placed: shown.placed, changed: shown.changed, unchanged: shown.unchanged, refused: shown.refused.length })}</p>
          {shown.preview && shown.lines.length ? (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("collegeOffice.placingName")}</th>
                    <th scope="col" className={TH}>{t("collegeOffice.socialCategory")}</th>
                    <th scope="col" className={TH}>{t("collegeOffice.seatKind")}</th>
                    <th scope="col" className={TH}>{t("collegeOffice.feeGroup")}</th>
                    <th scope="col" className={TH}>{t("collegeOffice.placingFee")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.lines.slice(0, SEEN).map((l) => (
                    <tr key={l.studentMembershipId}>
                      <td className={TD}>
                        <span className="font-medium text-fg">{l.name}</span> <span className="text-fg-muted">{l.studentCode ?? ""}</span>
                        {l.changes.includes("ENROLMENT") ? <Note>{t("collegeOffice.placingWillEnrol")}</Note> : null}
                      </td>
                      <td className={TD}>{categoryWords(t, l.socialCategory)}</td>
                      <td className={TD}>
                        {seatWords(t, l.seatKind)}
                        {l.seatShare ? <Note>{shareWords(t, l.seatShare)}</Note> : null}
                        {l.otherGroup ? <Note>{t("collegeOffice.placingOtherGroup")}</Note> : null}
                      </td>
                      <td className={TD}>{l.feeGroup ? t(`collegeOffice.cat${l.feeGroup}` as TranslationKey) : "—"}</td>
                      <td className={TD}>
                        {l.feeName !== null && l.feePaise !== null ? t("collegeOffice.placingFeeLine", { name: l.feeName, amount: formatPaise(l.feePaise, locale) }) : l.feeGroup ? t(l.seatFirst ? "collegeOffice.placingFeeNoSeat" : "collegeOffice.placingFeeNone") : "—"}
                        {l.feeStays ? <Note>{t("collegeOffice.placingFeeStays")}</Note> : null}
                        {l.feeMoves ? <Note>{t("collegeOffice.placingFeeMoves")}</Note> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          ) : null}
          {shown.preview && shown.lines.length > SEEN ? <p className="text-sm text-fg-muted">{t("collegeOffice.placingAndMore", { n: shown.lines.length - SEEN })}</p> : null}
          {shown.refused.length ? (
            <div>
              <h4 className="text-sm font-medium text-fg">{t("collegeOffice.placingRefusedTitle")}</h4>
              <ul className="max-h-64 overflow-y-auto text-sm">
                {shown.refused.map((r, i) => <li key={i}>{r.line === null ? `${r.name ?? ""}: ${r.reason}` : t("collegeOffice.placingRefusedLine", { line: r.line, name: r.name ? `${r.name}.` : "", reason: r.reason })}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={writes ? "secondary" : "primary"} disabled={!ready || pending} loading={pending && !writes} onClick={() => run(true)}>{t("collegeOffice.placingCheck")}</Button>
        {writes ? <Button type="button" loading={pending} onClick={() => run(false)} data-testid="placing-save">{t("collegeOffice.placingSave")}</Button> : null}
      </div>
    </div>
  );
}
