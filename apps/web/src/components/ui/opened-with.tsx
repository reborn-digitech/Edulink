"use client";

import { useEffect, useRef, useState } from "react";

/**
 * What a form was opened with, sent beside the boxes named in `boxes`, so a save can tell a value somebody else changed
 * meanwhile. Held from the first letter typed in one of them: a refresh of the page moves a box nobody touched to the
 * new value, and must not move this one under a value already typed.
 */
export function OpenedWith({ name, value, boxes }: { name: string; value: string; boxes: string[] }) {
  const ref = useRef<HTMLInputElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  const names = boxes.join("\n");
  useEffect(() => {
    const form = ref.current?.form;
    if (!form || held !== null) return;
    const hold = (event: Event) => {
      if (names.split("\n").includes((event.target as HTMLInputElement | null)?.name ?? "")) setHeld(value);
    };
    form.addEventListener("input", hold);
    return () => form.removeEventListener("input", hold);
  }, [held, names, value]);
  return <input ref={ref} type="hidden" name={name} value={held ?? value} />;
}
