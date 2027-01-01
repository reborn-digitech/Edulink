import type { ReactNode } from "react";
import { TEACHER_APPROVAL_TYPES, TEACHER_CREDENTIAL_KINDS, type CredentialTeacher, type TeacherCredentialKind, type TeacherCredentialView } from "@edulink/contracts";
import { addCredentialAction, changeCredentialAction, endCredentialAction, leavingCredentialAction, renewCredentialAction, reopenCredentialAction } from "@/app/(app)/admin/faculty-records/credentials/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX, BESIDE_BUTTON } from "@/components/ui/field-class";
import { FileField } from "@/components/ui/file-field";
import { formatDateKey } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

type Said = { t: Translate; locale: string };
type Row = TeacherCredentialView;
const DAY = { day: "numeric", month: "short", year: "numeric" } as const;
const TONE = { PROPOSED: "neutral", HOLDS: "ok", ENDING: "warn", LAPSED: "danger", ENDED: "neutral" } as const;
const GRID = "grid gap-3 sm:grid-cols-3";
const LETTER = "application/pdf,image/*";
/** What a number of AICTE's and a council's registration call their paper, where it is not a university's letter. */
const OWN_WORDS = {
  UNIVERSITY_APPROVAL: null,
  AICTE_FACULTY_ID: { numberField: "teacherCredential.aicte.numberField", numberHint: "teacherCredential.aicte.numberHint", joinedField: "teacherCredential.aicte.joinedField", fileField: "teacherCredential.aicte.fileField", fileAgain: "teacherCredential.aicte.fileAgain", dropFile: "teacherCredential.aicte.dropFile", openLetter: "teacherCredential.aicte.openLetter" },
  COUNCIL_REGISTRATION: { numberField: "teacherCredential.council.numberField", numberHint: "teacherCredential.council.numberHint", issuedField: "teacherCredential.council.issuedField", untilHint: "teacherCredential.council.untilHint", fileField: "teacherCredential.council.fileField", fileAgain: "teacherCredential.council.fileAgain", dropFile: "teacherCredential.council.dropFile", openLetter: "teacherCredential.council.openLetter", issuedLine: "teacherCredential.council.issuedLine", renew: "teacherCredential.council.renew", renewHint: "teacherCredential.council.renewHint", renewSave: "teacherCredential.council.renewSave" },
} as const;
type Worded = "numberField" | "numberHint" | "joinedField" | "issuedField" | "untilHint" | "fileField" | "fileAgain" | "dropFile" | "openLetter" | "issuedLine" | "renew" | "renewHint" | "renewSave";
/** The word by the kind of what is entered: its own, or the letter's. */
const wordOf = (kind: TeacherCredentialKind, word: Worded) => (OWN_WORDS[kind] as Partial<Record<Worded, TranslationKey>> | null)?.[word] ?? (`teacherCredential.${word}` as const);

