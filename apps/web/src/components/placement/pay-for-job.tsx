"use client";

import { useState, type ReactNode } from "react";
import { useFormAnswer } from "@/components/ui/action-form";

/**
 * Inside an offer's <ActionForm>: the choice of what it is for, and the pay box beside it only while "Job" is chosen.
 * For an internship that may lead to a job whose pay is on record: that pay stands until the offer becomes a job, so
 * with any other choice the box would only ever be refused (setOfferKind, lib/placement.ts).
 */
export function PayForJob({ kind, pay }: { kind: ReactNode; pay: ReactNode }) {
  const answer = useFormAnswer();
  const [job, setJob] = useState(answer?.values?.kind === "JOB");
  return (
    <div
      className="contents"
      onChange={(event) => {
        const field = event.target as unknown as HTMLSelectElement;
        if (field.name === "kind") setJob(field.value === "JOB");
      }}
    >
      {kind}
      {job ? pay : null}
    </div>
  );
}
