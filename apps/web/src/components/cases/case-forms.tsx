import { CASE_PARTS, CASE_STEPS, type CaseDetail } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateTimeField } from "@/components/ui/date-time-field";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { aboutAction, addPersonAction, addStepAction, findingAction, findPeopleAction, lateReasonAction, stepAsideAction } from "@/app/(app)/cases/actions";
import { Folded, stepPath, type Say } from "./parts";
import { MemberBoxes, PeoplePicker } from "./people-picker";

export const PAPER = "application/pdf,image/png,image/jpeg,image/webp,image/gif";
/** These have a form of their own. */
const OWN_FORM = ["HEARING", "MEMBER_LET_IN", "STEPPED_ASIDE"];
/** In the order of the committee's rules; what is refused before a step or a paper is said by the library. */
const FINDINGS = { HARASSMENT: ["PROVED", "NOT_PROVED", "FALSE_OR_MALICIOUS", "SETTLED", "ENDED_THREE_HEARINGS"], RAGGING: ["PROVED", "NOT_PROVED", "NO_SUBSTANCE"] } as const;

type Words = Pick<Say, "t" | "word">;
const CaseId = ({ id }: { id: string }) => <input type="hidden" name="caseId" value={id} />;
export const seatWords = (seat: string, s: Say) => (seat === "MEMBER" ? null : s.word(`iqac.committeeSeat.${seat}`));

/** What a member is on the committee, and that nobody signs in for a seat entered by name. */
export const memberDetail = (m: { seat: string; byName?: boolean }, s: Say) => [seatWords(m.seat, s), m.byName ? s.t("iqac.memberTyped") : null].filter(Boolean).join(", ") || null;

/** The people a step or an order can be about, each with what they are in the case, and which of them is a typed name. */
export function PersonOptions({ people, s }: { people: CaseDetail["people"]; s: Words }) {
  return (
    <>
      <option value="">{s.t("casePages.choose")}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {[p.name, s.word(`casePages.part.${p.part}`), ...(p.hasAccount ? [] : [s.t("casePages.noAccount")])].join(", ")}
        </option>
      ))}
    </>
  );
}

/** An account is added while names stand here typed: whose it is. Unanswered it is asked, as one person would stand here twice. */
export function WhichTyped({ people, s }: { people: CaseDetail["people"]; s: Words }) {
  const typed = people.filter((p) => !p.hasAccount && p.part !== "STEPPED_ASIDE");
  if (typed.length === 0) return null;
  return (
    <SelectField name="typedPartyId" label={s.t("casePages.typedWhich")} hint={s.t("casePages.typedWhichHint")} defaultValue="">
      <PersonOptions people={typed} s={s} />
      <option value="NOBODY">{s.t("casePages.typedFurther")}</option>
    </SelectField>
  );
}

