"use client";

import { useState, useTransition, type ReactNode } from "react";
import type { CasePeopleFound } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";

/** A name typed, and the account chosen from what was found: nothing typed here stands in an address. */
export function PersonFinder({ name, label, findLabel, required, search, children }: { name: string; label: string; findLabel: string; required?: boolean; search: (q: string) => Promise<CasePeopleFound | null>; children?: ReactNode }) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<CasePeopleFound | "FAILED" | null>(null);
  const [pending, start] = useTransition();
  const look = () => start(async () => setFound((await search(typed)) ?? "FAILED"));
  const items = found && found !== "FAILED" ? found.items : [];
  return (
    <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
      <div className="space-y-2">
        <TextField
          label={findLabel}
          hint={t("discipline.findHint")}
          value={typed}
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            look();
          }}
        />
        <Button type="button" variant="secondary" onClick={look} disabled={pending || typed.trim().length < 2}>
          {t("discipline.find")}
        </Button>
        <p role="status" className="text-sm text-fg-muted">
          {found === "FAILED" ? t("common.somethingWrong") : found && items.length === 0 ? t("discipline.findNone") : found?.more ? t("discipline.findMore") : ""}
        </p>
      </div>
      <SelectField key={items.map((i) => i.membershipId).join()} label={label} name={name} required={required} defaultValue={items.length === 1 ? items[0]!.membershipId : ""}>
        <option value="">{t("discipline.choose")}</option>
        {items.map((i) => (
          <option key={i.membershipId} value={i.membershipId}>
            {i.detail ? `${i.name} (${i.detail})` : i.name}
          </option>
        ))}
      </SelectField>
      {children}
    </div>
  );
}
