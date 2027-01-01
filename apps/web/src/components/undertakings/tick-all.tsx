"use client";

import { Button } from "@/components/ui/button";

/** Ticks every student shown, or none where all are ticked already. The boxes stand outside their form and name it, as each row holds a form of its own. */
export function TickAll({ form, name, label }: { form: string; name: string; label: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={() => {
        const boxes = [...document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][form="${form}"][name="${name}"]`)];
        const on = boxes.some((b) => !b.checked);
        for (const b of boxes) b.checked = on;
      }}
    >
      {label}
    </Button>
  );
}