/** What the reader may enter now, by the case's own `may`: whatever they may not is not offered. */
export function CaseForms({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  const may = (what: string) => c.may.includes(what);
  const steps = CASE_STEPS.filter((code) => may(code) && !OWN_FORM.includes(code));
  const members = (c.members ?? []).map((m) => ({ ...m, detail: memberDetail(m, s) }));
  const people = c.people.filter((p) => p.part !== "STEPPED_ASIDE");
  const parts = CASE_PARTS.filter((p) => p !== "STEPPED_ASIDE").map((code) => ({ code, label: s.word(`casePages.part.${code}`) }));
  return (
    <div className="space-y-3">
      {may("about") ? (
        <Folded title={t("casePages.aboutTitle")} intro={t("casePages.aboutIntro")} id="about">
          <ActionForm action={aboutAction} className="space-y-4">
            <CaseId id={c.id} />
            <PeoplePicker label={t("casePages.fieldPeople")} parts={parts.filter((p) => p.code === "COMPLAINED_OF")} find={findPeopleAction} />
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" name="noneOfThese" className="size-5 shrink-0 accent-[var(--accent)]" />
              {t("casePages.aboutNone")}
            </label>
            <Button type="submit">{t("casePages.saveAbout")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {steps.length > 0 ? (
        <Folded title={t("casePages.stepFormTitle")} intro={t("casePages.stepFormIntro")}>
          <ActionForm action={addStepAction} className="space-y-4">
            <CaseId id={c.id} />
            <SelectField name="code" label={t("casePages.fieldStep")} required defaultValue="">
              <option value="">{t("casePages.choose")}</option>
              {steps.map((code) => (
                <option key={code} value={code}>
                  {s.word(stepPath(c.kind, code))}
                </option>
              ))}
            </SelectField>
            <DateTimeField name="at" label={t("casePages.fieldAt")} required />
            {people.length > 0 ? (
              <SelectField name="partyId" label={t("casePages.fieldAbout")} hint={t("casePages.aboutHint")} defaultValue="">
                <PersonOptions people={people} s={s} />
              </SelectField>
            ) : null}
            <TextAreaField name="note" label={t("casePages.fieldNote")} hint={c.kind === "RAGGING" && may("COPY_SENT") ? `${s.word(stepPath(c.kind, "COPY_SENT"))}: ${t("casePages.toldHint")}` : undefined} maxLength={4000} />
            <FileField name="file" label={t("casePages.fieldPaper")} accept={PAPER} />
            <Button type="submit">{t("casePages.saveStep")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {may("HEARING") ? (
        <Folded title={t("casePages.hearingTitle")}>
          <ActionForm action={addStepAction} className="space-y-4">
            <CaseId id={c.id} />
            <input type="hidden" name="code" value="HEARING" />
            <DateTimeField name="at" label={t("casePages.fieldAt")} required />
            <MemberBoxes label={t("casePages.fieldSat")} members={members.filter((m) => !m.waits)} empty={t("casePages.noMembers")} />
            <TextAreaField name="note" label={t("casePages.fieldNote")} maxLength={4000} />
            <FileField name="file" label={t("casePages.fieldPaper")} accept={PAPER} />
            <Button type="submit">{t("casePages.saveHearing")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {may("MEMBER_LET_IN") && members.some((m) => m.waits) ? (
        <Folded title={t("casePages.letInTitle")} intro={t("casePages.letInIntro")}>
          <ActionForm action={addStepAction} className="space-y-4">
            <CaseId id={c.id} />
            <input type="hidden" name="code" value="MEMBER_LET_IN" />
            <MemberBoxes label={t("casePages.fieldLetIn")} members={members.filter((m) => m.waits)} empty={t("casePages.noMembers")} />
            <Button type="submit">{t("casePages.saveLetIn")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {may("finding") ? (
        <Folded title={t("casePages.findingTitle")} intro={t("casePages.findingIntro")}>
          <ActionForm action={findingAction} className="space-y-4">
            <CaseId id={c.id} />
            <SelectField name="finding" label={t("casePages.labelFinding")} required defaultValue="">
              <option value="">{t("casePages.choose")}</option>
              {FINDINGS[c.kind === "RAGGING" ? "RAGGING" : "HARASSMENT"].map((code) => (
                <option key={code} value={code}>
                  {s.word(`caseWork.finding.${code}`)}
                </option>
              ))}
              {c.finding ? <option value="NONE">{t("casePages.findingNone")}</option> : null}
            </SelectField>
            <TextAreaField name="note" label={t("casePages.fieldReasons")} maxLength={4000} />
            <Button type="submit">{t("casePages.saveFinding")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {may("late") ? (
        <Folded title={t("casePages.lateTitle")}>
          <ActionForm action={lateReasonAction} className="space-y-4">
            <CaseId id={c.id} />
            <TextAreaField name="reason" label={t("casePages.fieldReasons")} required maxLength={2000} />
            <Button type="submit">{t("casePages.saveLate")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {may("people") ? (
        <Folded title={t("casePages.addPersonTitle")} intro={t("casePages.addPersonIntro")}>
          <ActionForm action={addPersonAction} className="space-y-4">
            <CaseId id={c.id} />
            <PeoplePicker label={t("casePages.addPersonTitle")} parts={parts} most={1} find={findPeopleAction} />
            <WhichTyped people={c.people} s={s} />
            <Button type="submit">{t("casePages.savePerson")}</Button>
          </ActionForm>
        </Folded>
      ) : null}
      {may("STEPPED_ASIDE") ? (
        <Folded title={t("casePages.asideTitle")} intro={t("casePages.asideIntro")}>
          <ActionForm action={stepAsideAction} className="space-y-4">
            <CaseId id={c.id} />
            <TextAreaField name="note" label={t("casePages.asideNote")} maxLength={4000} />
            <ConfirmSubmit variant="danger" confirm={t("casePages.asideAsk")}>
              {t("casePages.asideButton")}
            </ConfirmSubmit>
          </ActionForm>
        </Folded>
      ) : null}
    </div>
  );
}
