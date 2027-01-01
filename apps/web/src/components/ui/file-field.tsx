"use client";

import { useEffect, useId, useRef, useState } from "react";
import { UploadSimpleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Button } from "./button";
import { useT } from "@/lib/i18n";
import { useFormFeedback } from "./action-form";

/**
 * One file for a plain `<form action={…}>` (B-16, 4 Oct 2026). The bare
 * native control read "Choose File / No file chosen" in English on every
 * page, whatever the language, and sat unlabelled. This is the signatures
 * page's pattern — the input visually hidden, a button that opens it, the
 * chosen name said back — with a real label FOR the input (axe found the
 * sr-only inputs nameless, B-08) and the input keeping its `name`, so the
 * form posts the file exactly as before. A refusal about the file stands
 * under it, as under every other kit field, and the button takes the focus.
 */
export function FileField({
  label,
  name,
  accept,
  required,
  hint,
  className,
}: {
  label: string;
  name: string;
  accept?: string;
  required?: boolean;
  hint?: string;
  className?: string;
}) {
  const t = useT();
  const { error } = useFormFeedback(name);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  // A plain form is emptied once its action is done, and the browser's box with it: the name said back goes too.
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const emptied = () => setChosen(null);
    form.addEventListener("reset", emptied);
    return () => form.removeEventListener("reset", emptied);
  }, []);
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <label id={`${id}-label`} htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
        {required && (
          <span className="ml-1 text-danger" aria-hidden="true">
            *
          </span>
        )}
        {required && <span className="sr-only"> {t("field.required")}</span>}
      </label>
      <input
        ref={input}
        id={id}
        type="file"
        name={name}
        accept={accept}
        required={required}
        aria-label={label}
        aria-describedby={`${id}-chosen`}
        className="sr-only"
        // The button below opens it and is the one tab stop, named by the label (TA-506).
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => setChosen(event.target.files?.[0]?.name ?? null)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          id={`${id}-button`}
          aria-labelledby={`${id}-label ${id}-button`}
          aria-describedby={[`${id}-chosen`, error ? `${id}-error` : hint ? `${id}-hint` : null].filter(Boolean).join(" ")}
          aria-invalid={error ? true : undefined}
          className={error ? "border-danger" : undefined}
          variant="secondary"
          size="sm"
          icon={<UploadSimpleIcon weight="bold" />}
          onClick={() => input.current?.click()}
        >
          {t("field.chooseFile")}
        </Button>
        <span id={`${id}-chosen`} className="min-w-0 truncate text-sm text-fg-muted">
          {chosen ?? t("field.noFileChosen")}
        </span>
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-fg-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-xs font-medium text-danger">
          <WarningCircleIcon weight="bold" className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