/** One teacher's approvals, AICTE number and registrations: the office's to write, the teacher's and the principal's to read. */
export function TeacherCredentialList({ t, locale, p, canWrite, university }: Said & { p: CredentialTeacher; canWrite: boolean; university: string | null }) {
  const open = p.rows.filter((r) => r.state !== "ENDED");
  const closed = p.rows.filter((r) => r.state === "ENDED");
  const line = (r: Row) => <Entry key={r.id} t={t} locale={locale} p={p} r={r} canWrite={canWrite} />;
  return (
    <div className="space-y-3 text-sm" data-testid={`credentials-${p.membershipId}`}>
      {open.length ? <ul className="divide-y divide-border">{open.map(line)}</ul> : <p className="text-fg-muted">{t(canWrite ? "teacherCredential.none" : "teacherCredential.noneRead")}</p>}
      {closed.length ? (
        <Fold label={t("teacherCredential.closedTitle", { n: closed.length })}>
          <ul className="divide-y divide-border">{closed.map(line)}</ul>
        </Fold>
      ) : null}
      {canWrite && !p.leftOn ? (
        <div className="space-y-1 border-t border-border pt-2">
          {TEACHER_CREDENTIAL_KINDS.map((kind) => (
            <Fold key={kind} label={t(`teacherCredential.add.${kind}`)}>
              <ActionForm action={addCredentialAction} className={GRID}>
                <Hidden of={{ membershipId: p.membershipId, kind }} />
                <Boxes t={t} kind={kind} university={university} />
              </ActionForm>
            </Fold>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Fold({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="open:order-last open:basis-full">
      <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong">{label}</summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}
const Hidden = ({ of }: { of: Record<string, string> }) => <>{Object.entries(of).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;

/** What the row is and until when, in one word on its badge. */
function standing(t: Translate, day: (key: string) => string, r: Row): string {
  if (r.state === "ENDED") return t(`teacherCredential.ended.${r.endedReason ?? "NO_LONGER"}`, { date: r.endedOn ? day(r.endedOn) : "" });
  if (r.state === "PROPOSED") return t("teacherCredential.stateProposed", { date: r.proposalSentOn ? day(r.proposalSentOn) : "" });
  if (r.validUntil === null) return t("teacherCredential.stateNoEnd");
  return t(r.state === "LAPSED" ? "teacherCredential.stateLapsed" : "teacherCredential.stateUntil", { date: day(r.validUntil) });
}

function Entry({ t, locale, p, r, canWrite }: Said & { p: CredentialTeacher; r: Row; canWrite: boolean }) {
  const day = (key: string) => formatDateKey(key, DAY, locale);
  const named = { id: r.id, version: r.version };
  const site = r.kind !== "UNIVERSITY_APPROVAL" && r.number !== null && r.state !== "ENDED";
  const facts = [
    r.number ? t("teacherCredential.numberLine", { number: r.number }) : null,
    r.issuedOn ? t(wordOf(r.kind, "issuedLine"), { date: day(r.issuedOn) }) : null,
    r.number && r.proposalSentOn ? t("teacherCredential.sentLine", { date: day(r.proposalSentOn) }) : null,
    r.portalJoinedOn ? t("teacherCredential.joinedLine", { date: day(r.portalJoinedOn) }) : null,
    r.portalLeftOn ? t("teacherCredential.leftLine", { date: day(r.portalLeftOn) }) : null,
  ].filter(Boolean);
  const openEnded = r.kind === "UNIVERSITY_APPROVAL" && r.state === "HOLDS" && r.validUntil === null && r.approvalType !== "FULL";
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words">
          <span className="font-medium text-fg">{[t(`teacherCredential.kind.${r.kind}`), r.kind === "AICTE_FACULTY_ID" ? null : r.body, r.subject].filter(Boolean).join(", ")}</span>
          <span className="block text-fg-muted">{[r.approvalType ? t(`teacherCredential.type.${r.approvalType}`) : null, ...facts].filter(Boolean).join(" · ")}</span>
        </div>
        <Badge tone={r.replaced ? "neutral" : TONE[r.state]}>{standing(t, day, r)}</Badge>
      </div>
      {r.replaced ? <p className="text-fg-muted">{t("teacherCredential.replaced")}</p> : null}
      {openEnded ? <Waits t={t} can={canWrite && !p.leftOn} write="teacherCredential.noEndWarn" read="teacherCredential.noEndRead" /> : null}
      {r.kind === "AICTE_FACULTY_ID" && site && !p.leftOn && r.portalJoinedOn === null ? <Waits t={t} can={canWrite} write="teacherCredential.joiningWaits" read="teacherCredential.joiningNotYet" /> : null}
      {p.leftOn && site && r.portalLeftOn === null ? <Waits t={t} can={canWrite} write="teacherCredential.leavingWaits" read="teacherCredential.leavingNotYet" /> : null}
      {r.fileId ? (
        <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/api/files/${encodeURIComponent(r.fileId)}`} target="_blank" rel="noreferrer">
          {t(wordOf(r.kind, "openLetter"))}
        </a>
      ) : null}
      {canWrite && !p.leftOn && r.state !== "ENDED" ? (
        <div className="flex flex-wrap items-start gap-x-4">
          <Fold label={t(r.state === "PROPOSED" ? "teacherCredential.answer" : "teacherCredential.change")}>
            <ActionForm action={changeCredentialAction} className={GRID}>
              <Hidden of={named} />
              <Boxes t={t} kind={r.kind} r={r} university={null} />
            </ActionForm>
          </Fold>
          {/* AICTE's number does not end, so there is no newer one to write in its place. */}
          {r.state === "PROPOSED" || (r.kind === "AICTE_FACULTY_ID" && r.validUntil === null) ? null : (
            <Fold label={t(wordOf(r.kind, "renew"))}>
              <ActionForm action={renewCredentialAction} className={GRID}>
                <Hidden of={named} />
                <p className="text-fg-muted sm:col-span-3">{t(wordOf(r.kind, "renewHint"))}</p>
                <Letter t={t} kind={r.kind} number={r.number} type={r.approvalType} renews={r} />
                <Save label={t(wordOf(r.kind, "renewSave"))} />
              </ActionForm>
            </Fold>
          )}
          <Fold label={t("teacherCredential.close")}>
            <ActionForm action={endCredentialAction} className="space-y-2">
              <Hidden of={named} />
              <SelectField name="reason" required label={t("teacherCredential.closeField")} defaultValue="">
                <option value="">{t("collegeOffice.choose")}</option>
                <option value="NO_LONGER">{t("teacherCredential.closeNoLonger")}</option>
                <option value="MISTAKE">{t("teacherCredential.closeMistake")}</option>
              </SelectField>
              <ConfirmSubmit variant="secondary" size="sm" confirm={t("teacherCredential.closeAsk")}>{t("teacherCredential.closeSave")}</ConfirmSubmit>
            </ActionForm>
          </Fold>
        </div>
      ) : null}
      {canWrite && site && (p.leftOn || r.portalLeftOn) ? (
        <ActionForm action={leavingCredentialAction} className="flex flex-wrap items-start gap-3">
          <Hidden of={named} />
          <DateField name="portalLeftOn" label={t("teacherCredential.leftField")} hint={r.portalLeftOn ? t("teacherCredential.leftHint") : undefined} defaultValue={r.portalLeftOn ?? ""} className={BESIDE_BUTTON} />
          <Button type="submit" size="sm" className={BESIDE_BOX}>{t("teacherCredential.leftSave")}</Button>
        </ActionForm>
      ) : null}
      {canWrite && !p.leftOn && r.state === "ENDED" ? (
        <ActionForm action={reopenCredentialAction}>
          <Hidden of={named} />
          <Button type="submit" size="sm" variant="ghost">{t("teacherCredential.reopen")}</Button>
        </ActionForm>
      ) : null}
    </li>
  );
}

/** What is still to be written: whoever can write it is told to, everybody else reads only how it stands. */
const Waits = ({ t, can, write, read }: { t: Translate; can: boolean; write: TranslationKey; read: TranslationKey }) => <p className={can ? "text-warn" : "text-fg-muted"}>{t(can ? write : read)}</p>;

const Save = ({ label }: { label: string }) => (
  <div className="sm:col-span-3">
    <Button type="submit" size="sm">{label}</Button>
  </div>
);

/**
 * What the paper itself says: asked for a new one, a corrected one and a renewed one alike. A university's approval has a
 * letter and a proposal before it, AICTE's number a site and a council's registration a certificate, so each is asked
 * only for what its own paper has. A box that holds something is drawn whatever the kind: left out, it would be emptied.
 */
function Letter({ t, kind, r, number, type, renews }: { t: Translate; kind: TeacherCredentialKind; r?: Row; number?: string | null; type?: Row["approvalType"]; renews?: Row }) {
  const approval = kind === "UNIVERSITY_APPROVAL";
  const dated = kind !== "AICTE_FACULTY_ID";
  // A proposal without an answer has no number yet, of whatever kind it is.
  const proposal = Boolean(r?.proposalSentOn);
  return (
    <>
      {approval ? (
        <SelectField name="approvalType" required label={t("teacherCredential.typeField")} defaultValue={type ?? ""}>
          {type ? null : <option value="">{t("collegeOffice.choose")}</option>}
          {TEACHER_APPROVAL_TYPES.map((k) => (
            <option key={k} value={k}>{t(`teacherCredential.type.${k}`)}</option>
          ))}
        </SelectField>
      ) : null}
      <TextField name="number" required={Boolean(renews) || (!approval && !proposal)} maxLength={80} autoComplete="off" label={t(wordOf(kind, "numberField"))} hint={t(wordOf(kind, "numberHint"))} defaultValue={number ?? ""} />
      {dated || r?.issuedOn ? <DateField name="issuedOn" label={t(wordOf(kind, "issuedField"))} defaultValue={r?.issuedOn ?? ""} /> : null}
      {dated || r?.validUntil || renews?.validUntil ? <DateField name="validUntil" label={t("teacherCredential.untilField")} hint={t(wordOf(kind, "untilHint"))} defaultValue={r?.validUntil ?? ""} /> : null}
      {approval || proposal ? <DateField name="proposalSentOn" label={t("teacherCredential.sentField")} defaultValue={r?.proposalSentOn ?? ""} /> : null}
      <FileField name="file" label={t(wordOf(kind, r?.fileId ? "fileAgain" : "fileField"))} accept={LETTER} />
      {r?.fileId ? <CheckboxField name="dropFile" label={t(wordOf(kind, "dropFile"))} /> : null}
    </>
  );
}

function Boxes({ t, kind, r, university }: { t: Translate; kind: TeacherCredentialKind; r?: Row; university: string | null }) {
  return (
    <>
      {kind === "AICTE_FACULTY_ID" ? null : <TextField name="body" required maxLength={160} label={t(kind === "UNIVERSITY_APPROVAL" ? "teacherCredential.universityField" : "teacherCredential.councilField")} defaultValue={r?.body ?? (kind === "UNIVERSITY_APPROVAL" ? (university ?? "") : "")} />}
      {kind === "UNIVERSITY_APPROVAL" || r?.subject ? <TextField name="subject" maxLength={120} label={t("teacherCredential.subjectField")} hint={t("teacherCredential.subjectHint")} defaultValue={r?.subject ?? ""} /> : null}
      <Letter t={t} kind={kind} r={r} number={r?.number} type={r?.approvalType} />
      {kind === "UNIVERSITY_APPROVAL" ? null : <DateField name="portalJoinedOn" label={t(wordOf(kind, "joinedField"))} defaultValue={r?.portalJoinedOn ?? ""} />}
      <Save label={t("teacherCredential.save")} />
    </>
  );
}
