import { RESULT_CLASSES } from "@edulink/contracts";
import { TextField } from "@/components/ui/field";
import { CLASS_KEY } from "@/components/exam-cell/parts";
import type { ExamRules } from "@/lib/exam-cell-rules";
import type { Translate } from "@/lib/i18n/dictionary";

/** The numbers each university sets for itself (EXAM-02): a pass mark for each part or none, the most grace marks, and where each class starts. */
export function SchemeRuleFields({ t, rules }: { t: Translate; rules: ExamRules }) {
  return (
    <>
      <TextField label={t("academics.fieldInternalPass")} name="minInternalPercent" type="number" min={0} max={100} defaultValue={rules.minInternalPercent || ""} hint={t("academics.fieldPartPassHint")} />
      <TextField label={t("academics.fieldExternalPass")} name="minExternalPercent" type="number" min={0} max={100} defaultValue={rules.minExternalPercent || ""} hint={t("academics.fieldPartPassHint")} />
      <TextField label={t("academics.fieldGraceCourse")} name="graceMaxPerCourse" type="number" min={0} max={20} step={0.5} defaultValue={rules.graceMaxPerCourse} />
      <TextField label={t("academics.fieldGraceSession")} name="graceMaxPerSession" type="number" min={0} max={100} step={0.5} defaultValue={rules.graceMaxPerSession} />
      {RESULT_CLASSES.map((cls, i) => (
        <TextField key={cls} label={t("academics.fieldClassFrom", { name: t(CLASS_KEY[cls]!) })} name={`class${cls}`} type="number" min={0} max={10} step={0.01} defaultValue={rules.classBands.find((b) => b.cls === cls)?.minSgpa ?? ""} hint={i === 0 ? t("academics.fieldClassHint") : undefined} />
      ))}
    </>
  );
}
