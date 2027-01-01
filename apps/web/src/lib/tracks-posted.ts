/** What a registration form says each course is taken for: undefined where it had no such boxes, so that nothing is changed. */
export function tracksPosted(form: FormData): { offeringId: string; trackId: string }[] | undefined {
  if (!form.has("tracksShown")) return undefined;
  return [...form.entries()].flatMap(([name, value]) => (name.startsWith("track-") && typeof value === "string" && value ? [{ offeringId: name.slice("track-".length), trackId: value }] : []));
}
