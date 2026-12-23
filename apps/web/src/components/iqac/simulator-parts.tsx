"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { ActionForm } from "@/components/ui/action-form";
import type { FormState } from "@/lib/form-state";

/** What the two simulators share (simulator.tsx says what they are): how a figure is shown and typed, and the card a scenario is saved from. */

export const fmt = (x: number | null | undefined, d = 2) => (x === null || x === undefined ? "—" : x.toFixed(d));
export const signed = (x: number) => `${x > 0 ? "+" : ""}${x.toFixed(2)}`;
/** What a figure field shows: a ratio the records give as 66.66666666666666 reads 66.6667 (A3-journeys-33); the state keeps the exact value until the person types. */
export const round4 = (x: number) => Math.round(x * 1e4) / 1e4;

export function NumberWithSlider({ id, label, value, today, max, step, onChange, hint }: { id: string; label: string; value: number | null; today: number | null; max: number; step: number; onChange: (v: number | null) => void; hint: string }) {
  const changed = (value ?? null) !== (today ?? null);
  return (
    <div className={`space-y-1 rounded-[var(--radius-md)] border p-3 ${changed ? "border-accent" : "border-border"}`} data-testid={`sim-${id}`}>
      <TextField
        label={label}
        hint={hint}
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={value === null ? "" : round4(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
      />
      {/* No slider for a blank figure (it drew at 0 as if 0 were the figure), and a fine step for a figure that is
          not whole, which a step of 1 drew rounded (21.8 at 22; A3-journeys-33). */}
      {value === null ? null : (
        <input type="range" aria-label={label} className="h-11 w-full accent-[var(--accent)]" min={0} max={Math.max(max, value)} step={Number.isInteger(value) && (today === null || Number.isInteger(today)) ? step : Math.min(step, 0.1)} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      )}
    </div>
  );
}

/** Saving a scenario under a name; `children` are the form's hidden fields, what the server recomputes the result from. */
export function SaveScenarioCard({ action, canSave, children }: { action: (previous: FormState, form: FormData) => Promise<FormState>; canSave: boolean; children: ReactNode }) {
  const t = useT();
  return (
    <Card>
      <CardHeader title={t("insights.simSaveTitle")} description={canSave ? undefined : t("insights.simReadOnly")} />
      {canSave ? (
        <CardBody>
          <ActionForm action={action} className="grid gap-3 sm:grid-cols-3 sm:items-end">
            {children}
            <TextField name="name" label={t("insights.simNameField")} required minLength={2} maxLength={120} className="sm:col-span-2" />
            <Button type="submit">{t("insights.simSave")}</Button>
          </ActionForm>
        </CardBody>
      ) : null}
    </Card>
  );
}
