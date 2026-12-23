"use client";

import { Button, type ButtonProps } from "./button";

/**
 * A form's submit button that asks first. For a server-action form whose step
 * cannot be undone (removing a saved scenario, A3-journeys-33): the browser's
 * own confirm, in the reader's words, and the form posts only on yes.
 * `whenFile` names a file field of the form: it asks only where a file is
 * chosen there, as the rest of the form can be changed back.
 */
export function ConfirmSubmit({ confirm, whenFile, onClick, ...props }: ButtonProps & { confirm: string; whenFile?: string }) {
  return (
    <Button
      type="submit"
      {...props}
      onClick={(e) => {
        const file = whenFile ? e.currentTarget.form?.elements.namedItem(whenFile) : null;
        const asks = !whenFile || (file instanceof HTMLInputElement && file.value !== "");
        if (asks && !window.confirm(confirm)) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    />
  );
}
