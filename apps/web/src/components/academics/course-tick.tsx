"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { useFormAnswer, useFormFeedback } from "@/components/ui/action-form";
import { CheckboxField } from "@/components/ui/field";

/** The ticks of a refused form, for a page drawn afresh before its script has loaded: a box that was not ticked is not among what was sent. */
function useTicked(name: string, asItStands: boolean): { ticked: boolean; error?: string } {
  const { error } = useFormFeedback(name);
  const answer = useFormAnswer();
  return { ticked: answer && !answer.ok && answer.values ? name in answer.values : asItStands, error };
}

/** One course of the registration form: its tick, and under it the refusal that is about this course. */
export function CourseTick({ offeringId, chosen, fixed, disabled, children, badge }: { offeringId: string; chosen: boolean; fixed: boolean; disabled: boolean; children: ReactNode; badge?: ReactNode }) {
  const name = `course-${offeringId}`;
  const { ticked, error } = useTicked(name, chosen);
  const errorId = useId();
  return (
    <>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
        <input type="checkbox" name={name} value="1" defaultChecked={fixed || ticked} disabled={disabled} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? errorId : undefined} className="size-5" />
        {children}
        {badge}
      </label>
      {error ? (
        <p id={errorId} role="alert" className="px-3 pb-2 text-xs font-medium text-danger sm:pl-11">
          {error}
        </p>
      ) : null}
    </>
  );
}

/** A tick of the form that is about no one course. */
export function KeptTick({ name, ...rest }: ComponentProps<typeof CheckboxField> & { name: string }) {
  return <CheckboxField {...rest} name={name} defaultChecked={useTicked(name, false).ticked} />;
}
