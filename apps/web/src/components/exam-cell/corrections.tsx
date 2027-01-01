import type { ExamMarksSheet, ExamSessionView } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/action-form";
import { fieldClass } from "@/components/ui/field-class";
import { correctMarkAction, proposeGraceAction } from "@/app/(app)/exam-cell/actions";
import type { Locale } from "@edulink/i18n";
import type { Translate } from "@/lib/i18n/dictionary";
import { GRACE_STATUS_KEY, Hidden, Labelled, day } from "./parts";

/** The examination part a form is for, asked where the course has several. */
function PartField({ t, sheet }: { t: Translate; sheet: ExamMarksSheet }) {
  if (!sheet.parts || sheet.parts.length < 2) return null;
  return (
    <Labelled label={t("examCell.partOfExam")}>
      <select name="partKey" className={fieldClass()}>
        {sheet.parts.map((p) => (
          <option key={p.key} value={p.key}>
            {p.name}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

/** Whether the examination gives any of the course's marks: where the college gives them all, there is none here to change. */
const examined = (sheet: ExamMarksSheet) => sheet.parts?.length !== 0;

/** A changed mark, with its reason, on the marks page. `rows` are the students whose mark may be corrected now. */
export function CorrectionCard({ t, sessionId, sheet, rows, back }: { t: Translate; sessionId: string; sheet: ExamMarksSheet; rows: ExamMarksSheet["rows"]; back: string }) {
  if (!examined(sheet)) return null;
  return (
    <Card>
      <CardHeader title={t(sheet.published ? "examCell.correctTitle" : "examCell.correctBeforeTitle")} description={t("examCell.correctHint")} />
      <CardBody>
        <ActionForm action={correctMarkAction} className="flex flex-wrap items-end gap-2">
          <Hidden fields={{ sessionId, courseId: sheet.courseId, back }} />
          <Labelled label={t("examCell.student")}>
            <select name="studentMembershipId" className={fieldClass()}>
              {rows.map((r) => (
                <option key={r.studentMembershipId} value={r.studentMembershipId}>
                  {r.name}
                </option>
              ))}
            </select>
          </Labelled>
          <PartField t={t} sheet={sheet} />
          <Labelled label={t("examCell.colExternal")}>
            <input name="marks" required placeholder={t("examCell.entryPlaceholder")} className={fieldClass("w-28")} />
          </Labelled>
          <Labelled label={t("examCell.reason")}>
            <input name="reason" required minLength={5} maxLength={300} className={fieldClass()} />
          </Labelled>
          <Button type="submit" size="sm">
            {t("examCell.correct")}
          </Button>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

/** The session's grace, and the form that proposes it for the open course: `sheet` is null for one who may only read. */
export function GraceCard({ t, locale, zone, sessionId, graces, sheet, back }: { t: Translate; locale: Locale; zone: string; sessionId: string; graces: ExamSessionView["graces"]; sheet: ExamMarksSheet | null; back: string }) {
  return (
    <Card>
      <CardHeader title={t("examCell.graceTitle")} description={t("examCell.graceHint")} />
      <CardBody className="space-y-3">
        {graces.map((g) => (
          <p key={g.id} className="text-sm">
            {t("examCell.graceLine", { student: g.studentName, marks: g.marks, course: g.partName ? `${g.courseCode} (${g.partName})` : g.courseCode })} · <Badge tone={g.status === "APPROVED" ? "ok" : g.status === "REFUSED" ? "danger" : "warn"}>{t(GRACE_STATUS_KEY[g.status]!)}</Badge> {g.decidedAt ? day(g.decidedAt, locale, zone) : ""}
          </p>
        ))}
        {sheet && examined(sheet) ? (
          <ActionForm action={proposeGraceAction} className="flex flex-wrap items-end gap-2">
            <Hidden fields={{ sessionId, courseId: sheet.courseId, back }} />
            <Labelled label={t("examCell.student")}>
              <select name="studentMembershipId" className={fieldClass()}>
                {sheet.rows.map((r) => (
                  <option key={r.studentMembershipId} value={r.studentMembershipId}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Labelled>
            <PartField t={t} sheet={sheet} />
            <Labelled label={t("examCell.graceMarks")}>
              <input name="marks" type="number" step="0.5" min={0.5} max={20} required className={fieldClass("w-24")} />
            </Labelled>
            <Labelled label={t("examCell.graceRule")}>
              <select name="rule" className={fieldClass()}>
                <option value="TO_PASS">{t("examCell.ruleTO_PASS")}</option>
                <option value="TO_CLASS">{t("examCell.ruleTO_CLASS")}</option>
              </select>
            </Labelled>
            <Labelled label={t("examCell.reason")}>
              <input name="reason" required minLength={5} maxLength={300} className={fieldClass()} />
            </Labelled>
            <Button type="submit" size="sm" variant="secondary">
              {t("examCell.propose")}
            </Button>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
