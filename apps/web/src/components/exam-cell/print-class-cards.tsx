"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { FORM_IDLE, type FormState } from "@/lib/form-state";

const FILE = "/api/v1/exam-cell/grade-cards/pdf";

/**
 * A class's grade cards in one file, opened beside the page. Whether there is
 * a card to print is asked first (`ready`), so that a class with none is told
 * so here and no window opens. Before the script loads the form opens the file
 * itself. The refusal is of the class it was asked of and of that moment: it goes when another is chosen, and when
 * `issued`, whatever tells one state of the papers from the next, is another. A browser that will not open a second window gets the file in this one.
 */
export function PrintClassCards({ ready, issued, className, children }: { ready: (previous: FormState, form: FormData) => Promise<FormState>; issued?: string; className?: string; children: ReactNode }) {
  const [refused, setRefused] = useState<{ message?: string; issued?: string }>();
  const refusal = refused?.issued === issued ? refused?.message : undefined;
  const [pending, start] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const href = `${FILE}?${new URLSearchParams({ sessionId: String(form.get("sessionId") ?? ""), divisionId: String(form.get("divisionId") ?? "") })}`;
    start(async () => {
      const answer = await ready(FORM_IDLE, form);
      setRefused(answer.ok ? undefined : { message: answer.message, issued });
      if (!answer.ok || window.open(href, "_blank")) return;
      element.target = "_self";
      element.submit();
    });
  }

  return (
    <form method="get" action={FILE} target="_blank" onSubmit={onSubmit} onChange={() => setRefused(undefined)} aria-busy={pending || undefined} className={className}>
      {children}
      {refusal && !pending ? (
        <p role="alert" className="basis-full flex items-start gap-2 rounded-[var(--radius-md)] border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          <WarningCircleIcon weight="fill" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {refusal}
        </p>
      ) : null}
    </form>
  );
}
