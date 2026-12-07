"use client";

import { useState, useTransition } from "react";
import type { KeptPenLine, KeptPenReason } from "@edulink/contracts";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { useRouter } from "@/lib/navigation";
import { ShieldCheckIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { setSchoolVerifiedAction } from "../actions";
import { useT } from "@/lib/i18n";

/**
 * The operator's mark, given or withdrawn — a plain confirm either way, as
 * restore has. Neither direction ends anything: approving lets the school
 * bring over, by PEN and date of birth, a pupil who has an account from another
 * school, and set, change or remove the date of birth, the legal name or the PEN of a
 * person who is or was at another school or college here, or who has a child at
 * one (decision 0013, rule 1); withdrawing stops both again without touching a
 * pupil already brought over. The typed-name ritual stays with removal, which
 * does end things.
 */
/** Why a kept PEN was left out at the check, in the operator's words (decision 0013). */
export const KEPT_PEN_REASON: Record<KeptPenReason, TranslationKey> = {
  LEFT: "root.keptPenLeft",
  NOT_ON_ROLL: "root.keptPenNotOnRoll",
  ACCOUNT_HOLDS_ANOTHER: "root.keptPenAccountHoldsAnother",
  HELD_ELSEWHERE: "root.keptPenHeldElsewhere",
  SHARED_HERE: "root.keptPenSharedHere",
  COULD_NOT_WRITE: "root.keptPenCouldNotWrite",
};
/** The reason's words, a pupil who has left, or who is not on the roll, being a student at a college. */
export const keptPenReason = (reason: KeptPenReason, atCollege: boolean): TranslationKey =>
  reason === "LEFT" && atCollege ? "root.keptPenLeftCollege" : reason === "NOT_ON_ROLL" && atCollege ? "root.keptPenNotOnRollCollege" : KEPT_PEN_REASON[reason];

export function VerifySchool({ schoolId, verified }: { schoolId: string; verified: boolean }) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // What the check did with the PENs the school kept on its own records: how many moved, and each left out, by name.
  const [answer, setAnswer] = useState<{ moved: number; leftOut: KeptPenLine[]; moveFailed: boolean; atCollege: boolean } | null>(null);

  function set(next: boolean) {
    if (!window.confirm(t(next ? "root.verifyConfirm" : "root.unverifyConfirm"))) return;
    setError(null);
    startTransition(async () => {
      const result = await setSchoolVerifiedAction(schoolId, next);
      if (!result.ok) {
        setError(result.error ?? t("root.didNotWork"));
        return;
      }
      toast({ tone: "ok", title: t(next ? "root.schoolVerifiedToast" : "root.schoolUnverifiedToast") });
      // The card is set only for an answer that carries the move's counts: a check that found the mark already as asked answers with none.
      setAnswer(next && result.moved !== undefined ? { moved: result.moved, leftOut: result.leftOut ?? [], moveFailed: result.moveFailed === true, atCollege: result.atCollege === true } : null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      {answer && (
        <div className="space-y-1 text-sm" data-testid="check-answer">
          {answer.moveFailed ? (
            <p className="font-medium text-danger">{t(answer.atCollege ? "root.pensMoveFailedCollege" : "root.pensMoveFailed")}</p>
          ) : (
            <p>{answer.moved === 1 ? t(answer.atCollege ? "root.pensMovedCollegeOne" : "root.pensMovedOne") : t(answer.atCollege ? "root.pensMovedCollege" : "root.pensMoved", { count: answer.moved })}</p>
          )}
          {answer.leftOut.length > 0 && (
            <>
              <p>{answer.leftOut.length === 1 ? t("root.pensLeftOutOne") : t("root.pensLeftOut", { count: answer.leftOut.length })}</p>
              <ul className="list-disc pl-5 text-fg-muted">
                {answer.leftOut.map((line) => (
                  <li key={line.membershipId}>{t("root.keptPenLine", { name: line.name, code: line.studentCode ?? "—", reason: t(keptPenReason(line.reason, answer.atCollege)) })}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {verified ? (
        <Button variant="secondary" loading={pending} onClick={() => set(false)}>
          {t("root.unverifyCta")}
        </Button>
      ) : (
        <Button icon={<ShieldCheckIcon weight="bold" />} loading={pending} onClick={() => set(true)}>
          {t("root.verifyCta")}
        </Button>
      )}
    </div>
  );
}
