"use client";

import { useState, type ReactNode } from "react";
import { wordsIn } from "@edulink/contracts";
import { useT } from "@/lib/i18n";

/** The words typed in the boxes inside, counted as they are typed, against the most the form takes. */
export function WordCount({ words: first, most, children, className }: { words: number; most: number; children: ReactNode; className?: string }) {
  const t = useT();
  const [words, setWords] = useState(first);
  return (
    <div className={className} onInput={(e) => setWords([...e.currentTarget.querySelectorAll("textarea")].reduce((n, box) => n + wordsIn(box.value), 0))}>
      {children}
      <p className={`text-xs tabular-nums ${words > most ? "font-medium text-danger" : "text-fg-muted"}`} aria-live="polite">{t("iqac.aqarWords", { words, most })}</p>
    </div>
  );
}
